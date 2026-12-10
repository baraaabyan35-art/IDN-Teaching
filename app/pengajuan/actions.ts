"use server";

import { env } from "cloudflare:workers";
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { neonDb } from "@/db/neon";
import { auditEvents, pilotStudents, submissions, submissionVersions } from "@/db/schema";
import { normalizePilotEmail, programs, readField, readGroupDraft, readOptionalNote, readPortalDraft } from "@/lib/pilot";
import { picUser, requireWorkspaceUser } from "../workspace-auth";
import { draftOwner, editableOwner } from "./access";
import { getPickerRoster } from "@/lib/portal-data";
import { demoStudentId } from "@/lib/demo-student";
import { issueApprovedLetter } from "./surat/issue-letter";

async function draftFields(form: FormData, user: { role: string; userId: string }) {
  if (user.role === "legacy") {
    const fields = readGroupDraft(form);
    return fields && { ...fields, location: null, memberIds: [] as string[] };
  }
  const fields = readPortalDraft(form);
  if (!fields) return null;
  const roster = new Map((await getPickerRoster(user.userId)).map((student) => [student.id, student.name]));
  const members = fields.memberIds.map((id) => roster.get(id));
  if (!members.every((name): name is string => !!name)) return null;
  return { ...fields, members, applicantName: `Kelompok ${members[0]}`.slice(0, 100),
    activity: programs[fields.program as keyof typeof programs] };
}

export async function manageStudentAccess(form: FormData) {
  const user = await picUser();
  if (!user || env.PILOT_LEGACY_EMAIL_LOGIN !== "1") redirect("/pengajuan");
  const email = normalizePilotEmail(readField(form, "email", 254) ?? "");
  const action = form.get("action");
  if (!email || (action !== "register" && action !== "revoke")) redirect("/pengajuan?result=invalid");
  const pg = neonDb();
  if (pg) {
    if (action === "revoke") {
      const rows = await pg`UPDATE public.pilot_students SET revoked_at = now(), revoked_by = ${user.userId}
        WHERE email = ${email} AND revoked_at IS NULL RETURNING email`;
      redirect(rows.length ? "/pengajuan?result=revoked" : "/pengajuan?result=inactive");
    }
    await pg`INSERT INTO public.pilot_students (email, added_by) VALUES (${email}, ${user.userId})
      ON CONFLICT (email) DO UPDATE SET revoked_at = NULL, revoked_by = NULL
      WHERE pilot_students.revoked_at IS NOT NULL`;
    redirect("/pengajuan?result=registered");
  }
  const db = getDb();
  if (action === "revoke") {
    const result = await db.update(pilotStudents)
      .set({ revokedAt: new Date().toISOString(), revokedBy: user.userId })
      .where(and(eq(pilotStudents.email, email), isNull(pilotStudents.revokedAt)));
    redirect(result.meta.changes ? "/pengajuan?result=revoked" : "/pengajuan?result=inactive");
  }
  await db.insert(pilotStudents).values({ email, addedBy: user.userId })
    .onConflictDoUpdate({
      target: pilotStudents.email,
      set: { revokedAt: null, revokedBy: null },
      setWhere: isNotNull(pilotStudents.revokedAt),
    });
  redirect("/pengajuan?result=registered");
}

async function requireActiveStudent() {
  const user = await requireWorkspaceUser();
  if (user.role !== "student" && user.role !== "legacy") redirect("/pengajuan");
  return user;
}

function readVersion(form: FormData, field = "draftVersion") {
  const input = readField(form, field, 10);
  return input && /^[1-9]\d*$/.test(input) && Number(input) <= 2147483647 ? Number(input) : null;
}

function invalidDraftRedirect(form: FormData): never {
  const params = new URLSearchParams();
  const draftId = readField(form, "draftId", 36);
  const program = readField(form, "program", 30);
  if (draftId && /^[0-9a-f-]{36}$/.test(draftId)) {
    params.set("draft", draftId);
    params.set("edit", "1");
  } else if (program && Object.hasOwn(programs, program)) {
    params.set("program", program);
  }
  params.set("result", "invalid");
  redirect(`/pengajuan?${params.toString()}#formulir`);
}

