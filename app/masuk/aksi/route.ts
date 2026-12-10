import { and, eq, isNull, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { loginAttempt, neonDb } from "@/db/neon";
import { studentAccounts } from "@/db/schema";
import { accountPath } from "@/lib/account-program";
import { accountRedirect, readAccountForm } from "@/lib/account-request";
import { normalizeUsername, verifyPassword } from "@/lib/student-credentials";
import { newStudentSession } from "@/lib/student-session";

export async function POST(request: Request) {
  const form = await readAccountForm(request);
  if (!form) return new Response(null, { status: 400 });
  const username = normalizeUsername(form.get("username"));
  const password = form.get("password");
  const program = form.get("program");
  const denied = () => accountRedirect(accountPath("/masuk", program, true));
  if (!username || typeof password !== "string" || !password || password.length > 128) return denied();
  const now = Date.now();
  const window = Math.floor(now / 300_000);
  const pg = neonDb();
  const account = pg ? await loginAttempt(pg, username, window) : (await getDb().update(studentAccounts).set({
    attemptWindow: window,
    attempts: sql`CASE WHEN ${studentAccounts.attemptWindow} = ${window} THEN ${studentAccounts.attempts} + 1 ELSE 1 END`,
  }).where(and(
    eq(studentAccounts.username, username), isNull(studentAccounts.disabledAt),
    sql`(${studentAccounts.attemptWindow} <> ${window} OR ${studentAccounts.attempts} < 8)`,
  )).returning({
    id: studentAccounts.id, passwordHash: studentAccounts.passwordHash,
    version: studentAccounts.version, temporaryUntil: studentAccounts.temporaryUntil,
  }))[0];
  if (!account || (account.temporaryUntil !== null && account.temporaryUntil <= now) ||
      !(await verifyPassword(password, account.passwordHash))) return denied();
  const temporary = account.temporaryUntil !== null;
  const expiresAt = account.temporaryUntil === null
    ? now + 12 * 3_600_000
    : Math.min(account.temporaryUntil, now + 900_000);
  const cookie = await newStudentSession(account.id, account.version, expiresAt);
  return accountRedirect(accountPath(temporary ? "/atur-sandi" : "/pengajuan", program), cookie);
}

