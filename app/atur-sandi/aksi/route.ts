import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { neonDb } from "@/db/neon";
import { studentAccounts } from "@/db/schema";
import { accountPath } from "@/lib/account-program";
import { accountRedirect, readAccountForm } from "@/lib/account-request";
import { hashPassword, verifyPassword } from "@/lib/student-credentials";
import { minPasswordLength } from "@/lib/password-policy";
import { currentStudent, newStudentSession, sessionCookie } from "@/lib/student-session";

export async function POST(request: Request) {
  const form = await readAccountForm(request);
  if (!form) return new Response(null, { status: 400 });
  const program = form.get("program");
  const account = await currentStudent();
  if (!account || account.temporaryUntil === null || account.temporaryUntil <= Date.now()) {
    return accountRedirect(accountPath("/masuk", program), sessionCookie());
  }
  const password = form.get("password");
  if (typeof password !== "string" || password.length < minPasswordLength || password.length > 128 ||
      !password.trim() || password !== form.get("confirmation") || await verifyPassword(password, account.passwordHash)) {
    return accountRedirect(accountPath("/atur-sandi", program, true));
  }
  const passwordHash = await hashPassword(password);
  const now = Date.now();
  const pg = neonDb();
  const changed = pg ? (await pg`
    UPDATE public.student_accounts SET password_hash = ${passwordHash}, temporary_until = NULL, activation_hash = NULL,
      version = version + 1, attempts = 0
    WHERE id = ${account.id} AND version = ${account.version} AND disabled_at IS NULL AND temporary_until > ${now}
    RETURNING id
  `).length : (await getDb().update(studentAccounts).set({
    passwordHash, temporaryUntil: null, activationHash: null, version: sql`${studentAccounts.version} + 1`, attempts: 0,
  }).where(and(eq(studentAccounts.id, account.id), eq(studentAccounts.version, account.version),
    isNull(studentAccounts.disabledAt), gt(studentAccounts.temporaryUntil, now)))).meta.changes;
  if (!changed) return accountRedirect(accountPath("/masuk", program), sessionCookie());
  const cookie = await newStudentSession(account.id, account.version + 1, Date.now() + 12 * 3_600_000);
  return accountRedirect(accountPath("/pengajuan", program), cookie);
}

