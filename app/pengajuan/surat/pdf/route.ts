import { Buffer } from "node:buffer";
import { and, eq } from "drizzle-orm";
import { requireWorkspaceUser } from "@/app/workspace-auth";
import { getDb } from "@/db";
import { neonDb } from "@/db/neon";
import { releasedLetters } from "@/db/schema";
import { accountRedirect, readAccountForm } from "@/lib/account-request";
import { demoStudentId } from "@/lib/demo-student";
import { readApprovedLetter } from "../approved-letter";
import { renderDraftPdf } from "../draf-pdf/render";
import { readLetterIssuance } from "../issuance-store";

const maxPdfBytes = 1024 * 1024;

export async function GET(request: Request) {
  const user = await requireWorkspaceUser();
  const id = new URL(request.url).searchParams.get("id") ?? "";
  const approved = await readApprovedLetter(id, user);
  if (!approved) return new Response(null, { status: 404 });

  const pg = neonDb();
  const [row] = pg ? await pg`SELECT pdf_base64 AS "pdfBase64" FROM public.released_letters
    WHERE submission_id = ${id} AND version = ${approved.version}`
    : await getDb().select({ pdfBase64: releasedLetters.pdfBase64 }).from(releasedLetters).where(and(
      eq(releasedLetters.submissionId, id), eq(releasedLetters.version, approved.version),
    )).limit(1);
  if (!row) return new Response(null, { status: 404 });
  const filename = approved.ownerId === demoStudentId ? "surat-pengantar-idn-uji.pdf" : "surat-pengantar-idn.pdf";
  return new Response(Uint8Array.from(Buffer.from(row.pdfBase64, "base64")), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function POST(request: Request) {
  const user = await requireWorkspaceUser();
  if (user.role !== "pic") return new Response(null, { status: 403 });
  const form = await readAccountForm(request, maxPdfBytes + 4096);
  const id = form?.get("id");
  if (typeof id !== "string") return new Response(null, { status: 400 });
  const approved = await readApprovedLetter(id, user);
  if (!approved) return new Response(null, { status: 404 });
  const respond = (status: string) => accountRedirect(`/pengajuan?surat=${id}&delivery=${status}#pengiriman`);
  let bytes: Buffer;
  const demo = approved.ownerId === demoStudentId;
  if (form?.get("mode") === "demo") {
    if (!demo) return new Response(null, { status: 404 });
    try { bytes = Buffer.from(await renderDraftPdf(approved, true)); }
    catch { return respond("draft-failed"); }
  } else {
    if (demo || approved.letterSequence === null) return respond("no-number");
    if (approved.data.memberDetails?.length || await readLetterIssuance(id, approved.version)) return respond("exists");
    const file = form?.get("pdf");
    if (!(file instanceof File) || file.size > maxPdfBytes || file.size < 12) return respond("invalid");
    bytes = Buffer.from(await file.arrayBuffer());
    if (bytes.subarray(0, 5).toString("ascii") !== "%PDF-" ||
        !bytes.subarray(-1024).toString("latin1").trimEnd().endsWith("%%EOF")) return respond("invalid");
  }

  const pdfBase64 = bytes.toString("base64");
  const pg = neonDb();
  const inserted = pg ? (await pg`INSERT INTO public.released_letters (submission_id, version, pdf_base64, released_by)
    VALUES (${id}, ${approved.version}, ${pdfBase64}, ${user.userId})
    ON CONFLICT (submission_id, version) DO NOTHING RETURNING submission_id`).length
    : (await getDb().insert(releasedLetters).values({
      submissionId: id, version: approved.version, pdfBase64, releasedBy: user.userId,
    }).onConflictDoNothing().returning({ id: releasedLetters.submissionId })).length;
  return respond(inserted ? "sent" : "exists");
}
