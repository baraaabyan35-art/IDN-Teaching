import { Buffer } from "node:buffer";
import { requireWorkspaceUser } from "@/app/workspace-auth";
import { accountRedirect, readAccountFormResult } from "@/lib/account-request";
import { activityDownload, activityFileLimit, readActivityFile } from "@/lib/activity-attachment";
import { changeActivityBlock, listActivityRestrictions, readActivityAttachment, readActivityDate, readActivityDates, saveActivityDates, saveActivityReply } from "@/lib/activity-schedule";
import { demoStudentId } from "@/lib/demo-student";
import { readOptionalNote } from "@/lib/pilot";
import { readApprovedLetter } from "../../surat/approved-letter";
import { listReleasedVersions } from "../../surat/released-pdf";

export async function GET(request: Request) {
  const user = await requireWorkspaceUser();
  const id = new URL(request.url).searchParams.get("id") ?? "";
  const approved = await readApprovedLetter(id, user);
  if (!approved) return new Response(null, { status: 404 });
  const attachment = await readActivityAttachment(id, approved.version);
  if (!attachment) return new Response(null, { status: 404 });
  return activityDownload(Uint8Array.from(Buffer.from(attachment.base64, "base64")), attachment.type, "balasan-mitra");
}

export async function POST(request: Request) {
  const user = await requireWorkspaceUser();
  if (user.role === "inactive") return new Response(null, { status: 403 });
  const formResult = await readAccountFormResult(request, activityFileLimit + 4096);
  if (!formResult.ok) {
    if (formResult.reason === "csrf") return new Response(null, { status: 400 });
    const queryId = new URL(request.url).searchParams.get("id") ?? "";
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(queryId)) {
      return accountRedirect("/pengajuan?jadwalResult=invalid-reply");
    }
    const approved = await readApprovedLetter(queryId, user);
    if (!approved || (await listReleasedVersions([queryId])).get(queryId) !== approved.version) {
      return new Response(null, { status: 404 });
    }
    const target = user.role === "pic" ? "review" : "jadwal";
    return accountRedirect(`/pengajuan?${target}=${queryId}&jadwalResult=invalid-reply#jadwal-kegiatan`);
  }
  const fields = formResult.form;
  const action = fields.get("action");
  if (action === "block" || action === "unblock") {
    if (user.role !== "pic") return new Response(null, { status: 403 });
    const respond = (value: string) => accountRedirect(`/pengajuan?view=kalender&jadwalResult=${value}#blokir-tanggal`);
    if (action === "unblock") {
      const blockId = fields.get("id");
      if (typeof blockId !== "string" || !/^[0-9a-f-]{36}$/.test(blockId)) return respond("invalid");
      return respond(await changeActivityBlock(blockId, user.userId) ? "unblocked" : "unavailable");
    }
    const dates = readActivityDates(fields);
    const input = fields.get("reason");
    const reason = typeof input === "string" ? input.trim() : "";
    if (!dates || !reason || reason.length > 160) return respond("invalid");
    return respond(await changeActivityBlock(crypto.randomUUID(), user.userId, dates, reason) ? "blocked" : "unavailable");
  }
  if (action !== "reply" && action !== "propose" && action !== "confirm") return new Response(null, { status: 400 });
  if ((action === "confirm") !== (user.role === "pic")) return new Response(null, { status: 403 });
  const id = fields.get("id");
  if (typeof id !== "string") return new Response(null, { status: 400 });
  const approved = await readApprovedLetter(id, user);
  if (!approved || (await listReleasedVersions([id])).get(id) !== approved.version) {
    return new Response(null, { status: 404 });
  }
  const respond = (value: string, preserveDates = false) => {
    const query = new URLSearchParams({ [user.role === "pic" ? "review" : "jadwal"]: id, jadwalResult: value });
    if (preserveDates) {
      const start = readActivityDate(fields.get("startDate"));
      const end = readActivityDate(fields.get("endDate"));
      if (start) query.set("mulai", start);
      if (end) query.set("selesai", end);
    }
    return accountRedirect(`/pengajuan?${query}#jadwal-kegiatan`);
  };
  if (action === "reply") {
    const input = fields.get("schoolReply");
    const reply = typeof input === "string" ? input.trim() : "";
    const file = fields.get("attachment");
    if (reply.length > 500) return respond("invalid-reply");
    let attachment = null;
    if (file instanceof File && file.size > 0) {
      attachment = await readActivityFile(file);
      if (!attachment) return respond("invalid-reply");
    }
    if (!attachment && !reply) return respond("invalid-reply");
    const memberIds = Array.from(new Set((approved.data.memberDetails ?? []).map((student) => student.id)));
    return respond(await saveActivityReply(id, approved.version, reply, attachment, memberIds, approved.ownerId === demoStudentId)
      ? "reply-saved" : "unavailable");
  }
  const confirming = action === "confirm";
  const dates = readActivityDates(fields, !confirming);
  const note = readOptionalNote(fields, "note");
  if (note === undefined) return respond("invalid-note", !confirming);
  if (!dates) return respond("invalid-dates", !confirming);
  if (await saveActivityDates(id, approved.version, dates, confirming, note)) {
    return respond(confirming ? "confirmed" : "proposed");
  }
  const restrictions = (await listActivityRestrictions(id, approved.version, dates.startDate))
    .filter(({ startDate }) => startDate <= dates.endDate);
  const result = restrictions.some(({ kind }) => kind === "blocked") ? "blocked-dates"
    : restrictions.length ? "busy-dates" : "unavailable";
  return respond(result, !confirming);
}
