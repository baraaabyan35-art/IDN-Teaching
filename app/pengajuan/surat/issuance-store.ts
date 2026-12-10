import { env } from "cloudflare:workers";
import { neonDb } from "@/db/neon";

function localDb() {
  if (!env.DB) throw new Error("D1 is unavailable");
  return env.DB;
}

export type IssuanceState = "pending" | "failed" | "reconnect" | "signature-required" | "issued";
export type LetterIssuance = { state: IssuanceState; googleDocId: string | null };

export async function readLetterIssuance(id: string, version: number) {
  const pg = neonDb();
  if (pg) {
    const [row] = await pg`SELECT state, google_doc_id AS "googleDocId" FROM public.letter_issuances
      WHERE submission_id = ${id} AND version = ${version}`;
    return (row as LetterIssuance | undefined) ?? null;
  }
  return localDb().prepare('SELECT state, google_doc_id AS "googleDocId" FROM letter_issuances WHERE submission_id = ? AND version = ?')
    .bind(id, version).first<LetterIssuance>();
}

type LetterClaim = LetterIssuance & { uploadStarted: number };

export async function claimLetter(id: string, version: number, token: string) {
  const now = Date.now();
  const until = now + 120_000;
  const pg = neonDb();
  if (pg) {
    const [row] = await pg`INSERT INTO public.letter_issuances (submission_id, version, state, lease_token, lease_until)
      VALUES (${id}, ${version}, 'pending', ${token}, ${until})
      ON CONFLICT (submission_id, version) DO UPDATE SET
        state = 'pending', lease_token = EXCLUDED.lease_token, lease_until = EXCLUDED.lease_until
      WHERE letter_issuances.state <> 'issued' AND letter_issuances.lease_until <= ${now}
      RETURNING state, google_doc_id AS "googleDocId", upload_started AS "uploadStarted"`;
    return row as LetterClaim | undefined;
  }
  return localDb().prepare(`INSERT INTO letter_issuances (submission_id, version, state, lease_token, lease_until)
    VALUES (?, ?, 'pending', ?, ?) ON CONFLICT (submission_id, version) DO UPDATE SET
      state = 'pending', lease_token = excluded.lease_token, lease_until = excluded.lease_until
    WHERE letter_issuances.state <> 'issued' AND letter_issuances.lease_until <= ?
    RETURNING state, google_doc_id AS "googleDocId", upload_started AS "uploadStarted"`).bind(id, version, token, until, now).first<LetterClaim>();
}

export async function updateLetterIssuance(id: string, version: number, token: string, state: IssuanceState, docId: string | null) {
  const pg = neonDb();
  if (pg) {
    const rows = await pg`UPDATE public.letter_issuances SET state = ${state}, google_doc_id = ${docId},
      lease_until = CASE WHEN ${state} = 'pending' THEN lease_until ELSE 0 END
      WHERE submission_id = ${id} AND version = ${version} AND lease_token = ${token} RETURNING version`;
    return rows.length > 0;
  }
  const result = await localDb().prepare(`UPDATE letter_issuances SET state = ?, google_doc_id = ?,
    lease_until = CASE WHEN ? = 'pending' THEN lease_until ELSE 0 END
    WHERE submission_id = ? AND version = ? AND lease_token = ?`).bind(state, docId, state, id, version, token).run();
  return result.meta.changes > 0;
}

export async function saveIssuedPdf(id: string, version: number, token: string, picId: string, pdfBase64: string) {
  const pg = neonDb();
  if (pg) {
    const [row] = await pg`WITH issuance AS (
      UPDATE public.letter_issuances SET state = 'issued', lease_until = 0
      WHERE submission_id = ${id} AND version = ${version} AND lease_token = ${token}
      RETURNING submission_id, version
    ), released AS (
      INSERT INTO public.released_letters (submission_id, version, pdf_base64, released_by)
      SELECT submission_id, version, ${pdfBase64}, ${picId} FROM issuance
      ON CONFLICT (submission_id, version) DO NOTHING
      RETURNING submission_id
    )
    SELECT EXISTS (SELECT 1 FROM issuance) AS saved`;
    return row.saved === true;
  }
  const [, updated] = await localDb().batch([
    localDb().prepare(`INSERT INTO released_letters (submission_id, version, pdf_base64, released_by)
      SELECT submission_id, version, ?, ? FROM letter_issuances
      WHERE submission_id = ? AND version = ? AND lease_token = ?
      ON CONFLICT (submission_id, version) DO NOTHING`).bind(pdfBase64, picId, id, version, token),
    localDb().prepare(`UPDATE letter_issuances SET state = 'issued', lease_until = 0
      WHERE submission_id = ? AND version = ? AND lease_token = ?`).bind(id, version, token),
  ]);
  return updated.meta.changes > 0;
}


export async function markLetterUpload(id: string, version: number, token: string, sourceBase64: string | null) {
  const pg = neonDb();
  if (pg) {
    const rows = await pg`UPDATE public.letter_issuances SET upload_started = ${sourceBase64 ? 1 : 0}, docx_base64 = ${sourceBase64}
      WHERE submission_id = ${id} AND version = ${version} AND lease_token = ${token} RETURNING version`;
    return rows.length > 0;
  }
  const result = await localDb().prepare(`UPDATE letter_issuances SET upload_started = ?, docx_base64 = ?
    WHERE submission_id = ? AND version = ? AND lease_token = ?`).bind(sourceBase64 ? 1 : 0, sourceBase64, id, version, token).run();
  return result.meta.changes > 0;
}

export async function readIssuedDocx(id: string, version: number) {
  const pg = neonDb();
  if (pg) {
    const [row] = await pg`SELECT docx_base64 AS "docxBase64" FROM public.letter_issuances
      WHERE submission_id = ${id} AND version = ${version} AND state = 'issued'`;
    return (row as { docxBase64: string | null } | undefined)?.docxBase64;
  }
  const row = await localDb().prepare(`SELECT docx_base64 AS "docxBase64" FROM letter_issuances
    WHERE submission_id = ? AND version = ? AND state = 'issued'`).bind(id, version).first<{ docxBase64: string | null }>();
  return row?.docxBase64;
}

