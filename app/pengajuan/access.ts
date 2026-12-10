import { and, eq, inArray, isNull } from "drizzle-orm";
import { getDb } from "@/db";
import { neonDb } from "@/db/neon";
import { pilotStudents, submissions } from "@/db/schema";
import { normalizePilotEmail } from "@/lib/pilot";

export async function canSubmit(email: string) {
  const normalized = normalizePilotEmail(email);
  if (!normalized) return false;
  const pg = neonDb();
  if (pg) return (await pg`SELECT 1 FROM public.pilot_students WHERE email = ${normalized} AND revoked_at IS NULL`).length > 0;
  const entry = await getDb().select({ email: pilotStudents.email }).from(pilotStudents)
    .where(and(eq(pilotStudents.email, normalized), isNull(pilotStudents.revokedAt))).limit(1);
  return entry.length > 0;
}

export function draftOwner(id: string, ownerId: string) {
  return and(eq(submissions.id, id), eq(submissions.ownerId, ownerId), eq(submissions.status, "draft"));
}

export function editableOwner(id: string, ownerId: string) {
  return and(eq(submissions.id, id), eq(submissions.ownerId, ownerId),
    inArray(submissions.status, ["draft", "revision_requested"]));
}


