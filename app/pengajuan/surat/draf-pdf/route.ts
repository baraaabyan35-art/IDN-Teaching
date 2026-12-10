import { requireWorkspaceUser } from "@/app/workspace-auth";
import { accountRedirect } from "@/lib/account-request";
import { demoStudentId } from "@/lib/demo-student";
import { readApprovedLetter } from "../approved-letter";
import { renderDraftPdf } from "./render";

export async function GET(request: Request) {
  const user = await requireWorkspaceUser();
  if (user.role !== "pic") return new Response(null, { status: 404 });
  const id = new URL(request.url).searchParams.get("id") ?? "";
  const approved = await readApprovedLetter(id, user);
  if (!approved) return new Response(null, { status: 404 });
  try {
    const pdf = await renderDraftPdf(approved, approved.ownerId === demoStudentId);
    return new Response(pdf, { headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'attachment; filename="draf-surat-pengantar-idn.pdf"',
      "Cache-Control": "private, no-store",
    } });
  } catch {
    return accountRedirect(`/pengajuan?surat=${id}&delivery=draft-failed#pengiriman`);
  }
}