export async function saveDraft(form: FormData) {
  const user = await requireActiveStudent();
  const fields = await draftFields(form, user);
  const studentNote = readOptionalNote(form, "studentNote");
  if (!fields || studentNote === undefined) invalidDraftRedirect(form);
  const id = readField(form, "draftId", 36);
  const pg = neonDb();
  if (form.has("draftId")) {
    const version = readVersion(form);
    if (!id || version === null) invalidDraftRedirect(form);
    const saved = pg ? (await pg`UPDATE public.submissions SET applicant_name = ${fields.applicantName},
      institution = ${fields.institution}, activity = ${fields.activity}, program = ${fields.program},
      student_note = ${studentNote},
      members = ${JSON.stringify(fields.members)}::jsonb, location = ${fields.location}, member_ids = ${JSON.stringify(fields.memberIds)}::jsonb, status = 'draft', draft_version = draft_version + 1
      WHERE id = ${id} AND owner_id = ${user.userId} AND draft_version = ${version}
        AND status IN ('draft', 'revision_requested') RETURNING id`).length
    : (await getDb().update(submissions)
      .set({ ...fields, studentNote, status: "draft", draftVersion: sql`${submissions.draftVersion} + 1` })
      .where(and(editableOwner(id, user.userId), eq(submissions.draftVersion, version)))).meta.changes;
    if (!saved) redirect("/pengajuan?result=stale");
    redirect(`/pengajuan?draft=${encodeURIComponent(id)}&result=draft-saved`);
  }
  const newId = crypto.randomUUID();
  if (pg) await pg`INSERT INTO public.submissions
    (id, owner_id, applicant_name, applicant_email, institution, activity, program, members, location, member_ids, student_note, status)
    VALUES (${newId}, ${user.userId}, ${fields.applicantName}, 'pilot@example.invalid',
      ${fields.institution}, ${fields.activity}, ${fields.program}, ${JSON.stringify(fields.members)}::jsonb, ${fields.location}, ${JSON.stringify(fields.memberIds)}::jsonb, ${studentNote}, 'draft')`;
  else await getDb().insert(submissions).values({
    ...fields, studentNote, id: newId, ownerId: user.userId, applicantEmail: "pilot@example.invalid", status: "draft",
  });
  redirect(`/pengajuan?draft=${newId}&result=draft-saved`);
}

