import { env } from "cloudflare:workers";
import { and, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { picUser } from "@/app/workspace-auth";
import { getDb } from "@/db";
import { createNeonAccounts, neonDb } from "@/db/neon";
import { studentAccounts } from "@/db/schema";
import { accountRedirect, readAccountForm } from "@/lib/account-request";
import { accountProgram } from "@/lib/account-program";
import { minPasswordLength } from "@/lib/password-policy";
import { digest, hashPassword, normalizeUsername, parseRoster, rosterRow, secretToken, temporaryPassword } from "@/lib/student-credentials";

const expiresIn = 7 * 24 * 3_600_000;
const accountResult = (result: string) => accountRedirect(`/pengajuan?akun=${result}#akses`);

function csvDownload(rows: { username: string; password: string }[]) {
  return new Response("username,sandi_sementara\r\n" +
    rows.map(({ username, password }) => `${username},${password}\r\n`).join(""), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="akun-santri-sementara.csv"',
      "Cache-Control": "private, no-store",
    },
  });
}

export async function POST(request: Request) {
  const pic = await picUser();
  if (!pic) return new Response(null, { status: 403 });
  const form = await readAccountForm(request, 66_000);
  if (!form) return new Response(null, { status: 400 });
  const privateChat = form.get("delivery") === "private-chat";
  const program = accountProgram(form.get("program"));
  const deliver = (accounts: { username: string; password: string; activationToken: string | null }[]) => {
    if (!privateChat) return csvDownload(accounts);
    return Response.json({ accounts: accounts.map(({ username, password, activationToken }) => {
      const url = new URL("/masuk?aktivasi=1", request.url);
      if (program) url.searchParams.set("program", program);
      url.hash = activationToken ?? "";
      return { username, password, activationUrl: url.href };
    }) }, { headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
  };
  const pg = neonDb();
  const action = form.get("action");
  const now = Date.now();
  if (action === "create" || action === "import") {
    const file = form.get("roster");
    const row = rosterRow(form.get("username"), form.get("name"));
    const accounts = action === "create" ? row && [row]
      : file instanceof File && file.size <= 64_000 ? parseRoster(await file.text()) : null;
    if (!accounts) return accountResult("invalid");
    const credentials = accounts.map((account) => ({ ...account, ...temporaryPassword(), activationToken: privateChat ? secretToken() : null }));
    const rows = credentials.map(({ username, name, hash, activationToken }) => ({
      id: crypto.randomUUID(), username, name, passwordHash: hash,
      temporaryUntil: now + expiresIn, changedBy: pic.userId,
      activationHash: activationToken ? digest(activationToken) : null,
    }));
    if (pg) return await createNeonAccounts(pg, rows) ? deliver(credentials) : accountResult("duplicate");
    const db = getDb();
    const usernames = accounts.map(({ username }) => username);
    const duplicates = () => db.select({ username: studentAccounts.username }).from(studentAccounts)
      .where(inArray(studentAccounts.username, usernames)).limit(1);
    if ((await duplicates()).length) return accountResult("duplicate");
    const inserts = rows.map((row) => db.insert(studentAccounts).values(row));
    try {
      await db.batch([inserts[0], ...inserts.slice(1)]);
    } catch (error) {
      if ((await duplicates()).length) return accountResult("duplicate");
      throw error;
    }
    return deliver(credentials);
  }
  const username = normalizeUsername(form.get("username"));
  if (!username) return accountResult("invalid");
  const picAccountId = env.PILOT_PIC_ACCOUNT_ID ?? "";
  const target = and(eq(studentAccounts.username, username), ne(studentAccounts.id, picAccountId));
  const change = { version: sql`${studentAccounts.version} + 1`, changedBy: pic.userId, attempts: 0 };
  if (action === "reset") {
    const requested = form.get("password");
    if (requested !== null && (!privateChat || typeof requested !== "string" || requested.length > 128 ||
        (requested !== "" && (!requested.trim() || requested.length < minPasswordLength || /[\r\n]/.test(requested))))) {
      return accountResult("invalid");
    }
    const { password, hash } = typeof requested === "string" && requested
      ? { password: requested, hash: await hashPassword(requested) } : temporaryPassword();
    const activationToken = privateChat ? secretToken() : null;
    const activationHash = activationToken ? digest(activationToken) : null;
    const changed = pg ? (await pg`UPDATE public.student_accounts SET password_hash = ${hash}, activation_hash = ${activationHash},
      temporary_until = ${now + expiresIn}, disabled_at = NULL, version = version + 1,
      changed_by = ${pic.userId}, attempts = 0 WHERE username = ${username} AND id <> ${picAccountId} RETURNING id`).length
    : (await getDb().update(studentAccounts).set({
      ...change, passwordHash: hash, activationHash, temporaryUntil: now + expiresIn, disabledAt: null,
    }).where(target)).meta.changes;
    return changed ? deliver([{ username, password, activationToken }]) : accountResult("missing");
  }
  if (action === "disable") {
    const changed = pg ? (await pg`UPDATE public.student_accounts SET disabled_at = ${now}, activation_hash = NULL,
      version = version + 1, changed_by = ${pic.userId}, attempts = 0
      WHERE username = ${username} AND id <> ${picAccountId} AND disabled_at IS NULL RETURNING id`).length
    : (await getDb().update(studentAccounts)
      .set({ ...change, disabledAt: now, activationHash: null }).where(and(target, isNull(studentAccounts.disabledAt)))).meta.changes;
    return accountResult(changed ? "disabled" : "missing");
  }
  return accountResult("invalid");
}


