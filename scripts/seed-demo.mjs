import { randomBytes, scryptSync } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Miniflare } from "miniflare";
import { PDFDocument, StandardFonts } from "pdf-lib";

const defaultRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const DEMO_PIC_ACCOUNT = {
  id: "preview-pic-v12",
  username: "pic.preview",
  name: "PIC Pratinjau",
};

export const DEMO_STUDENT_ACCOUNT = {
  id: "dd6f4590-ba74-4aa9-b6c6-5ec1f4b666e1",
  username: "demo.siswa",
  name: "Santri Demo",
};

export const DEMO_SUBMISSION_IDS = [
  "00000000-0000-4000-8000-000000000101",
  "00000000-0000-4000-8000-000000000102",
  "00000000-0000-4000-8000-000000000103",
  "00000000-0000-4000-8000-000000000104",
  "00000000-0000-4000-8000-000000000105",
  "00000000-0000-4000-8000-000000000106",
  "00000000-0000-4000-8000-000000000107",
];

const demoClasses = [
  ["rpl-a", "10 RPL A", ["Raka Demo", "Naila Demo", "Bima Demo"]],
  ["rpl-b", "10 RPL B", ["Rizka Demo", "Bagas Demo", "Aini Demo"]],
  ["rpl-c", "10 RPL C", ["Fahri Demo", "Nabila Demo", "Reno Demo"]],
  ["tkj-a", "10 TKJ A", ["Daffa Demo", "Aqila Demo", "Rian Demo"]],
  ["tkj-b", "10 TKJ B", ["Akbar Demo", "Nadira Demo", "Fauzan Demo"]],
  ["dkv-a", "10 DKV A", ["Alma Demo", "Hafiz Demo", "Laras Demo"]],
  ["dkv-b", "10 DKV B", ["Raisa Demo", "Yusuf Demo", "Anisa Demo"]],
];

const jakartaDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Jakarta",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function jakartaToday() {
  return jakartaDateFormatter.format(new Date());
}