export async function sendDraft(form: FormData) {
  const user = await requireActiveStudent();
  const id = readField(form, "draftId", 36);
  const version = readVersion(form);
  if (!id || version === null) redirect("/pengajuan?result=invalid");
  const pg = neonDb();
  if (pg) {
    const [result] = await pg`SELECT public.send_submission(${id}, ${user.userId}, ${version}) AS changed`;
    redirect(result.changed ? "/pengajuan?result=submitted" : "/pengajuan?result=stale");
  }
  const db = getDb();
  const cohort = user.userId === demoStudentId ? "demo" : "active";
  const pending = and(draftOwner(id, user.userId), eq(submissions.draftVersion, version), sql`(
    json_array_length(${submissions.memberIds}) = 0 AND ${submissions.location} IS NULL OR
    json_array_length(${submissions.memberIds}) BETWEEN 1 AND CASE WHEN ${submissions.program} = 'visit' THEN 2 ELSE 5 END
    AND json_array_length(${submissions.memberIds}) = (
      SELECT count(*) FROM student_directory d WHERE d.id IN (SELECT value FROM json_each(${submissions.memberIds}))
        AND d.status = ${cohort}
    )
  )`);
  const [, , update] = await db.batch([
    db.insert(submissionVersions).select(db.select({
      submissionId: submissions.id,
      version: submissions.draftVersion,
      data: sql`json_object(
        'applicantName', ${submissions.applicantName}, 'program', ${submissions.program},
        'members', json(${submissions.members}), 'institution', ${submissions.institution},
        'activity', ${submissions.activity}, 'studentNote', ${submissions.studentNote},
        'location', ${submissions.location}, 'memberIds', json(${submissions.memberIds}),
        'memberDetails', json((SELECT json_group_array(json_object('id', d.id, 'name', d.name,
          'className', d.class_name, 'nis', d.nis, 'nisn', d.nisn, 'status', d.status) ORDER BY selected.key)
          FROM json_each(${submissions.memberIds}) selected JOIN student_directory d ON d.id = selected.value))
      )`.as("data"),
      sentAt: sql<string>`CURRENT_TIMESTAMP`.as("sent_at"),
    }).from(submissions).where(pending)),
    db.insert(auditEvents).select(db.select({
      id: sql<number>`NULL`.as("id"),
      submissionId: submissions.id,
      action: sql<string>`'submitted'`.as("action"),
      actorId: sql<string>`${user.userId}`.as("actor_id"),
      reviewVersion: submissions.draftVersion,
      note: sql`NULL`.as("note"),
      createdAt: sql<string>`CURRENT_TIMESTAMP`.as("created_at"),
    }).from(submissions).where(pending)),
    db.update(submissions).set({ status: "submitted", revisionNote: null }).where(pending),
  ]);
  redirect(update.meta.changes ? "/pengajuan?result=submitted" : "/pengajuan?result=stale");
}

export async function decide(form: FormData) {
  const user = await picUser();
  if (!user) redirect("/pengajuan");
  const id = readField(form, "id", 36);
  const version = readVersion(form, "reviewVersion");
  const decision = form.get("decision");
  if (!id || version === null || !/^[0-9a-f-]{36}$/.test(id) || (decision !== "approve" && decision !== "revise")) {
    redirect("/pengajuan?result=invalid");
  }
  const approve = decision === "approve";
  const note = readOptionalNote(form, "revisionNote");
  if (note === undefined) redirect("/pengajuan?result=invalid");
  if (!approve && !note) redirect(`/pengajuan?review=${encodeURIComponent(id)}&result=note`);
  const decisionDestination = (changed: boolean) => changed && approve
    ? `/pengajuan?surat=${encodeURIComponent(id)}&result=reviewed`
    : `/pengajuan?review=${encodeURIComponent(id)}&result=${changed ? "reviewed" : "closed"}#review-title`;
  const pg = neonDb();
  if (pg) {
    const [result] = await pg`SELECT public.decide_submission(${id}, ${version}, ${user.userId}, ${decision}, ${note}) AS changed`;
    if (result.changed && approve) await issueApprovedLetter(id, user);
    redirect(decisionDestination(result.changed));
  }
  const pending = and(eq(submissions.id, id), eq(submissions.draftVersion, version),
    eq(submissions.status, "submitted"), isNotNull(submissions.ownerId));
  const db = getDb();
  const [, update] = await db.batch([
    db.insert(auditEvents).select(db.select({
      id: sql<number>`NULL`.as("id"),
      submissionId: submissions.id,
      action: sql<string>`${decision}`.as("action"),
      actorId: sql<string>`${user.userId}`.as("actor_id"),
      reviewVersion: submissions.draftVersion,
      note: sql`${note}`.as("note"),
      createdAt: sql<string>`CURRENT_TIMESTAMP`.as("created_at"),
    }).from(submissions).where(pending)),
    db.update(submissions).set({
      status: approve ? "approved_pending_google" : "revision_requested",
      approvedBy: approve ? user.userId : null,
      approvedAt: approve ? new Date().toISOString() : null,
      revisionNote: approve ? null : note,
      approvalNote: approve ? note : null,
    }).where(pending),
  ]);
  if (update.meta.changes && approve) await issueApprovedLetter(id, user);
  redirect(decisionDestination(update.meta.changes > 0));
}




