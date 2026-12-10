import { activityQuery, activityToday } from "./activity-schedule";
import type { ActivityAttachment } from "./activity-attachment";

export type PermitStatus = "submitted" | "revision_required" | "approved";
type Teacher = { id: string; name: string; position: string; classes: string[] };
type TeacherPlan = { classes: string[]; teachers: Teacher[] };
type PermitRow = {
  status: PermitStatus;
  revision: number;
  note: string | null;
  reviewedAt: string | null;
  hasReplyPhoto: number;
  studentNote: string | null;
};
export type TeachingPermit = PermitRow & { plan: TeacherPlan };

export function needsTeachingPermit(program: string | null) {
  return program === "mengajar-pertama" || program === "mengajar-lanjutan";
}

export async function readTeacherPlan(classes: string[], isDemo: number) {
  const unique = [...new Set(classes)];
  const available = unique.filter(Boolean).sort();
  if (!available.length) return { missing: unique, plan: null };
  const placeholders = available.map((_, i) => "$" + (i + 2)).join(", ");
  const rows = await activityQuery<{ id: string; name: string; position: string; className: string }>(
    `SELECT t.id, t.name, t.position, c.class_name AS "className"
     FROM teaching_class_teachers c JOIN teaching_teachers t ON t.id = c.teacher_id
     WHERE t.is_demo = $1 AND c.class_name IN (${placeholders}) ORDER BY t.name, t.id, c.class_name`,
    [isDemo, ...available]);
  const mapped = new Set(rows.map((row) => row.className));
  const missing = unique.filter((className) => !mapped.has(className));
  if (missing.length) return { missing, plan: null };
  const teachers = new Map<string, Teacher>();
  for (const { id, name, position, className } of rows) {
    const teacher = teachers.get(id);
    if (teacher) teacher.classes.push(className);
    else teachers.set(id, { id, name, position, classes: [className] });
  }
  return { missing, plan: { classes: available, teachers: [...teachers.values()] } };
}

export async function readTeachingPermit(id: string, version: number): Promise<TeachingPermit | undefined> {
  const [row] = await activityQuery<PermitRow & { teacherPlan: string }>(
    `SELECT status, revision, note, reviewed_at AS "reviewedAt", teacher_plan AS "teacherPlan",
       CASE WHEN reply_photo_type IS NULL THEN 0 ELSE 1 END AS "hasReplyPhoto", student_note AS "studentNote"
     FROM teaching_permits WHERE submission_id = $1 AND version = $2`, [id, version]);
  if (!row) return;
  const { teacherPlan, ...permit } = row;
  return { ...permit, plan: JSON.parse(teacherPlan) as TeacherPlan };
}

export async function readPermitScan(id: string, version: number, printedReply: boolean) {
  const columns = printedReply ? "reply_photo_base64 AS base64, reply_photo_type AS type"
    : "scan_base64 AS base64, scan_type AS type";
  const [row] = await activityQuery<ActivityAttachment>(
    `SELECT ${columns} FROM teaching_permits
     WHERE submission_id = $1 AND version = $2`, [id, version]);
  return row?.type ? row : undefined;
}

export async function uploadPermit(id: string, version: number, revision: number, plan: TeacherPlan,
  scan: ActivityAttachment, printedReply: ActivityAttachment, studentNote: string | null) {
  const rows = revision === 0
    ? await activityQuery(`INSERT INTO teaching_permits
      (submission_id, version, teacher_plan, revision, status, scan_base64, scan_type, reply_photo_base64, reply_photo_type, student_note)
      SELECT $1, $2, $3, 1, 'submitted', $4, $5, $6, $7, $8
      FROM activity_schedules WHERE submission_id = $1 AND version = $2
        AND confirmed_at IS NOT NULL AND attachment_type IS NOT NULL
      ON CONFLICT (submission_id, version) DO NOTHING RETURNING submission_id`,
    [id, version, JSON.stringify(plan), scan.base64, scan.type, printedReply.base64, printedReply.type, studentNote], true)
    : await activityQuery(`UPDATE teaching_permits SET revision = revision + 1, status = 'submitted',
      scan_base64 = $4, scan_type = $5, reply_photo_base64 = $6, reply_photo_type = $7,
      student_note = $8, note = NULL, reviewed_at = NULL, reviewed_by = NULL
      WHERE submission_id = $1 AND version = $2 AND revision = $3 AND status = 'revision_required'
      RETURNING submission_id`, [id, version, revision, scan.base64, scan.type, printedReply.base64, printedReply.type, studentNote], true);
  return rows.length > 0;
}

export async function reviewPermit(id: string, version: number, revision: number, picId: string, revise: boolean, note: string | null) {
  const rows = await activityQuery(`UPDATE teaching_permits
    SET status = $4, note = $5, reviewed_by = $6, reviewed_at = $7
    WHERE submission_id = $1 AND version = $2 AND revision = $3 AND status = 'submitted'
      AND ($4 = 'revision_required' OR reply_photo_type IS NOT NULL)
    RETURNING submission_id`, [id, version, revision, revise ? "revision_required" : "approved",
    note, picId, new Date().toISOString()]);
  return rows.length > 0;
}

export function readReportUrl(input: FormDataEntryValue | null) {
  if (input === null || (typeof input === "string" && !input.trim())) return null;
  if (typeof input !== "string" || input.length > 2000 || /[\u0000-\u001f\u007f]/.test(input)) return undefined;
  try {
    const url = new URL(input.trim());
    if (url.protocol === "https:" && !url.username && !url.password) return url.href;
  } catch {}
  return undefined;
}

type ReportDetails = { materialUrl: string | null; documentationUrl: string; studentNote: string | null };

export async function readTeachingReport(id: string, version: number) {
  const [row] = await activityQuery<ReportDetails & { hasMaterialPdf: number; sentAt: string }>(
    `SELECT material_url AS "materialUrl", documentation_url AS "documentationUrl", student_note AS "studentNote",
       CASE WHEN material_pdf IS NULL THEN 0 ELSE 1 END AS "hasMaterialPdf", sent_at AS "sentAt"
     FROM teaching_reports WHERE submission_id = $1 AND version = $2`, [id, version]);
  return row;
}

export async function readReportMaterial(id: string, version: number) {
  const [row] = await activityQuery<{ pdf: string | null }>(
    'SELECT material_pdf AS pdf FROM teaching_reports WHERE submission_id = $1 AND version = $2', [id, version]);
  return row?.pdf;
}

export async function sendTeachingReport(id: string, version: number, details: ReportDetails, materialPdf: string | null) {
  const rows = await activityQuery(`INSERT INTO teaching_reports
    (submission_id, version, material_url, material_pdf, documentation_url, student_note, sent_at)
    SELECT $1, $2, $3, $4, $5, $6, $7
    FROM teaching_permits p JOIN activity_schedules a ON a.submission_id = p.submission_id AND a.version = p.version
    WHERE p.submission_id = $1 AND p.version = $2 AND p.status = 'approved' AND a.end_date <= $8
    ON CONFLICT (submission_id, version) DO NOTHING RETURNING submission_id`,
  [id, version, details.materialUrl, materialPdf, details.documentationUrl, details.studentNote, new Date().toISOString(), activityToday()]);
  return rows.length > 0;
}
