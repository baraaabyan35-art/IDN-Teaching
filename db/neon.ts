import { env } from "cloudflare:workers";
import { neon } from "@neondatabase/serverless";
import type { OperationalStage } from "@/app/pengajuan/queue-nav";
import type { GroupSnapshot, submissions, submissionVersions, auditEvents } from "./schema";

export function neonDb() {
  return env.DATABASE_URL ? neon(env.DATABASE_URL) : null;
}

type NeonDb = NonNullable<ReturnType<typeof neonDb>>;
type Submission = typeof submissions.$inferSelect;
type Login = { id: string; passwordHash: string; version: number; temporaryUntil: number | null };
type Student = Login & { username: string; name: string };
type Account = { id: string; username: string; name: string; passwordHash: string; temporaryUntil: number; changedBy: string; activationHash?: string | null };

export async function loginAttempt(db: NeonDb, username: string, window: number) {
  const [row] = await db`
    UPDATE public.student_accounts SET attempt_window = ${window},
      attempts = CASE WHEN attempt_window = ${window} THEN attempts + 1 ELSE 1 END
    WHERE username = ${username} AND disabled_at IS NULL AND (attempt_window <> ${window} OR attempts < 8)
    RETURNING id, password_hash AS "passwordHash", version, temporary_until::float8 AS "temporaryUntil"
  `;
  return row as Login | undefined;
}

export async function currentNeonStudent(db: NeonDb, tokenHash: string, now: number) {
  const [row] = await db`
    SELECT a.id, a.username, a.name, a.password_hash AS "passwordHash", a.version,
      a.temporary_until::float8 AS "temporaryUntil"
    FROM public.student_sessions s JOIN public.student_accounts a ON a.id = s.account_id AND a.version = s.version
    WHERE s.token_hash = ${tokenHash} AND s.expires_at > ${now} AND a.disabled_at IS NULL
  `;
  return (row as Student | undefined) ?? null;
}

export async function createNeonAccounts(db: NeonDb, accounts: Account[]) {
  try {
    await db.transaction(accounts.map((a) => db`
      INSERT INTO public.student_accounts (id, username, name, password_hash, temporary_until, changed_by, activation_hash)
      VALUES (${a.id}, ${a.username}, ${a.name}, ${a.passwordHash}, ${a.temporaryUntil}, ${a.changedBy}, ${a.activationHash ?? null})
    `));
    return true;
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "23505" &&
      (await db`SELECT 1 FROM public.student_accounts WHERE username = ANY(${accounts.map((a) => a.username)}::text[]) LIMIT 1`).length) {
      return false;
    }
    throw error;
  }
}

const submissionColumns = `id, owner_id AS "ownerId", applicant_name AS "applicantName", applicant_email AS "applicantEmail",
  institution, activity, status, program, members, location, member_ids AS "memberIds", draft_version AS "draftVersion", revision_note AS "revisionNote",
  student_note AS "studentNote", approval_note AS "approvalNote",
  approved_by AS "approvedBy", approved_at::text AS "approvedAt", created_at::text AS "createdAt"`;

function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, "\\$&");
}

