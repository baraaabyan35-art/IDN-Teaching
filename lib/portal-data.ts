import { asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { neonDb } from "@/db/neon";
import { studentDirectory } from "@/db/schema";
import { demoStudentId } from "./demo-student";

export type StudentRow = typeof studentDirectory.$inferSelect;

export async function listStudents() {
  const pg = neonDb();
  return pg ? await pg`SELECT id, name, class_name AS "className", nis, nisn,
    account_id AS "accountId", status FROM public.student_directory ORDER BY name, id` as StudentRow[]
    : await getDb().select().from(studentDirectory).orderBy(asc(studentDirectory.name), asc(studentDirectory.id));
}

export async function getPickerRoster(userId: string) {
  const status = userId === demoStudentId ? "demo" : "active";
  const pg = neonDb();
  const rows = pg ? await pg`SELECT id, name, class_name AS "className", status FROM public.student_directory
    WHERE status = ${status} ORDER BY name, id` as Pick<StudentRow, "id" | "name" | "className" | "status">[]
    : await getDb().select({ id: studentDirectory.id, name: studentDirectory.name,
      className: studentDirectory.className, status: studentDirectory.status }).from(studentDirectory)
      .where(eq(studentDirectory.status, status)).orderBy(asc(studentDirectory.name), asc(studentDirectory.id));
  return rows;
}
