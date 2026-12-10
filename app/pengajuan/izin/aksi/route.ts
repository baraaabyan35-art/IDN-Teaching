import { Buffer } from "node:buffer";
import { requireWorkspaceUser } from "@/app/workspace-auth";
import { accountRedirect, readAccountFormResult } from "@/lib/account-request";
import { activityDownload, readActivityFile } from "@/lib/activity-attachment";
import { permitFilesTotalLimit } from "@/lib/activity-file-limit";
import { readOptionalNote } from "@/lib/pilot";
import { saveTeachingReplyAttachment } from "@/lib/activity-schedule";
import { readPermitScan, readReportMaterial, readReportUrl, reviewPermit, sendTeachingReport, uploadPermit } from "@/lib/teaching-permit";
import { loadPermitCase } from "../permit-case";
import { renderTeachingPermit } from "../render";

export async function GET(request: Request) {
  const user = await requireWorkspaceUser();
  const query = new URL(request.url).searchParams;
  const context = await loadPermitCase(query.get("id") ?? "", user);
  if (!context?.plan) return new Response(null, { status: 404 });
  const file = query.get("file");
  if (file === "material") {
    const pdf = await readReportMaterial(context.id, context.letter.version);
    return pdf ? activityDownload(Uint8Array.from(Buffer.from(pdf, "base64")), "application/pdf", "materi-idn-mengajar")
      : new Response(null, { status: 404 });
  }
  if (file === "scan" || file === "printed-reply") {
    const scan = await readPermitScan(context.id, context.letter.version, file === "printed-reply");
    const filename = file === "printed-reply" ? "foto-surat-balasan-cetak" : "surat-izin-bertanda-tangan";
    return scan ? activityDownload(Uint8Array.from(Buffer.from(scan.base64, "base64")), scan.type, filename)
      : new Response(null, { status: 404 });
  }
  return activityDownload(Uint8Array.from(await renderTeachingPermit(context, context.plan)), "application/pdf", "surat-izin-mengajar");
}

export async function POST(request: Request) {
  const user = await requireWorkspaceUser();
  const url = new URL(request.url);
  const formResult = await readAccountFormResult(request, permitFilesTotalLimit + 16_384);
  if (!formResult.ok) {
    if (formResult.reason === "csrf") return new Response(null, { status: 400 });
    const queryId = url.searchParams.get("id") ?? "";
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(queryId)) {
      return accountRedirect("/pengajuan?izinResult=invalid-total");
    }
    const context = await loadPermitCase(queryId, user);
    if (!context?.plan) return new Response(null, { status: 404 });
    const flow = url.searchParams.get("flow");
    const resultCode = flow === "reply" ? "invalid-reply-file" : flow === "report" ? "invalid-report-file" : "invalid-total";
    const fromReview = user.role === "pic" && url.searchParams.get("returnTo") === "review";
    return accountRedirect(fromReview
      ? `/pengajuan?review=${queryId}&izinResult=${resultCode}#izin-pic`
      : `/pengajuan?izin=${queryId}&izinResult=${resultCode}#${flow === "report" ? "laporan-mengajar" : "tindakan-izin"}`);
  }
  const fields = formResult.form;
  const action = fields.get("action");
  const studentAction = action === "upload" || action === "reply" || action === "report";
  if (!studentAction && action !== "approve" && action !== "revise") return new Response(null, { status: 400 });
  if (studentAction ? user.role !== "student" : user.role !== "pic") {
    return new Response(null, { status: 403 });
  }
  const id = fields.get("id");
  const rawRevision = fields.get("revision");
  const needsRevision = action !== "reply" && action !== "report";
  if (typeof id !== "string" || (needsRevision && (typeof rawRevision !== "string" || !/^\d{1,9}$/.test(rawRevision)))) {
    return new Response(null, { status: 400 });
  }
  const context = await loadPermitCase(id, user);
  if (!context?.plan) return new Response(null, { status: 404 });
  const returnTo = fields.get("returnTo") ?? url.searchParams.get("returnTo");
  const fromReview = user.role === "pic" && returnTo === "review";
  const respond = (result: string) => fromReview
    ? accountRedirect(`/pengajuan?review=${id}&izinResult=${result}#izin-pic`)
    : accountRedirect(`/pengajuan?izin=${id}&izinResult=${result}#${action === "report" ? "laporan-mengajar" : "tindakan-izin"}`);
  const version = context.letter.version;
  if (action === "reply") {
    const file = fields.get("attachment");
    const attachment = file instanceof File ? await readActivityFile(file) : null;
    if (!attachment) return respond("invalid-reply-file");
    return respond(await saveTeachingReplyAttachment(id, version, attachment) ? "reply-saved" : "stale");
  }
  const note = readOptionalNote(fields, "note");
  if (note === undefined) return respond("invalid-note");
  if (action === "report") {
    if (!context.canReport) return respond("invalid-report-timing");
    const materialUrl = readReportUrl(fields.get("materialUrl"));
    const documentationUrl = readReportUrl(fields.get("documentationUrl"));
    const file = fields.get("materialPdf");
    const hasFile = file instanceof File && file.size > 0;
    const pdf = hasFile ? await readActivityFile(file) : null;
    if (hasFile && pdf?.type !== "application/pdf") return respond("invalid-report-file");
    if (materialUrl === undefined || !documentationUrl || (!materialUrl && !pdf)) return respond("invalid-report");
    const saved = await sendTeachingReport(id, version, { materialUrl, documentationUrl, studentNote: note }, pdf?.base64 ?? null);
    return respond(saved ? "reported" : "stale");
  }
  const revision = Number(rawRevision);
  if (action === "upload") {
    if (!context.schedule.hasAttachment) return respond("invalid-reply-required");
    const file = fields.get("attachment");
    const replyPhoto = fields.get("replyPhoto");
    if (!(file instanceof File) || !(replyPhoto instanceof File) || !replyPhoto.size) return respond("invalid-photo-required");
    if (file.size + replyPhoto.size > permitFilesTotalLimit) return respond("invalid-total");
    const [scan, printedReply] = await Promise.all([readActivityFile(file), readActivityFile(replyPhoto)]);
    if (!scan || !printedReply) return respond("invalid-file");
    return respond(await uploadPermit(id, version, revision, context.plan, scan, printedReply, note) ? "submitted" : "stale");
  }
  if (action === "approve" && context.permit?.status === "submitted") {
    if (!context.schedule.hasAttachment) return respond("invalid-reply-required");
    if (!context.permit.hasReplyPhoto) return respond("invalid-photo-required");
  }
  if (action === "revise" && !note) return respond("invalid-note");
  const saved = await reviewPermit(id, version, revision, user.userId, action === "revise", note);
  return respond(saved ? action === "revise" ? "revised" : "approved" : "stale");
}