export function neonSubmissionReads(db: NeonDb, isPic: boolean, userId: string) {
  const columns = db.unsafe(submissionColumns);
  const scope = isPic ? db`owner_id IS NOT NULL AND status <> 'draft'` : db`owner_id = ${userId}`;
  const searchFilter = (search: string) => {
    if (!search) return db`TRUE`;
    const pattern = `%${escapeLike(search)}%`;
    return db`(institution ILIKE ${pattern} ESCAPE '\\' OR applicant_name ILIKE ${pattern} ESCAPE '\\' OR COALESCE(location, '') ILIKE ${pattern} ESCAPE '\\')`;
  };
  const stageFilter = (tahap: OperationalStage) => {
    switch (tahap) {
      case "submitted":
        return db`submissions.status = 'submitted'`;
      case "revision_requested":
        return db`submissions.status = 'revision_requested'`;
      case "letter_pending":
        return db`submissions.status = 'approved_pending_google' AND NOT EXISTS (SELECT 1 FROM public.released_letters rl WHERE rl.submission_id = submissions.id AND rl.version = submissions.draft_version)`;
      case "awaiting_reply":
        return db`submissions.status = 'approved_pending_google' AND EXISTS (SELECT 1 FROM public.released_letters rl WHERE rl.submission_id = submissions.id AND rl.version = submissions.draft_version) AND NOT EXISTS (SELECT 1 FROM public.activity_schedules a WHERE a.submission_id = submissions.id AND a.version = submissions.draft_version)`;
      case "reply_received":
        return db`submissions.status = 'approved_pending_google' AND EXISTS (SELECT 1 FROM public.activity_schedules a WHERE a.submission_id = submissions.id AND a.version = submissions.draft_version AND a.start_date IS NULL)`;
      case "schedule_pending":
        return db`submissions.status = 'approved_pending_google' AND EXISTS (SELECT 1 FROM public.activity_schedules a WHERE a.submission_id = submissions.id AND a.version = submissions.draft_version AND a.start_date IS NOT NULL AND a.confirmed_at IS NULL)`;
      case "visit_scheduled":
        return db`submissions.status = 'approved_pending_google' AND COALESCE(submissions.program, 'visit') NOT IN ('mengajar-pertama', 'mengajar-lanjutan') AND EXISTS (SELECT 1 FROM public.activity_schedules a WHERE a.submission_id = submissions.id AND a.version = submissions.draft_version AND a.confirmed_at IS NOT NULL)`;
      case "permit_needed":
        return db`submissions.status = 'approved_pending_google' AND submissions.program IN ('mengajar-pertama', 'mengajar-lanjutan') AND EXISTS (SELECT 1 FROM public.activity_schedules a WHERE a.submission_id = submissions.id AND a.version = submissions.draft_version AND a.confirmed_at IS NOT NULL) AND NOT EXISTS (SELECT 1 FROM public.teaching_permits p WHERE p.submission_id = submissions.id AND p.version = submissions.draft_version AND p.status IN ('submitted', 'approved'))`;
      case "permit_review":
        return db`submissions.status = 'approved_pending_google' AND submissions.program IN ('mengajar-pertama', 'mengajar-lanjutan') AND EXISTS (SELECT 1 FROM public.teaching_permits p WHERE p.submission_id = submissions.id AND p.version = submissions.draft_version AND p.status = 'submitted')`;
      case "permit_approved":
        return db`submissions.status = 'approved_pending_google' AND submissions.program IN ('mengajar-pertama', 'mengajar-lanjutan') AND EXISTS (SELECT 1 FROM public.teaching_permits p WHERE p.submission_id = submissions.id AND p.version = submissions.draft_version AND p.status = 'approved') AND NOT EXISTS (SELECT 1 FROM public.teaching_reports r WHERE r.submission_id = submissions.id AND r.version = submissions.draft_version)`;
      case "reported":
        return db`submissions.status = 'approved_pending_google' AND submissions.program IN ('mengajar-pertama', 'mengajar-lanjutan') AND EXISTS (SELECT 1 FROM public.teaching_reports r WHERE r.submission_id = submissions.id AND r.version = submissions.draft_version)`;
      case "semua":
      default:
        return db`TRUE`;
    }
  };
  return {
    async letter(id: string) {
      const [row] = await db`SELECT v.data, v.version, s.approved_at::text AS "approvedAt",
          s.letter_sequence AS "letterSequence", s.owner_id AS "ownerId", s.approval_note AS "approvalNote"
        FROM public.submissions s JOIN public.submission_versions v ON v.submission_id = s.id AND v.version = s.draft_version
        WHERE s.id = ${id} AND s.status = 'approved_pending_google' AND ${scope}`;
      return row as { data: GroupSnapshot; version: number; approvedAt: string | null; letterSequence: number | null; ownerId: string | null; approvalNote: string | null } | undefined;
    },
    async counts(search = "", tahap: OperationalStage = "semua") {
      const searchCond = searchFilter(search);
      const stageCond = stageFilter(tahap);
      return (await db`SELECT status, count(*)::integer AS total FROM public.submissions
        WHERE ${scope} AND ${searchCond} AND ${stageCond} GROUP BY status`) as {status: Submission["status"]; total: number}[];
    },
    async queue(status: Submission["status"] | null, limit: number, offset: number, search = "", tahap: OperationalStage = "semua") {
      const searchCond = searchFilter(search);
      const stageCond = stageFilter(tahap);
      return await db`SELECT ${columns} FROM public.submissions
        WHERE ${scope} AND (${status}::text IS NULL OR status = ${status})
          AND ${searchCond} AND ${stageCond}
        ORDER BY created_at DESC, id DESC LIMIT ${limit} OFFSET ${offset}` as Submission[];
    },
    async draft(id: string, edit: boolean) {
      const [row] = await db`SELECT ${columns} FROM public.submissions WHERE id = ${id} AND owner_id = ${userId}
        AND (status = 'draft' OR (${edit} AND status = 'revision_requested'))`;
      return row as Submission | undefined;
    },
    async review(id: string) {
      const [row] = await db`SELECT ${columns} FROM public.submissions WHERE id = ${id} AND ${scope}`;
      return row as Submission | undefined;
    },
    async history(id: string) {
      const [versions, decisions] = await Promise.all([
        db`SELECT submission_id AS "submissionId", version, data, sent_at::text AS "sentAt"
          FROM public.submission_versions WHERE submission_id = ${id} ORDER BY version DESC`,
        db`SELECT id::float8 AS id, submission_id AS "submissionId", action, actor_id AS "actorId",
          review_version AS "reviewVersion", note, created_at::text AS "createdAt"
          FROM public.audit_events WHERE submission_id = ${id} AND action <> 'submitted' ORDER BY id DESC`,
      ]);
      return [versions as (typeof submissionVersions.$inferSelect)[], decisions as (typeof auditEvents.$inferSelect)[]] as const;
    },
  };
}


