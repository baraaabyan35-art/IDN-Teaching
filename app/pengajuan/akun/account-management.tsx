import { env } from "cloudflare:workers";
import { asc, ne } from "drizzle-orm";
import { getDb } from "@/db";
import { neonDb } from "@/db/neon";
import { studentAccounts } from "@/db/schema";
import { AccountTools } from "./account-tools";

async function listManagedAccounts() {
  const pg = neonDb();
  const picId = env.PILOT_PIC_ACCOUNT_ID ?? "";
  const accounts = pg
    ? await pg`SELECT username, name, temporary_until AS "temporaryUntil", disabled_at AS "disabledAt"
        FROM public.student_accounts WHERE id <> ${picId} ORDER BY username` as {
          username: string; name: string;
          temporaryUntil: number | string | null; disabledAt: number | string | null;
        }[]
    : await getDb().select({
      username: studentAccounts.username,
      name: studentAccounts.name,
      temporaryUntil: studentAccounts.temporaryUntil,
      disabledAt: studentAccounts.disabledAt,
    }).from(studentAccounts).where(ne(studentAccounts.id, picId)).orderBy(asc(studentAccounts.username));
  const now = Date.now();

  return accounts.map((account) => ({
    username: account.username,
    name: account.name,
    status: account.disabledAt !== null ? "Nonaktif" : account.temporaryUntil === null ? "Aktif"
      : Number(account.temporaryUntil) <= now ? "Sandi kedaluwarsa" : "Menunggu aktivasi",
  }));
}

export default async function AccountManagement({ result }: { result?: string }) {
  const accounts = await listManagedAccounts();
  return <AccountTools result={result} accounts={accounts} />;
}
