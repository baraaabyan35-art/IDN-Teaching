import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { neonDb } from "@/db/neon";
import { studentSessions } from "@/db/schema";
import { accountRedirect, readAccountForm } from "@/lib/account-request";
import { digest } from "@/lib/student-credentials";
import { sessionCookie, studentToken } from "@/lib/student-session";

export async function POST(request: Request) {
  if (!await readAccountForm(request)) return new Response(null, { status: 400 });
  const token = await studentToken();
  if (/^[a-f0-9]{48}$/.test(token)) {
    const pg = neonDb();
    if (pg) await pg`DELETE FROM public.student_sessions WHERE token_hash = ${digest(token)}`;
    else await getDb().delete(studentSessions).where(eq(studentSessions.tokenHash, digest(token)));
  }
  return accountRedirect("/masuk", sessionCookie());
}