function addDays(ymd, days) {
  const date = new Date(`${ymd}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function isoAtOffsetDays(days, hour = 2) {
  const base = new Date(`${jakartaToday()}T${String(hour).padStart(2, "0")}:00:00.000Z`);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString();
}

function passwordHash(password) {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 32, {
    N: 32768,
    r: 8,
    p: 3,
    maxmem: 48 * 1024 * 1024,
  }).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

async function createDemoPdfBase64() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([420, 220]);
  page.drawText("Dokumen Contoh Pratinjau IDN Teaching", { x: 28, y: 150, size: 13, font });
  page.drawText("File PDF fiktif untuk demonstrasi alur lokal.", { x: 28, y: 124, size: 10, font });
  return Buffer.from(await doc.save()).toString("base64");
}

async function hasTable(db, table) {
  return Boolean(
    await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").bind(table).first(),
  );
}

async function hasColumn(db, table, column) {
  if (!(await hasTable(db, table))) return false;
  const info = await db.prepare(`PRAGMA table_info(${table})`).all();
  return info.results.some((row) => row.name === column);
}

async function isMigrationAlreadyApplied(db, name) {
  if (await hasTable(db, "d1_migrations")) {
    const row = await db.prepare("SELECT name FROM d1_migrations WHERE name = ?").bind(name).first();
    if (row) return true;
  }
  switch (name) {
    case "0000_nebulous_war_machine.sql":
      return hasTable(db, "submissions");
    case "0001_narrow_enchantress.sql":
      return hasColumn(db, "submissions", "owner_id");
    case "0002_salty_la_nuit.sql":
      return hasTable(db, "pilot_students");
    case "0003_minor_blindfold.sql":
      return hasColumn(db, "pilot_students", "revoked_at");
    case "0004_left_zaran.sql":
      return hasColumn(db, "submissions", "program");
    case "0005_amusing_boom_boom.sql":
      return hasTable(db, "submission_versions");
    case "0006_tan_darkstar.sql":
      return hasTable(db, "student_accounts");
    case "0007_letter_number.sql":
      return hasTable(db, "letter_counter");
    case "0008_released_letters.sql":
      return hasTable(db, "released_letters");
    case "0009_demo_letter_number.sql": {
      const trigger = await db
        .prepare("SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = 'assign_letter_sequence'")
        .first();
      return Boolean(trigger?.sql?.includes(DEMO_STUDENT_ACCOUNT.id));
    }
    case "0010_letters_v2.sql":
      return hasTable(db, "letter_issuances");
    case "0011_portal_data.sql":
      return hasTable(db, "student_directory");
    case "0012_account_activation.sql":
      return hasColumn(db, "student_accounts", "activation_hash");
    case "0013_activity_schedule.sql":
      return hasTable(db, "activity_schedules");
    case "0014_teaching_permits.sql":
      return hasTable(db, "teaching_permits");
    case "0015_permit_evidence.sql":
      return hasColumn(db, "teaching_permits", "reply_photo_base64");
    case "0016_workflow_notes.sql":
      return hasColumn(db, "submissions", "student_note");
    case "0017_teaching_reports.sql":
      return hasTable(db, "teaching_reports");
    default:
      return false;
  }
}

async function applyMigrations(db, rootDir) {
  await db.prepare("CREATE TABLE IF NOT EXISTS local_preview_migrations (name TEXT PRIMARY KEY)").run();
  const drizzleDir = path.join(rootDir, "drizzle");
  const files = (await readdir(drizzleDir)).filter((name) => name.endsWith(".sql")).sort();
  for (const name of files) {
    if (await db.prepare("SELECT name FROM local_preview_migrations WHERE name = ?").bind(name).first()) continue;
    if (await isMigrationAlreadyApplied(db, name)) {
      await db.prepare("INSERT OR IGNORE INTO local_preview_migrations VALUES (?)").bind(name).run();
      continue;
    }
    const sql = await readFile(path.join(drizzleDir, name), "utf8");
    const parts = sql
      .split("--> statement-breakpoint")
      .map((part) => part.trim())
      .filter(Boolean);
    await db.batch([
      ...parts.map((part) => db.prepare(part)),
      db.prepare("INSERT INTO local_preview_migrations VALUES (?)").bind(name),
    ]);
  }
}

async function ensureAccounts(db, { credentialPath, port }) {
  const existing = await db
    .prepare("SELECT id FROM student_accounts WHERE id IN (?, ?)")
    .bind(DEMO_PIC_ACCOUNT.id, DEMO_STUDENT_ACCOUNT.id)
    .all();
  const existingIds = new Set(existing.results.map((row) => row.id));
  const created = [];

  for (const account of [DEMO_PIC_ACCOUNT, DEMO_STUDENT_ACCOUNT]) {
    if (existingIds.has(account.id)) continue;
    const password = randomBytes(16).toString("hex");
    await db
      .prepare("INSERT INTO student_accounts (id, username, name, password_hash, changed_by) VALUES (?, ?, ?, ?, ?)")
      .bind(account.id, account.username, account.name, passwordHash(password), DEMO_PIC_ACCOUNT.id)
      .run();
    created.push({ ...account, password });
  }

  // Never overwrite an existing credential file or existing account passwords.
  if (credentialPath && created.length === 2) {
    const startUrl = `http://localhost:${port}`;
    const [picCreated, demoCreated] = created;
    await mkdir(path.dirname(credentialPath), { recursive: true });
    await writeFile(
      credentialPath,
      [
        "Pratinjau lokal IDN Teaching",
        `${startUrl}/masuk`,
        "",
        "Akun PIC",
        `Username: ${picCreated.username}`,
        `Sandi: ${picCreated.password}`,
        "",
        "Akun Santri Demo",
        `Username: ${demoCreated.username}`,
        `Sandi: ${demoCreated.password}`,
        "",
        "Gunakan dua profil browser atau satu jendela privat untuk melihat kedua peran bersamaan.",
      ].join("\r\n"),
      { encoding: "utf8", mode: 0o600 },
    );
  }

  return {
    created,
    preserved: [DEMO_PIC_ACCOUNT, DEMO_STUDENT_ACCOUNT]
      .filter((account) => existingIds.has(account.id))
      .map((account) => account.username),
  };
}

