import { env } from "cloudflare:workers";
import { neonDb } from "@/db/neon";
import type { ActivityAttachment } from "./activity-attachment";
import type { PermitStatus } from "./teaching-permit";

export type PortalSchedule = {
  id: string;
  version: number;
  school: string;
  schoolReply: string;
  hasAttachment: number;
  startDate: string | null;
  endDate: string | null;
  confirmedAt: string | null;
  isDemo: number;
  permitStatus: PermitStatus | null;
  studentNote: string | null;
  picNote: string | null;
  reportSentAt: string | null;
};

type PortalBlock = { id: string; startDate: string; endDate: string; reason: string };
type SqlValue = string | number | null;
type Dates = { startDate: string; endDate: string };
type ActivityRestriction = Dates & { kind: "blocked" | "busy" };

const jakartaDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit",
});

export function activityToday() {
  return jakartaDate.format(new Date());
}

export function readActivityDate(value: unknown) {
  return typeof value === "string" && /^20\d{2}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(`${value}T00:00:00Z`)) &&
    new Date(`${value}T00:00:00Z`).toISOString().startsWith(value) ? value : null;
}

export function readActivityDates(form: FormData, allowSingleDay = false): Dates | null {
  const startDate = readActivityDate(form.get("startDate"));
  const rawEnd = form.get("endDate");
  const endDate = allowSingleDay && (rawEnd === null || rawEnd === "") ? startDate : readActivityDate(rawEnd);
  return startDate && endDate && startDate >= activityToday() && endDate >= startDate
    ? { startDate, endDate } : null;
}

export async function activityQuery<T>(query: string, args: SqlValue[] = [], lockDates = false) {
  const pg = neonDb();
  if (pg) {
    if (lockDates) {
      // Separate statements in Read Committed so mutations see rows committed by the previous date writer.
      const [, rows] = await pg.transaction([
        pg`SELECT pg_advisory_xact_lock(68192001)`,
        pg.query(query, args),
      ], { isolationLevel: "ReadCommitted" });
      return rows as T[];
    }
    return await pg.query(query, args) as T[];
  }
  const d1Query = query.replace(/\$(\d+)/g, "?$1");
  const db = env.DB;
  if (!db) throw new Error("Activity storage is unavailable");
  return (await db.prepare(d1Query).bind(...args).all<T>()).results;
}

const scheduleColumns = `
  a.submission_id AS id, a.version, s.institution AS school, a.school_reply AS "schoolReply",
  CASE WHEN a.attachment_type IS NULL THEN 0 ELSE 1 END AS "hasAttachment",
  a.start_date AS "startDate", a.end_date AS "endDate",
  a.confirmed_at AS "confirmedAt", a.is_demo AS "isDemo", p.status AS "permitStatus",
  a.student_note AS "studentNote", a.pic_note AS "picNote", r.sent_at AS "reportSentAt"`;

export async function listPortalSchedules(ids?: string[]) {
  if (ids && !ids.length) return [];
  const scope = ids ? `AND a.submission_id IN (${ids.map((_, index) => "$" + (index + 1)).join(",")})` : "";
  return activityQuery<PortalSchedule>(`SELECT ${scheduleColumns}
    FROM activity_schedules a JOIN submissions s ON s.id = a.submission_id AND s.draft_version = a.version
    LEFT JOIN teaching_permits p ON p.submission_id = a.submission_id AND p.version = a.version
    LEFT JOIN teaching_reports r ON r.submission_id = a.submission_id AND r.version = a.version
    WHERE s.status = 'approved_pending_google' ${scope} ORDER BY a.start_date, a.submission_id`, ids);
}

export async function listPortalBlocks() {
  return activityQuery<PortalBlock>(`SELECT id, start_date AS "startDate", end_date AS "endDate", reason
    FROM activity_blocks ORDER BY start_date, end_date`);
}

export async function readActivityAttachment(id: string, version: number) {
  const [row] = await activityQuery<{ base64: string; type: string }>(`SELECT attachment_base64 AS base64, attachment_type AS type
    FROM activity_schedules WHERE submission_id = $1 AND version = $2 AND attachment_type IS NOT NULL`, [id, version]);
  return row;
}

export async function saveTeachingReplyAttachment(id: string, version: number, attachment: ActivityAttachment) {
  const rows = await activityQuery(`UPDATE activity_schedules
    SET attachment_base64 = $3, attachment_type = $4
    WHERE submission_id = $1 AND version = $2 AND confirmed_at IS NOT NULL
      AND (attachment_type IS NULL OR NOT EXISTS (
        SELECT 1 FROM teaching_permits
        WHERE submission_id = $1 AND version = $2 AND status IN ('submitted', 'approved')
      ))
    RETURNING submission_id`, [id, version, attachment.base64, attachment.type], true);
  return rows.length > 0;
}

