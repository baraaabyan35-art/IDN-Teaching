import { sql } from "drizzle-orm";
import { check, foreignKey, index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const submissions = sqliteTable("submissions", {
  id: text("id").primaryKey(),
  ownerId: text("owner_id"),
  applicantName: text("applicant_name").notNull(),
  applicantEmail: text("applicant_email").notNull(),
  institution: text("institution").notNull(),
  activity: text("activity").notNull(),
  status: text("status", { enum: ["draft", "submitted", "revision_requested", "approved_pending_google"] }).notNull(),
  program: text("program"),
  members: text("members", { mode: "json" }).$type<string[]>().notNull().default(sql`'[]'`),
  location: text("location"),
  memberIds: text("member_ids", { mode: "json" }).$type<string[]>().notNull().default(sql`'[]'`),
  draftVersion: integer("draft_version").notNull().default(1),
  revisionNote: text("revision_note"),
  studentNote: text("student_note"),
  approvalNote: text("approval_note"),
  approvedBy: text("approved_by"),
  approvedAt: text("approved_at"),
  letterSequence: integer("letter_sequence").unique(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const letterCounter = sqliteTable("letter_counter", {
  id: integer("id").primaryKey(),
  lastNumber: integer("last_number").notNull(),
}, (table) => [check("letter_counter_singleton", sql`${table.id} = 1 AND ${table.lastNumber} >= 0`)]);

export const auditEvents = sqliteTable("audit_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  submissionId: text("submission_id").notNull().references(() => submissions.id),
  action: text("action").notNull(),
  actorId: text("actor_id").notNull(),
  reviewVersion: integer("review_version"),
  note: text("note"),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export type GroupSnapshot = Pick<typeof submissions.$inferSelect,
  "applicantName" | "program" | "members" | "institution" | "activity"> & {
  location?: string | null;
  memberIds?: string[];
  memberDetails?: PortalMember[];
  studentNote?: string | null;
};

export const submissionVersions = sqliteTable("submission_versions", {
  submissionId: text("submission_id").notNull().references(() => submissions.id),
  version: integer("version").notNull(),
  data: text("data", { mode: "json" }).$type<GroupSnapshot>().notNull(),
  sentAt: text("sent_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [primaryKey({ columns: [table.submissionId, table.version] })]);

export const releasedLetters = sqliteTable("released_letters", {
  submissionId: text("submission_id").notNull(),
  version: integer("version").notNull(),
  pdfBase64: text("pdf_base64").notNull(),
  releasedBy: text("released_by").notNull(),
  releasedAt: text("released_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  primaryKey({ columns: [table.submissionId, table.version] }),
  foreignKey({ columns: [table.submissionId, table.version], foreignColumns: [submissionVersions.submissionId, submissionVersions.version] }),
  check("released_letters_pdf_size", sql`length(${table.pdfBase64}) BETWEEN 12 AND 1398104`),
]);

export const pilotStudents = sqliteTable("pilot_students", {
  email: text("email").primaryKey(),
  addedBy: text("added_by").notNull(),
  revokedAt: text("revoked_at"),
  revokedBy: text("revoked_by"),
  addedAt: text("added_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const studentAccounts = sqliteTable("student_accounts", {
  id: text("id").primaryKey(),
  username: text("username").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  activationHash: text("activation_hash"),
  temporaryUntil: integer("temporary_until"),
  version: integer("version").notNull().default(1),
  disabledAt: integer("disabled_at"),
  attemptWindow: integer("attempt_window").notNull().default(0),
  attempts: integer("attempts").notNull().default(0),
  changedBy: text("changed_by").notNull(),
});

export const studentSessions = sqliteTable("student_sessions", {
  tokenHash: text("token_hash").primaryKey(),
  accountId: text("account_id").notNull().references(() => studentAccounts.id),
  version: integer("version").notNull(),
  expiresAt: integer("expires_at").notNull(),
}, (table) => [index("student_sessions_account_idx").on(table.accountId)]);



export const studentDirectory = sqliteTable("student_directory", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  className: text("class_name").notNull(),
  nis: text("nis").notNull().unique(),
  nisn: text("nisn").notNull().unique(),
  accountId: text("account_id").unique().references(() => studentAccounts.id),
  status: text("status", { enum: ["active", "demo"] }).notNull().default("active"),
});

export type PortalMember = Pick<typeof studentDirectory.$inferSelect,
  "id" | "name" | "className" | "nis" | "nisn"> & { status?: string };
