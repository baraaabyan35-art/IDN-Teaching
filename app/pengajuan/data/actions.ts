"use server";

import { asc } from "drizzle-orm";
import { parse } from "csv-parse/sync";
import { readSheet } from "read-excel-file/universal";
import { getDb } from "@/db";
import { neonDb } from "@/db/neon";
import { studentAccounts, studentDirectory } from "@/db/schema";
import { listStudents } from "@/lib/portal-data";
import { picUser } from "../../workspace-auth";

export type ImportRow = { name: string; className: string; nis: string; nisn: string; username?: string };

const rowLimit = 250;
const maxBytes = 512 * 1024;

async function validate(input: unknown) {
  const rows: ImportRow[] = [];
  const errors: string[] = [];
  const entries: (ImportRow & { id: string; accountId: string | null })[] = [];
  if (!Array.isArray(input) || !input.length || input.length > rowLimit) {
    return { rows, errors: [`Impor harus memuat 1–${rowLimit} siswa.`], entries };
  }
  const pg = neonDb();
  const [current, accounts] = await Promise.all([
    listStudents(),
    pg ? pg`SELECT id, username FROM public.student_accounts ORDER BY username`.then((rows) => rows as { id: string; username: string }[])
      : getDb().select({ id: studentAccounts.id, username: studentAccounts.username })
        .from(studentAccounts).orderBy(asc(studentAccounts.username)),
  ]);
  const nisUsed = new Set(current.map((row) => row.nis));
  const nisnUsed = new Set(current.map((row) => row.nisn));
  const accountUsed = new Set(current.map((row) => row.accountId));
  const accountIds = new Map(accounts.map((row) => [row.username, row.id]));
  input.forEach((source, index) => {
    const label = `Baris ${index + 2}`;
    const field = (key: keyof ImportRow) => typeof source?.[key] === "string" ? source[key].trim() as string : "";
    const row = { name: field("name"), className: field("className"),
      nis: field("nis"), nisn: field("nisn"), username: field("username").toLowerCase() };
    rows.push(row);
    if (!row.name || row.name.length > 100 || !row.className || row.className.length > 80 ||
        !/^\d{1,30}$/.test(row.nis) || !/^\d{10}$/.test(row.nisn)) {
      errors.push(`${label}: isi nama, kelas, NIS, dan NISN 10 digit. Format sel NIS dan NISN pada Excel sebagai Teks.`);
      return;
    }
    const accountId = row.username ? accountIds.get(row.username) : null;
    if ((row.username && !accountId) || (accountId && accountUsed.has(accountId))) {
      errors.push(`${label}: akun siswa belum tersedia atau sudah tertaut.`);
    }
    if (nisUsed.has(row.nis) || nisnUsed.has(row.nisn)) errors.push(`${label}: NIS atau NISN sudah tercatat.`);
    nisUsed.add(row.nis);
    nisnUsed.add(row.nisn);
    if (accountId) accountUsed.add(accountId);
    entries.push({ ...row, id: crypto.randomUUID(), accountId: accountId ?? null });
  });
  return { rows, errors, entries };
}

export async function previewStudents(form: FormData) {
  if (!await picUser()) return { rows: [], errors: ["Akses PIC diperlukan."] };
  const file = form.get("file");
  if (!(file instanceof File) || !file.size || file.size > maxBytes) {
    return { rows: [], errors: ["Pilih berkas CSV atau XLSX hingga 512 KB."] };
  }
  let cells: unknown[][];
  try {
    const name = file.name.toLowerCase();
    if (name.endsWith(".xlsx")) cells = await readSheet(await file.arrayBuffer(), 1);
    else if (name.endsWith(".csv")) cells = parse(await file.text(), { bom: true, skip_empty_lines: true }) as string[][];
    else return { rows: [], errors: ["Gunakan berkas CSV atau XLSX."] };
  } catch {
    return { rows: [], errors: ["Berkas tidak dapat dibaca. Periksa formatnya."] };
  }
  const [header = [], ...data] = cells;
  const headers = header.map((cell) => String(cell ?? "").trim().toLowerCase());
  const required = ["nama", "kelas", "nis", "nisn"];
  if (required.some((key) => headers.indexOf(key) < 0 || headers.indexOf(key) !== headers.lastIndexOf(key))) {
    return { rows: [], errors: ["Kolom wajib adalah Nama, Kelas, NIS, dan NISN."] };
  }
  const { rows, errors } = await validate(data.filter((row) => row.some((cell) => cell !== null && cell !== ""))
    .map((row) => ({ name: row[headers.indexOf("nama")], className: row[headers.indexOf("kelas")],
      nis: row[headers.indexOf("nis")], nisn: row[headers.indexOf("nisn")], username: row[headers.indexOf("username")] })));
  return { rows, errors };
}

export async function importStudents(input: ImportRow[]) {
  if (!await picUser()) return { errors: ["Akses PIC diperlukan."] };
  const { entries, errors } = await validate(input);
  if (errors.length) return { errors };
  const pg = neonDb();
  try {
    if (pg) await pg.transaction(entries.map((row) => pg`
      INSERT INTO public.student_directory (id, name, class_name, nis, nisn, account_id)
      VALUES (${row.id}, ${row.name}, ${row.className}, ${row.nis}, ${row.nisn}, ${row.accountId})
    `));
    else {
      const db = getDb();
      const [first, ...rest] = entries;
      await db.batch([db.insert(studentDirectory).values(first),
        ...rest.map((row) => db.insert(studentDirectory).values(row))]);
    }
  } catch (error) {
    if (error && typeof error === "object" && ("code" in error && error.code === "23505" ||
        String(error).includes("UNIQUE constraint failed") ||
        ("cause" in error && String(error.cause).includes("UNIQUE constraint failed")))) {
      return { errors: ["Data siswa berubah. Periksa kembali NIS, NISN, dan tautan akun."] };
    }
    throw error;
  }
  return { errors: [] };
}


