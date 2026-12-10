import { Buffer } from "node:buffer";
import { neonDb } from "@/db/neon";
import { demoStudentId } from "@/lib/demo-student";
import { googleOAuthConfig, refreshGoogleAccess } from "@/lib/google-letter-oauth";
import { formatLetterNumber } from "@/lib/letter-number";
import { createLetterDocument, exportLetterPdf, findLetterDocument, GoogleLetterReconnect, GoogleLetterUploadRejected } from "../google/issued-doc";
import { readApprovedLetter } from "./approved-letter";
import { renderOfficialDocx } from "./docx/official";
import { approvedWordTemplate } from "./docx/signed-template";
import { renderDraftPdf } from "./draf-pdf/render";
import { claimLetter, markLetterUpload, saveIssuedPdf, updateLetterIssuance } from "./issuance-store";
import { listReleasedVersions } from "./released-pdf";

export { readLetterIssuance } from "./issuance-store";

export async function issueApprovedLetter(id: string, pic: { userId: string; session: boolean }) {
  const approved = await readApprovedLetter(id, { ...pic, role: "pic" });
  if (!approved) return "unavailable";
  const { version } = approved;
  if ((await listReleasedVersions([id])).get(id) === version) return "exists";
  const demo = approved.ownerId === demoStudentId;
  const number = formatLetterNumber(approved.letterSequence, approved.approvedAt);
  if (!demo && !number) return "no-number";
  if (!demo && !approved.data.memberDetails?.length) return "legacy";

  const token = crypto.randomUUID();
  const claimed = await claimLetter(id, version, token);
  if (!claimed) return "pending";
  let docId = claimed.googleDocId;

  try {
    let pdf: Buffer;
    if (demo) {
      pdf = Buffer.from(await renderDraftPdf(approved, true));
    } else {
      const template = !docId && !claimed.uploadStarted ? approvedWordTemplate() : null;
      if (!docId && !claimed.uploadStarted && !template) {
        await updateLetterIssuance(id, version, token, "signature-required", null);
        return "signature-required";
      }
      const config = googleOAuthConfig();
      const db = neonDb();
      if (!config || !db) throw new GoogleLetterReconnect();
      const [connection] = await db`SELECT encrypted_refresh_token FROM public.google_letter_connection
        WHERE id = 1 AND account_id = ${pic.userId} AND email = ${config.email}`;
      if (!connection) throw new GoogleLetterReconnect();
      const access = await refreshGoogleAccess(config, connection.encrypted_refresh_token);
      if (!access) throw new GoogleLetterReconnect();
      if (!docId) {
        const key = `${id}-${version}`;
        docId = await findLetterDocument(access, key);
        if (!docId) {
          // A timed-out create may still succeed in Drive. A retry can recover
          // the document by its key without issuing a second create.
          if (!template) throw new Error("Waiting to reconcile the prior upload");
          const source = renderOfficialDocx(approved, template);
          if (!await markLetterUpload(id, version, token, Buffer.from(source).toString("base64"))) return "pending";
          try {
            docId = await createLetterDocument(access, key, `Surat Pengantar IDN Teaching ${number}`, source);
          } catch (error) {
            if (error instanceof GoogleLetterUploadRejected || error instanceof GoogleLetterReconnect) {
              await markLetterUpload(id, version, token, null);
            }
            throw error;
          }
        }
        if (!await updateLetterIssuance(id, version, token, "pending", docId)) return "pending";
      }
      pdf = await exportLetterPdf(access, docId);
    }
    return await saveIssuedPdf(id, version, token, pic.userId, pdf.toString("base64")) ? "sent" : "pending";
  } catch (error) {
    const state = error instanceof GoogleLetterReconnect ? "reconnect" : "failed";
    await updateLetterIssuance(id, version, token, state, docId);
    return state;
  }
}




