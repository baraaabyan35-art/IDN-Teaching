import { env } from "cloudflare:workers";
import { and, eq, gt, isNull, ne, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { neonDb } from "@/db/neon";
import { studentAccounts } from "@/db/schema";
import { accountPath } from "@/lib/account-program";
import { readAccountForm } from "@/lib/account-request";
import { minPasswordLength } from "@/lib/password-policy";
import { digest, hashPassword, normalizeUsername, verifyPassword } from "@/lib/student-credentials";
import { newStudentSession } from "@/lib/student-session";

const headers = { "Cache-Control": "private, no-store" };
const denied = () => new Response(null, { status: 400, headers });

export async function POST(request: Request) {
  const form = await readAccountForm(request);
  const username = normalizeUsername(form?.get("username"));
  const token = form?.get("activationToken");
  const password = form?.get("password");
  if (!username || typeof token !== "string" || !/^[a-f0-9]{48}$/.test(token) ||
      typeof password !== "string" || password.length < minPasswordLength || password.length > 128 ||
      !password.trim() || password !== form?.get("confirmation")) return denied();

  const tokenHash = digest(token);
  const now = Date.now();
  const picId = env.PILOT_PIC_ACCOUNT_ID ?? "";
  const pg = neonDb();
  const db = pg ? null : getDb();
  const eligible = and(eq(studentAccounts.username, username), eq(studentAccounts.activationHash, tokenHash),
    ne(studentAccounts.id, picId), isNull(studentAccounts.disabledAt), gt(studentAccounts.temporaryUntil, now));
  const [account] = pg ? await pg`SELECT id, version, password_hash AS "passwordHash"
    FROM public.student_accounts WHERE username = ${username} AND activation_hash = ${tokenHash}
      AND id <> ${picId} AND disabled_at IS NULL AND temporary_until > ${now}`
    : await db!.select({ id: studentAccounts.id, version: studentAccounts.version, passwordHash: studentAccounts.passwordHash })
      .from(studentAccounts).where(eligible).limit(1);
  if (!account || await verifyPassword(password, account.passwordHash)) return denied();

  const hash = await hashPassword(password);
  const changedAt = Date.now();
  const changed = pg ? (await pg`UPDATE public.student_accounts
    SET password_hash = ${hash}, temporary_until = NULL, activation_hash = NULL, version = version + 1, attempts = 0
    WHERE id = ${account.id} AND version = ${account.version} AND activation_hash = ${tokenHash}
      AND disabled_at IS NULL AND temporary_until > ${changedAt} RETURNING id`).length
    : (await db!.update(studentAccounts).set({
      passwordHash: hash, temporaryUntil: null, activationHash: null,
      version: sql`${studentAccounts.version} + 1`, attempts: 0,
    }).where(and(eligible, eq(studentAccounts.id, account.id), eq(studentAccounts.version, account.version),
      gt(studentAccounts.temporaryUntil, changedAt)))).meta.changes;
  if (!changed) return denied();
  const cookie = await newStudentSession(account.id, account.version + 1, Date.now() + 12 * 3_600_000);
  return Response.json({ destination: accountPath("/pengajuan", form?.get("program")) },
    { headers: { ...headers, "Set-Cookie": cookie } });
}
