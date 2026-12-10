import { and, eq, gt, isNull, lte } from "drizzle-orm";
import { cookies } from "next/headers";
import { getDb } from "@/db";
import { currentNeonStudent, neonDb } from "@/db/neon";
import { studentAccounts, studentSessions } from "@/db/schema";
import { digest, secretToken } from "./student-credentials";

const cookieName = "__Host-idn_student";

export async function studentToken() {
  return (await cookies()).get(cookieName)?.value ?? "";
}

export async function currentStudent() {
  const token = await studentToken();
  if (!/^[a-f0-9]{48}$/.test(token)) return null;
  const pg = neonDb();
  if (pg) return currentNeonStudent(pg, digest(token), Date.now());
  const [account] = await getDb().select({
    id: studentAccounts.id,
    username: studentAccounts.username,
    name: studentAccounts.name,
    version: studentAccounts.version,
    passwordHash: studentAccounts.passwordHash,
    temporaryUntil: studentAccounts.temporaryUntil,
  }).from(studentSessions).innerJoin(studentAccounts, and(
    eq(studentSessions.accountId, studentAccounts.id), eq(studentSessions.version, studentAccounts.version),
  )).where(and(
    eq(studentSessions.tokenHash, digest(token)), gt(studentSessions.expiresAt, Date.now()),
    isNull(studentAccounts.disabledAt),
  )).limit(1);
  return account ?? null;
}

export async function newStudentSession(accountId: string, version: number, expiresAt: number) {
  const token = secretToken();
  const pg = neonDb();
  if (pg) {
    await pg.transaction([
      pg`DELETE FROM public.student_sessions WHERE account_id = ${accountId} AND expires_at <= ${Date.now()}`,
      pg`INSERT INTO public.student_sessions (token_hash, account_id, version, expires_at)
        VALUES (${digest(token)}, ${accountId}, ${version}, ${expiresAt})`,
    ]);
  } else {
    const db = getDb();
    await db.batch([
      db.delete(studentSessions).where(and(eq(studentSessions.accountId, accountId), lte(studentSessions.expiresAt, Date.now()))),
      db.insert(studentSessions).values({ tokenHash: digest(token), accountId, version, expiresAt }),
    ]);
  }
  return sessionCookie(token, Math.max(0, Math.floor((expiresAt - Date.now()) / 1000)));
}

export function sessionCookie(token = "", maxAge = 0) {
  return `${cookieName}=${token}; Max-Age=${maxAge}; Path=/; HttpOnly; Secure; SameSite=Lax`;
}
