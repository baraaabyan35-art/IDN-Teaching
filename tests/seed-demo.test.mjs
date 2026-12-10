import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { Miniflare } from "miniflare";
import {
  DEMO_PIC_ACCOUNT,
  DEMO_STUDENT_ACCOUNT,
  DEMO_SUBMISSION_IDS,
  parseSeedArgs,
  seedTarget,
} from "../scripts/seed-demo.mjs";
import { verifyPassword } from "../lib/student-credentials.ts";

const rootDir = path.resolve(import.meta.dirname, "..");

function openTempRuntime(stateDir, databaseId = "idn-preview-v12") {
  return new Miniflare({
    host: "127.0.0.1",
    resourcePersistencePath: stateDir,
    workers: [
      {
        config: {
          name: "seed-test-inspector",
          compatibilityDate: "2026-11-23",
          compatibilityFlags: ["nodejs_compat"],
          manifest: {
            mainModule: "index.js",
            modulesRoot: rootDir,
            modules: {
              "index.js": {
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
}

function assertValidPdfBase64(base64, label) {
  assert.ok(typeof base64 === "string" && base64.length >= 12 && base64.length <= 1398104, `${label} base64 bounds`);
  const bytes = Buffer.from(base64, "base64");
  assert.equal(bytes.subarray(0, 5).toString("ascii"), "%PDF-", `${label} must start with %PDF-`);
  assert.ok(bytes.subarray(-1024).toString("latin1").trimEnd().endsWith("%%EOF"), `${label} must end with %%EOF`);
}

test("parseSeedArgs validates target and port flags", () => {
  assert.deepEqual(parseSeedArgs([]), { target: "wrangler", port: 4204 });
  assert.deepEqual(parseSeedArgs(["--target", "preview", "--port", "4197"]), { target: "preview", port: 4197 });
  assert.deepEqual(parseSeedArgs(["--target", "all"]), { target: "all", port: 4204 });
  assert.throws(() => parseSeedArgs(["--target", "neon"]), /Invalid --target/);
  assert.throws(() => parseSeedArgs(["--port", "abc"]), /Invalid --port/);
});

test("seedTarget is idempotent across consecutive runs and preserves unrelated rows & passwords", async () => {
  const tempRoot = mkdtempSync(path.join(os.tmpdir(), "idn-seed-demo-"));
  const stateDir = path.join(tempRoot, "d1");
  const credentialPath = path.join(tempRoot, "Akses-Pratinjau-IDN-4999.txt");

  try {
    const first = await seedTarget({
      rootDir,
      stateDir,
      databaseId: "idn-preview-v12",
      credentialPath,
      port: 4999,
    });
    assert.equal(first.created.length, 2);
    assert.equal(first.preserved.length, 0);

    const credentialTextBefore = await readFile(credentialPath, "utf8");
    const extractedPasswords = [...credentialTextBefore.matchAll(/^Sandi: ([a-f0-9]{32})$/gm)].map((m) => m[1]);
    assert.equal(extractedPasswords.length, 2);

    const unrelatedId = "00000000-0000-4000-8000-999999999999";
    let runtime = openTempRuntime(stateDir);
    let picHashBefore;
    let demoHashBefore;
    try {
      const db = await runtime.getD1Database("DB");
      const picAccount = await db
        .prepare("SELECT password_hash FROM student_accounts WHERE id = ?")
        .bind(DEMO_PIC_ACCOUNT.id)
        .first();
      const demoAccount = await db
        .prepare("SELECT password_hash FROM student_accounts WHERE id = ?")
        .bind(DEMO_STUDENT_ACCOUNT.id)
        .first();
      assert.ok(picAccount && demoAccount);
      picHashBefore = picAccount.password_hash;
      demoHashBefore = demoAccount.password_hash;

      assert.equal(await verifyPassword(extractedPasswords[0], picHashBefore), true);
      assert.equal(await verifyPassword(extractedPasswords[1], demoHashBefore), true);

      await db
        .prepare(
          `INSERT INTO submissions (
            id, owner_id, applicant_name, applicant_email, institution, activity,
            status, program, members, location, member_ids, draft_version
          ) VALUES (?, ?, 'Kelompok Pengguna', 'pilot@example.invalid', 'SMK Custom Pertahankan', 'Visit industri / institusi',
            'draft', 'visit', '["Pengguna"]', 'Depok', '[]', 1)`,
        )
        .bind(unrelatedId, DEMO_STUDENT_ACCOUNT.id)
        .run();
    } finally {
      await runtime.dispose();
    }

    const second = await seedTarget({
      rootDir,
      stateDir,
      databaseId: "idn-preview-v12",
      credentialPath,
      port: 4999,
    });
    assert.equal(second.created.length, 0);
    assert.deepEqual(second.preserved, [DEMO_PIC_ACCOUNT.username, DEMO_STUDENT_ACCOUNT.username]);
    assert.equal(await readFile(credentialPath, "utf8"), credentialTextBefore);

    runtime = openTempRuntime(stateDir);
    try {
      const db = await runtime.getD1Database("DB");
      const picAccountAfter = await db
        .prepare("SELECT password_hash FROM student_accounts WHERE id = ?")
        .bind(DEMO_PIC_ACCOUNT.id)
        .first();
      const demoAccountAfter = await db
        .prepare("SELECT password_hash FROM student_accounts WHERE id = ?")
        .bind(DEMO_STUDENT_ACCOUNT.id)
        .first();
      assert.equal(picAccountAfter.password_hash, picHashBefore);
      assert.equal(demoAccountAfter.password_hash, demoHashBefore);

      const studentsByClass = (await db.prepare(`
        SELECT class_name AS className, count(*) AS total
        FROM student_directory WHERE status = 'demo' AND class_name LIKE '10 %'
        GROUP BY class_name ORDER BY class_name
      `).all()).results;
      const demoClasses = ["10 DKV A", "10 DKV B", "10 RPL A", "10 RPL B", "10 RPL C", "10 TKJ A", "10 TKJ B"];
      assert.deepEqual(studentsByClass, demoClasses.map((className) => ({ className, total: 5 })));

      const teacherRows = (await db.prepare(`
        SELECT t.name, t.position, c.class_name AS className
        FROM teaching_teachers t JOIN teaching_class_teachers c ON c.teacher_id = t.id
        WHERE t.is_demo = 1 AND c.class_name LIKE '10 %'
        ORDER BY c.class_name, t.position
      `).all()).results;
      assert.deepEqual([...new Set(teacherRows.map((row) => row.className))], demoClasses);
      assert.ok(teacherRows.some((row) => row.className === "10 TKJ B" && row.position === "Guru English"));

      const allSubmissions = (
        await db.prepare("SELECT id, institution, status, program, revision_note FROM submissions ORDER BY id").all()
      ).results;
      assert.equal(allSubmissions.length, 8);
      assert.ok(allSubmissions.some((row) => row.id === unrelatedId && row.institution === "SMK Custom Pertahankan"));

      const byId = new Map(allSubmissions.map((row) => [row.id, row]));
      assert.equal(byId.get(DEMO_SUBMISSION_IDS[0])?.status, "draft");
      assert.equal(byId.get(DEMO_SUBMISSION_IDS[0])?.institution, "SMP Islam Terpadu Al-Falah");
      assert.equal(byId.get(DEMO_SUBMISSION_IDS[1])?.status, "submitted");
      assert.equal(byId.get(DEMO_SUBMISSION_IDS[1])?.institution, "SMK Negeri 2 Bogor");
      assert.equal(byId.get(DEMO_SUBMISSION_IDS[2])?.status, "revision_requested");
      assert.equal(byId.get(DEMO_SUBMISSION_IDS[2])?.institution, "PT Jaringan Nusantara");
      assert.ok(byId.get(DEMO_SUBMISSION_IDS[2])?.revision_note);
      assert.equal(byId.get(DEMO_SUBMISSION_IDS[3])?.institution, "SMPN 1 Jonggol");
      assert.equal(byId.get(DEMO_SUBMISSION_IDS[4])?.institution, "MTs Darul Hikmah");
      assert.equal(byId.get(DEMO_SUBMISSION_IDS[5])?.institution, "SMA Bina Insani Bogor");
      assert.equal(byId.get(DEMO_SUBMISSION_IDS[6])?.institution, "SMP Muhammadiyah Jonggol");

      const versionsCount = (await db.prepare("SELECT count(*) AS total FROM submission_versions").first()).total;
      const auditsCount = (await db.prepare("SELECT count(*) AS total FROM audit_events").first()).total;
      const letters = (await db.prepare("SELECT submission_id, pdf_base64 FROM released_letters").all()).results;
      const schedules = (
        await db
          .prepare(
            "SELECT submission_id, is_demo, start_date, end_date, confirmed_at, attachment_base64, attachment_type FROM activity_schedules",
          )
          .all()
      ).results;
      const permits = (
        await db
          .prepare(
            "SELECT submission_id, status, teacher_plan, scan_base64, reply_photo_base64, note, student_note FROM teaching_permits",
          )
          .all()
      ).results;
      const reports = (
        await db
          .prepare("SELECT submission_id, material_url, material_pdf, documentation_url, student_note FROM teaching_reports")
          .all()
      ).results;

      assert.equal(versionsCount, 6);
      assert.equal(auditsCount, 11);
      assert.equal(letters.length, 4);
      assert.equal(schedules.length, 4);
      assert.equal(permits.length, 3);
      assert.equal(reports.length, 1);

      for (const letter of letters) {
        assertValidPdfBase64(letter.pdf_base64, `released_letters ${letter.submission_id}`);
      }

      const today = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Jakarta",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date());

      const scheduleById = new Map(schedules.map((row) => [row.submission_id, row]));
      for (const s of schedules) {
        assert.equal(s.is_demo, 1);
        assert.equal(s.attachment_type, "application/pdf");
        assertValidPdfBase64(s.attachment_base64, `schedule ${s.submission_id}`);
      }
      assert.equal(scheduleById.get(DEMO_SUBMISSION_IDS[3])?.confirmed_at, null);
      assert.ok(scheduleById.get(DEMO_SUBMISSION_IDS[3]).start_date > today);
      assert.ok(scheduleById.get(DEMO_SUBMISSION_IDS[4])?.confirmed_at);
      assert.ok(scheduleById.get(DEMO_SUBMISSION_IDS[5])?.confirmed_at);
      assert.ok(scheduleById.get(DEMO_SUBMISSION_IDS[6])?.confirmed_at);
      assert.ok(scheduleById.get(DEMO_SUBMISSION_IDS[6]).end_date < today);

      const versionRows = (await db.prepare("SELECT submission_id, data FROM submission_versions").all()).results;
      for (const row of versionRows) {
        const snapshot = JSON.parse(row.data);
        assert.ok(Array.isArray(snapshot.memberDetails) && snapshot.memberDetails.length >= 2);
        assert.ok(snapshot.memberDetails.every((m) => m.status === "demo" && m.nis && m.nisn && m.className));
      }

      const permitById = new Map(permits.map((row) => [row.submission_id, row]));
      assert.equal(permitById.get(DEMO_SUBMISSION_IDS[4])?.status, "submitted");
      assert.ok(permitById.get(DEMO_SUBMISSION_IDS[4])?.student_note);
      assert.equal(permitById.get(DEMO_SUBMISSION_IDS[5])?.status, "approved");
      assert.ok(permitById.get(DEMO_SUBMISSION_IDS[5])?.note);
      assert.equal(permitById.get(DEMO_SUBMISSION_IDS[6])?.status, "approved");

      for (const p of permits) {
        assertValidPdfBase64(p.scan_base64, `permit scan ${p.submission_id}`);
        assertValidPdfBase64(p.reply_photo_base64, `permit reply ${p.submission_id}`);
        const plan = JSON.parse(p.teacher_plan);
        assert.ok(Array.isArray(plan.classes) && plan.classes.length >= 1);
        assert.ok(plan.teachers.every((teacher) => teacherRows.some((row) => row.name === teacher.name)));
      }
      const rplPlan = JSON.parse(permitById.get(DEMO_SUBMISSION_IDS[4]).teacher_plan);
      assert.ok(rplPlan.teachers.some((teacher) => teacher.classes.join(",") === "10 RPL B,10 RPL C"));

      const report = reports[0];
      assert.equal(report.submission_id, DEMO_SUBMISSION_IDS[6]);
      assert.ok(report.material_url.startsWith("https://"));
      assert.ok(report.documentation_url.startsWith("https://"));
      assert.ok(report.student_note);
      assertValidPdfBase64(report.material_pdf, "report material_pdf");
    } finally {
      await runtime.dispose();
    }
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});