async function seedDemoRoster(db, rootDir) {
  const rosterPath = path.join(rootDir, "outputs", "demo-teachers.local.json");
  const demoTeachers = existsSync(rosterPath) ? JSON.parse(await readFile(rosterPath, "utf8")) : [];
  const statements = [];
  if (demoTeachers.length) {
    const classNames = demoClasses.map(([, className]) => className);
    const placeholders = classNames.map(() => "?").join(", ");
    statements.push(db.prepare(`
    DELETE FROM teaching_class_teachers
    WHERE class_name IN (${placeholders}) AND teacher_id IN (
      'demo-teacher-a', 'demo-teacher-b', 'demo-teacher-c', 'demo-teacher-d', 'demo-teacher-k',
      'demo-teacher-l', 'demo-teacher-m', 'demo-teacher-n', 'demo-teacher-p'
    )
    `).bind(...classNames));
  }

  for (const [key, name, position, classes] of demoTeachers) {
    const id = `demo-roster-${key}`;
    statements.push(db.prepare(`
      INSERT INTO teaching_teachers (id, name, position, is_demo) VALUES (?, ?, ?, 1)
      ON CONFLICT (id) DO UPDATE SET name = excluded.name, position = excluded.position
      WHERE teaching_teachers.is_demo = 1
    `).bind(id, name, position));
    for (const className of classes) {
      statements.push(db.prepare(`
        INSERT OR IGNORE INTO teaching_class_teachers (class_name, teacher_id) VALUES (?, ?)
      `).bind(className, id));
    }
  }

  for (const [classIndex, [key, className, names]] of demoClasses.entries()) {
    for (const [studentIndex, name] of names.entries()) {
      const number = studentIndex + 3;
      const nisSuffix = `${classIndex + 1}${number}`;
      statements.push(db.prepare(`
        INSERT INTO student_directory (id, name, class_name, nis, nisn, status) VALUES (?, ?, ?, ?, ?, 'demo')
        ON CONFLICT (id) DO UPDATE SET name = excluded.name, class_name = excluded.class_name,
          nis = excluded.nis, nisn = excluded.nisn
        WHERE student_directory.status = 'demo'
      `).bind(`demo-${key}-${number}`, name, className, `UJI0${nisSuffix}`, `UJI00000${nisSuffix}`));
    }
  }

  await db.batch(statements);
}

async function buildTeacherPlan(db, classes) {
  const available = [...new Set(classes)].filter(Boolean).sort();
  const placeholders = available.map(() => "?").join(", ");
  const rows = (
    await db
      .prepare(
        `SELECT t.id, t.name, t.position, c.class_name AS className
         FROM teaching_class_teachers c
         JOIN teaching_teachers t ON t.id = c.teacher_id
         WHERE t.is_demo = 1 AND c.class_name IN (${placeholders})
         ORDER BY t.name, t.id, c.class_name`,
      )
      .bind(...available)
      .all()
  ).results;
  const mapped = new Set(rows.map((row) => row.className));
  const missing = available.filter((className) => !mapped.has(className));
  if (missing.length) {
    throw new Error(`Missing demo teacher mapping for classes: ${missing.join(", ")}`);
  }
  const teachers = new Map();
  for (const row of rows) {
    const existing = teachers.get(row.id);
    if (existing) existing.classes.push(row.className);
    else teachers.set(row.id, { id: row.id, name: row.name, position: row.position, classes: [row.className] });
  }
  return { classes: available, teachers: [...teachers.values()] };
}

