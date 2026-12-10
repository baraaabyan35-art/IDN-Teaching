import { and, eq, isNotNull } from "drizzle-orm";
import { getDb } from "@/db";
import { neonDb, neonSubmissionReads } from "@/db/neon";
import { submissions, submissionVersions } from "@/db/schema";
import type { requireWorkspaceUser } from "@/app/workspace-auth";

export async function readApprovedLetter(id: string, user: Awaited<ReturnType<typeof requireWorkspaceUser>>) {
  if (user.role === "inactive" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) return;
  const isPic = user.role === "pic";
  const pg = neonDb();
  if (pg) return neonSubmissionReads(pg, isPic, user.userId).letter(id);

  const [letter] = await getDb().select({
    data: submissionVersions.data, version: submissionVersions.version,
    approvedAt: submissions.approvedAt, letterSequence: submissions.letterSequence, ownerId: submissions.ownerId,
    approvalNote: submissions.approvalNote,
  })
    .from(submissions)
    .innerJoin(submissionVersions, and(
      eq(submissionVersions.submissionId, submissions.id),
      eq(submissionVersions.version, submissions.draftVersion),
    ))
    .where(and(
      eq(submissions.id, id),
      eq(submissions.status, "approved_pending_google"),
      isPic ? isNotNull(submissions.ownerId) : eq(submissions.ownerId, user.userId),
    )).limit(1);
  return letter;
}
