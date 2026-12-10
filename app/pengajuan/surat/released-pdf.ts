import { inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { neonDb } from "@/db/neon";
import { releasedLetters } from "@/db/schema";

// Callers pass only IDs already scoped to the signed-in PIC or student.
export async function listReleasedVersions(ids: string[]) {
  if (!ids.length) return new Map<string, number>();
  const pg = neonDb();
  const rows = pg ? await pg`
    SELECT submission_id AS "submissionId", version FROM public.released_letters
    WHERE submission_id = ANY(${ids}::text[])
  ` as { submissionId: string; version: number }[]
    : await getDb().select({ submissionId: releasedLetters.submissionId, version: releasedLetters.version })
    .from(releasedLetters).where(inArray(releasedLetters.submissionId, ids));
  return new Map(rows.map((row) => [row.submissionId, row.version]));
}