async function seedDemoCases(db) {
  const demoMembersRows = (
    await db
      .prepare("SELECT id, name, class_name AS className, nis, nisn, status FROM student_directory WHERE status = 'demo'")
      .all()
  ).results;
  const demoById = new Map(demoMembersRows.map((row) => [row.id, row]));

  const resolveMembers = (ids) =>
    ids.map((id) => {
      const member = demoById.get(id);
      if (!member) throw new Error(`Missing demo student_directory row: ${id}`);
      return member;
    });

  const pdfBase64 = await createDemoPdfBase64();
  const today = jakartaToday();

  const cases = [
    {
      id: DEMO_SUBMISSION_IDS[0],
      institution: "SMP Islam Terpadu Al-Falah",
      location: "Depok, Jawa Barat",
      program: "mengajar-pertama",
      activity: "IDN mengajar pertama",
      memberIds: ["demo-rpl-a-3", "demo-rpl-a-4", "demo-rpl-b-3"],
      status: "draft",
      studentNote: "Rencana materi pengenalan jaringan dan dasar HTML untuk kelas VIII.",
      createdAt: isoAtOffsetDays(-2, 1),
    },
    {
      id: DEMO_SUBMISSION_IDS[1],
      institution: "SMK Negeri 2 Bogor",
      location: "Bogor, Jawa Barat",
      program: "mengajar-pertama",
      activity: "IDN mengajar pertama",
      memberIds: ["demo-rpl-a-1", "demo-rpl-a-2", "demo-rpl-c-3"],
      status: "submitted",
      studentNote: "Siap mengisi sesi praktik dasar Linux dan manajemen file kelas X.",
      createdAt: isoAtOffsetDays(-3, 2),
      sentAt: isoAtOffsetDays(-3, 3),
    },
    {
      id: DEMO_SUBMISSION_IDS[2],
      institution: "PT Jaringan Nusantara",
      location: "Jakarta Selatan, DKI Jakarta",
      program: "visit",
      activity: "Visit industri / institusi",
      memberIds: ["demo-tkj-a-1", "demo-tkj-a-2"],
      status: "revision_requested",
      revisionNote: "Mohon lengkapi alamat lengkap kantor cabang tujuan dan nama narahubung mitra.",
      studentNote: "Kunjungan observasi infrastruktur jaringan data center.",
      createdAt: isoAtOffsetDays(-4, 2),
      sentAt: isoAtOffsetDays(-4, 3),
    },
    {
      id: DEMO_SUBMISSION_IDS[3],
      institution: "SMPN 1 Jonggol",
      location: "Jonggol, Kabupaten Bogor",
      program: "mengajar-pertama",
      activity: "IDN mengajar pertama",
      memberIds: ["demo-dkv-a-1", "demo-dkv-a-2", "demo-dkv-a-3"],
      status: "approved_pending_google",
      approvalNote: "Disetujui, silakan koordinasi tanggal pelaksanaan bersama pihak sekolah.",
      createdAt: isoAtOffsetDays(-6, 1),
      sentAt: isoAtOffsetDays(-6, 2),
      approvedAt: isoAtOffsetDays(-5, 3),
      releasedAt: isoAtOffsetDays(-5, 4),
      schedule: {
        schoolReply: "SMPN 1 Jonggol menyetujui pelaksanaan IDN Mengajar untuk siswa kelas VIII.",
        startDate: addDays(today, 10),
        endDate: addDays(today, 11),
        confirmedAt: null,
        studentNote: "Mohon konfirmasi jadwal sesuai surat balasan dari wakil kepala sekolah.",
        picNote: null,
      },
    },
    {
      id: DEMO_SUBMISSION_IDS[4],
      institution: "MTs Darul Hikmah",
      location: "Citeureup, Kabupaten Bogor",
      program: "mengajar-pertama",
      activity: "IDN mengajar pertama",
      memberIds: ["demo-rpl-b-1", "demo-rpl-c-1"],
      status: "approved_pending_google",
      approvalNote: "Pengajuan disetujui untuk pelaksanaan IDN mengajar.",
      createdAt: isoAtOffsetDays(-8, 1),
      sentAt: isoAtOffsetDays(-8, 2),
      approvedAt: isoAtOffsetDays(-7, 3),
      releasedAt: isoAtOffsetDays(-7, 4),
      schedule: {
        schoolReply: "Kepala MTs Darul Hikmah menerima kedatangan kelompok IDN Mengajar.",
        startDate: addDays(today, 14),
        endDate: addDays(today, 15),
        confirmedAt: isoAtOffsetDays(-6, 5),
        studentNote: "Jadwal disepakati setelah ujian tengah semester.",
        picNote: "Jadwal dikonfirmasi. Segera lengkapi tanda tangan surat izin.",
      },
      permit: {
        status: "submitted",
        studentNote: "Seluruh tanda tangan wali kelas, guru produktif, dan asrama sudah lengkap.",
        note: null,
        reviewedBy: null,
        reviewedAt: null,
      },
    },
    {
      id: DEMO_SUBMISSION_IDS[5],
      institution: "SMA Bina Insani Bogor",
      location: "Kota Bogor, Jawa Barat",
      program: "mengajar-lanjutan",
      activity: "IDN mengajar lanjutan",
      memberIds: ["demo-rpl-b-2", "demo-dkv-b-1"],
      status: "approved_pending_google",
      approvalNote: "Disetujui untuk program mengajar lanjutan.",
      createdAt: isoAtOffsetDays(-10, 1),
      sentAt: isoAtOffsetDays(-10, 2),
      approvedAt: isoAtOffsetDays(-9, 3),
      releasedAt: isoAtOffsetDays(-9, 4),
      schedule: {
        schoolReply: "SMA Bina Insani siap memfasilitasi kelas praktik desain dan pemrograman.",
        startDate: addDays(today, 20),
        endDate: addDays(today, 21),
        confirmedAt: isoAtOffsetDays(-8, 5),
        studentNote: "Ruang laboratorium komputer tersedia pada tanggal tersebut.",
        picNote: "Jadwal terkonfirmasi. Jaga etika selama bertugas di sekolah mitra.",
      },
      permit: {
        status: "approved",
        studentNote: "Surat izin sudah ditandatangani lengkap oleh seluruh guru terkait.",
        note: "Dokumen lengkap. Kelompok siap berangkat mengajar.",
        reviewedBy: DEMO_PIC_ACCOUNT.id,
        reviewedAt: isoAtOffsetDays(-7, 6),
      },
    },
    {
      id: DEMO_SUBMISSION_IDS[6],
      institution: "SMP Muhammadiyah Jonggol",
      location: "Jonggol, Kabupaten Bogor",
      program: "mengajar-pertama",
      activity: "IDN mengajar pertama",
      memberIds: ["demo-tkj-b-1", "demo-dkv-b-2"],
      status: "approved_pending_google",
      approvalNote: "Disetujui, selamat bertugas di SMP Muhammadiyah Jonggol.",
      createdAt: isoAtOffsetDays(-15, 1),
      sentAt: isoAtOffsetDays(-15, 2),
      approvedAt: isoAtOffsetDays(-14, 3),
      releasedAt: isoAtOffsetDays(-14, 4),
      schedule: {
        schoolReply: "SMP Muhammadiyah Jonggol menyetujui pelaksanaan kegiatan mengajar.",
        startDate: addDays(today, -7),
        endDate: addDays(today, -6),
        confirmedAt: isoAtOffsetDays(-11, 5),
        studentNote: "Pelaksanaan dijadwalkan dua hari penuh.",
        picNote: "Jadwal dikonfirmasi.",
      },
      permit: {
        status: "approved",
        studentNote: "Surat izin sudah disahkan.",
        note: "Surat izin disetujui.",
        reviewedBy: DEMO_PIC_ACCOUNT.id,
        reviewedAt: isoAtOffsetDays(-9, 6),
      },
      report: {
        materialUrl: "https://example.com/materi-idn-mengajar-demo",
        documentationUrl: "https://example.com/dokumentasi-idn-mengajar-demo",
        studentNote: "Kegiatan berjalan lancar diikuti 32 siswa kelas VII dengan sesi praktik interaktif.",
        sentAt: isoAtOffsetDays(-4, 7),
      },
    },
  ];

  const placeholders = DEMO_SUBMISSION_IDS.map(() => "?").join(", ");
  const statements = [
    db.prepare("INSERT OR IGNORE INTO letter_counter (id, last_number) VALUES (1, 0)"),
    db.prepare(`DELETE FROM teaching_reports WHERE submission_id IN (${placeholders})`).bind(...DEMO_SUBMISSION_IDS),
    db.prepare(`DELETE FROM teaching_permits WHERE submission_id IN (${placeholders})`).bind(...DEMO_SUBMISSION_IDS),
    db.prepare(`DELETE FROM activity_schedules WHERE submission_id IN (${placeholders})`).bind(...DEMO_SUBMISSION_IDS),
    db.prepare(`DELETE FROM released_letters WHERE submission_id IN (${placeholders})`).bind(...DEMO_SUBMISSION_IDS),
    db.prepare(`DELETE FROM letter_issuances WHERE submission_id IN (${placeholders})`).bind(...DEMO_SUBMISSION_IDS),
    db.prepare(`DELETE FROM submission_versions WHERE submission_id IN (${placeholders})`).bind(...DEMO_SUBMISSION_IDS),
    db.prepare(`DELETE FROM audit_events WHERE submission_id IN (${placeholders})`).bind(...DEMO_SUBMISSION_IDS),
    db.prepare(`DELETE FROM submissions WHERE id IN (${placeholders})`).bind(...DEMO_SUBMISSION_IDS),
  ];

  for (const item of cases) {
    const memberDetails = resolveMembers(item.memberIds);
    const members = memberDetails.map((member) => member.name);
    const applicantName = `Kelompok ${members[0]}`.slice(0, 100);

    statements.push(
      db
        .prepare(
          `INSERT INTO submissions (
            id, owner_id, applicant_name, applicant_email, institution, activity,
            status, program, members, location, member_ids, draft_version,
            revision_note, student_note, approval_note, approved_by, approved_at,
            letter_sequence, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, NULL, ?)`,
        )
        .bind(
          item.id,
          DEMO_STUDENT_ACCOUNT.id,
          applicantName,
          "pilot@example.invalid",
          item.institution,
          item.activity,
          item.status,
          item.program,
          JSON.stringify(members),
          item.location,
          JSON.stringify(item.memberIds),
          item.revisionNote ?? null,
          item.studentNote ?? null,
          item.approvalNote ?? null,
          item.approvedAt ? DEMO_PIC_ACCOUNT.id : null,
          item.approvedAt ?? null,
          item.createdAt,
        ),
    );

    if (item.status === "draft") continue;

    const snapshot = {
      applicantName,
      program: item.program,
      members,
      institution: item.institution,
      activity: item.activity,
      studentNote: item.studentNote ?? null,
      location: item.location,
      memberIds: item.memberIds,
      memberDetails,
    };

    statements.push(
      db
        .prepare("INSERT INTO submission_versions (submission_id, version, data, sent_at) VALUES (?, 1, ?, ?)")
        .bind(item.id, JSON.stringify(snapshot), item.sentAt),
      db
        .prepare(
          "INSERT INTO audit_events (submission_id, action, actor_id, review_version, note, created_at) VALUES (?, 'submitted', ?, 1, NULL, ?)",
        )
        .bind(item.id, DEMO_STUDENT_ACCOUNT.id, item.sentAt),
    );

    if (item.status === "revision_requested") {
      statements.push(
        db
          .prepare(
            "INSERT INTO audit_events (submission_id, action, actor_id, review_version, note, created_at) VALUES (?, 'revise', ?, 1, ?, ?)",
          )
          .bind(item.id, DEMO_PIC_ACCOUNT.id, item.revisionNote, item.sentAt),
      );
      continue;
    }

    if (item.status === "approved_pending_google") {
      statements.push(
        db
          .prepare(
            "INSERT INTO audit_events (submission_id, action, actor_id, review_version, note, created_at) VALUES (?, 'approve', ?, 1, ?, ?)",
          )
          .bind(item.id, DEMO_PIC_ACCOUNT.id, item.approvalNote ?? null, item.approvedAt),
      );
    }

    if (item.releasedAt) {
      statements.push(
        db
          .prepare(
            "INSERT INTO released_letters (submission_id, version, pdf_base64, released_by, released_at) VALUES (?, 1, ?, ?, ?)",
          )
          .bind(item.id, pdfBase64, DEMO_PIC_ACCOUNT.id, item.releasedAt),
      );
    }

    if (item.schedule) {
      statements.push(
        db
          .prepare(
            `INSERT INTO activity_schedules (
              submission_id, version, school_reply, attachment_base64, attachment_type,
              member_ids, is_demo, start_date, end_date, confirmed_at, student_note, pic_note
            ) VALUES (?, 1, ?, ?, 'application/pdf', ?, 1, ?, ?, ?, ?, ?)`,
          )
          .bind(
            item.id,
            item.schedule.schoolReply,
            pdfBase64,
            JSON.stringify(item.memberIds),
            item.schedule.startDate,
            item.schedule.endDate,
            item.schedule.confirmedAt,
            item.schedule.studentNote ?? null,
            item.schedule.picNote ?? null,
          ),
      );
    }

    if (item.permit) {
      const teacherPlan = await buildTeacherPlan(
        db,
        memberDetails.map((member) => member.className),
      );
      statements.push(
        db
          .prepare(
            `INSERT INTO teaching_permits (
              submission_id, version, teacher_plan, revision, status,
              scan_base64, scan_type, reply_photo_base64, reply_photo_type,
              student_note, note, reviewed_by, reviewed_at
            ) VALUES (?, 1, ?, 1, ?, ?, 'application/pdf', ?, 'application/pdf', ?, ?, ?, ?)`,
          )
          .bind(
            item.id,
            JSON.stringify(teacherPlan),
            item.permit.status,
            pdfBase64,
            pdfBase64,
            item.permit.studentNote ?? null,
            item.permit.note ?? null,
            item.permit.reviewedBy ?? null,
            item.permit.reviewedAt ?? null,
          ),
      );
    }

    if (item.report) {
      statements.push(
        db
          .prepare(
            `INSERT INTO teaching_reports (
              submission_id, version, material_url, material_pdf, documentation_url, student_note, sent_at
            ) VALUES (?, 1, ?, ?, ?, ?, ?)`,
          )
          .bind(
            item.id,
            item.report.materialUrl,
            pdfBase64,
            item.report.documentationUrl,
            item.report.studentNote,
            item.report.sentAt,
          ),
      );
    }
  }

  await db.batch(statements);
}