export async function saveActivityReply(id: string, version: number, reply: string,
  attachment: { base64: string; type: string } | null, memberIds: string[], demo: boolean) {
  const rows = await activityQuery(`INSERT INTO activity_schedules
    (submission_id, version, school_reply, attachment_base64, attachment_type, member_ids, is_demo)
    VALUES ($1, $2, $3, $4, $5, $6, $7)
    ON CONFLICT (submission_id, version) DO UPDATE SET school_reply = excluded.school_reply,
      attachment_base64 = excluded.attachment_base64, attachment_type = excluded.attachment_type
    WHERE activity_schedules.start_date IS NULL RETURNING submission_id`,
  [id, version, reply, attachment?.base64 ?? null, attachment?.type ?? null, JSON.stringify(memberIds), demo ? 1 : 0], true);
  return rows.length > 0;
}

function sharedMembers() {
  const isNeon = Boolean(neonDb());
  const members = (table: string, alias: string) => isNeon
    ? `jsonb_array_elements_text(${table}.member_ids::jsonb) AS ${alias}(value)`
    : `json_each(${table}.member_ids) AS ${alias}`;
  return `other.submission_id <> a.submission_id AND other.is_demo = a.is_demo
    AND EXISTS (SELECT 1 FROM ${members("other", "lhs")} JOIN ${members("a", "rhs")} ON lhs.value = rhs.value)`;
}

// Use only the date ranges for the student's group. Other applications and members stay private.
export async function listActivityRestrictions(id: string, version: number, since = activityToday()) {
  return activityQuery<ActivityRestriction>(`SELECT start_date AS "startDate", end_date AS "endDate", 'blocked' AS kind
    FROM activity_blocks WHERE end_date >= $3
    UNION
    SELECT other.start_date AS "startDate", other.end_date AS "endDate", 'busy' AS kind
    FROM activity_schedules a JOIN activity_schedules other ON ${sharedMembers()}
    WHERE a.submission_id = $1 AND a.version = $2 AND other.end_date >= $3
    ORDER BY "startDate", "endDate", kind`, [id, version, since]);
}

export async function saveActivityDates(id: string, version: number, { startDate, endDate }: Dates, confirm: boolean, note: string | null) {
  const matchProposal = confirm ? "AND a.start_date = $3 AND a.end_date = $4" : "";
  const rows = await activityQuery(`UPDATE activity_schedules AS a
    SET start_date = $3, end_date = $4, confirmed_at = $5, ${confirm ? "pic_note" : "student_note"} = $6
    WHERE a.submission_id = $1 AND a.version = $2 AND a.confirmed_at IS NULL ${matchProposal}
      AND NOT EXISTS (SELECT 1 FROM activity_blocks b WHERE b.start_date <= $4 AND b.end_date >= $3)
      AND NOT EXISTS (
        SELECT 1 FROM activity_schedules other
        WHERE ${sharedMembers()} AND other.start_date <= $4 AND other.end_date >= $3
      )
    RETURNING submission_id`, [id, version, startDate, endDate, confirm ? new Date().toISOString() : null, note], true);
  return rows.length > 0;
}

export async function changeActivityBlock(id: string, actorId: string, dates?: Dates, reason?: string) {
  const rows = dates ? await activityQuery(`INSERT INTO activity_blocks (id, start_date, end_date, reason, actor_id)
    SELECT $1, $2, $3, $4, $5
    WHERE NOT EXISTS (SELECT 1 FROM activity_blocks b WHERE b.start_date <= $3 AND b.end_date >= $2)
      AND NOT EXISTS (
        SELECT 1 FROM activity_schedules a WHERE a.is_demo = 0 AND a.confirmed_at IS NOT NULL
          AND a.start_date <= $3 AND a.end_date >= $2
      )
    RETURNING id`, [id, dates.startDate, dates.endDate, reason ?? "", actorId], true)
    : await activityQuery("DELETE FROM activity_blocks WHERE id = $1 RETURNING id", [id], true);
  return rows.length > 0;
}

export async function getStudentActivityStatuses() {
  const now = activityToday();
  const rows = await activityQuery<{ memberIds: string; startDate: string; confirmedAt: string | null; program: string; permitStatus: PermitStatus | null }>(
    `SELECT a.member_ids AS "memberIds", a.start_date AS "startDate", a.confirmed_at AS "confirmedAt", s.program,
       p.status AS "permitStatus"
     FROM activity_schedules a JOIN submissions s ON s.id = a.submission_id AND s.draft_version = a.version
     LEFT JOIN teaching_permits p ON p.submission_id = a.submission_id AND p.version = a.version
     WHERE a.end_date >= $1 AND s.status = 'approved_pending_google'
     ORDER BY CASE
       WHEN a.confirmed_at IS NOT NULL AND a.start_date <= $1 AND (s.program = 'visit' OR p.status = 'approved') THEN 0
       WHEN a.confirmed_at IS NOT NULL THEN 1
       ELSE 2
     END, a.start_date, a.submission_id`, [now]);
  const statuses = new Map<string, string>();
  for (const row of rows) {
    const label = !row.confirmedAt ? "Jadwal diajukan"
      : row.program !== "visit" && row.permitStatus !== "approved" ? "Izin belum selesai"
        : row.startDate > now ? "Terjadwal"
          : row.program === "visit" ? "Sedang visit" : "Sedang mengajar";
    for (const id of JSON.parse(row.memberIds) as string[]) {
      if (!statuses.has(id)) statuses.set(id, label);
    }
  }
  return statuses;
}