async function readWranglerTargetConfig(rootDir) {
  const wranglerConfigPath = path.join(rootDir, "dist", "server", "wrangler.json");
  let databaseId = "00000000-0000-4000-8000-000000000000";
  let compatibilityDate = "2026-11-23";
  let compatibilityFlags = ["nodejs_compat"];
  if (existsSync(wranglerConfigPath)) {
    const config = JSON.parse(await readFile(wranglerConfigPath, "utf8"));
    databaseId = config.d1_databases?.[0]?.database_id ?? databaseId;
    compatibilityDate = config.compatibility_date ?? compatibilityDate;
    compatibilityFlags = config.compatibility_flags ?? compatibilityFlags;
  }
  return {
    name: "wrangler",
    stateDir: path.join(rootDir, ".wrangler", "state", "v3"),
    databaseId,
    compatibilityDate,
    compatibilityFlags,
    credentialPath: null,
    port: null,
  };
}

function previewTargetConfig(rootDir, port) {
  const previewName = port === 4197 ? "preview-v12" : `preview-v12-${port}`;
  const credentialName = port === 4197 ? "Akses-Pratinjau-IDN.txt" : `Akses-Pratinjau-IDN-${port}.txt`;
  return {
    name: `preview (port ${port})`,
    stateDir: path.join(rootDir, "outputs", `${previewName}-d1`),
    databaseId: "idn-preview-v12",
    compatibilityDate: "2026-11-23",
    compatibilityFlags: ["nodejs_compat"],
    credentialPath: path.join(rootDir, "outputs", credentialName),
    port,
  };
}

export async function seedTarget({
  rootDir = defaultRoot,
  stateDir,
  databaseId,
  compatibilityDate = "2026-11-23",
  compatibilityFlags = ["nodejs_compat"],
  credentialPath = null,
  port = 4204,
}) {
  await mkdir(stateDir, { recursive: true });
  const runtime = new Miniflare({
    host: "127.0.0.1",
    resourcePersistencePath: stateDir,
    workers: [
      {
        config: {
          name: "idn-seed-demo",
          compatibilityDate,
          compatibilityFlags,
          manifest: {
            mainModule: "__seed_entry.js",
            modulesRoot: rootDir,
            modules: {
              "__seed_entry.js": {
                type: "esm",
                contents: "export default { fetch() { return new Response('ok'); } };",
              },
            },
          },
          env: {
            DB: { type: "d1", id: databaseId },
          },
        },
      },
    ],
  });

  try {
    const db = await runtime.getD1Database("DB");
    await applyMigrations(db, rootDir);
    await seedDemoRoster(db, rootDir);
    const accounts = await ensureAccounts(db, { credentialPath, port });
    await seedDemoCases(db);
    return accounts;
  } finally {
    await runtime.dispose();
  }
}

export function parseSeedArgs(argv) {
  let target = "wrangler";
  let port = 4204;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--target") {
      target = argv[++i];
      if (!["wrangler", "preview", "all"].includes(target)) {
        throw new Error(`Invalid --target "${target}". Expected wrangler, preview, or all.`);
      }
    } else if (arg === "--port") {
      const raw = argv[++i];
      if (!/^\d+$/.test(raw ?? "") || Number(raw) < 1 || Number(raw) > 65535) {
        throw new Error(`Invalid --port "${raw}". Expected an integer between 1 and 65535.`);
      }
      port = Number(raw);
    } else {
      throw new Error(`Unknown argument "${arg}". Usage: node scripts/seed-demo.mjs [--target wrangler|preview|all] [--port <port>]`);
    }
  }
  return { target, port };
}

async function main() {
  const { target, port } = parseSeedArgs(process.argv.slice(2));
  const targets = [];
  if (target === "wrangler" || target === "all") {
    targets.push(await readWranglerTargetConfig(defaultRoot));
  }
  if (target === "preview" || target === "all") {
    targets.push(previewTargetConfig(defaultRoot, port));
  }

  for (const config of targets) {
    const accounts = await seedTarget({ rootDir: defaultRoot, ...config });
    console.log(`[seed:demo] Seeded 7 demo lifecycle states into ${config.name} (${config.stateDir}).`);
    if (accounts.preserved.length) {
      console.log(`[seed:demo] Preserved existing account password(s): ${accounts.preserved.join(", ")}.`);
    }
    if (config.credentialPath) {
      console.log(`[seed:demo] Preview credentials file: ${path.relative(defaultRoot, config.credentialPath)}`);
    } else if (accounts.created.length) {
      for (const account of accounts.created) {
        console.log(`[seed:demo] Created local dev account ${account.username} with password: ${account.password}`);
      }
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}
