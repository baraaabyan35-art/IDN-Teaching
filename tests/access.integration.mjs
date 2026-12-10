import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Miniflare } from "miniflare";
import { neon } from "@neondatabase/serverless";
import { unzipSync, strFromU8 } from "fflate";

const server = new URL("../dist/server/", import.meta.url);
const config = JSON.parse(await readFile(new URL("wrangler.json", server), "utf8"));
// Use only a dedicated, empty Neon test branch. This test writes fictitious rows.
const neonTestUrl = process.env.IDN_TEST_DATABASE_URL;
const pg = neonTestUrl ? neon(neonTestUrl) : null;
const pic = { id: "pic-test", email: "pic@example.invalid" };
const picAccountId = "db-pic-test";
const studentA = { id: "student-a", email: "a@example.invalid" };
const studentB = { id: "student-b", email: "b@example.invalid" };
let origin;
const root = fileURLToPath(server);
const modules = (await readdir(root, { recursive: true, withFileTypes: true }))
  .filter((entry) => entry.isFile() && /\.[cm]?js$/.test(entry.name))
  .map((entry) => path.join(entry.parentPath, entry.name));
const main = fileURLToPath(new URL(config.main, server));
const moduleName = (filename) => path.relative(root, filename).replaceAll(path.sep, "/");
const runtime = new Miniflare({
  host: "127.0.0.1",
  workers: [{
    config: {
      name: "integration-test",
      compatibilityDate: config.compatibility_date,
      compatibilityFlags: config.compatibility_flags,
      manifest: {
        mainModule: moduleName(main),
        modulesRoot: root,
        modules: Object.fromEntries(await Promise.all(modules.map(async (filename) => [
          moduleName(filename), { type: "esm", contents: await readFile(filename, "utf8") },
        ]))),
      },
      env: {
        DB: { type: "d1", id: "integration-test" },
        ...(neonTestUrl ? { DATABASE_URL: { type: "text", value: neonTestUrl } } : {}),
        PILOT_PIC_USER_ID: { type: "text", value: pic.id },
        PILOT_PIC_ACCOUNT_ID: { type: "text", value: picAccountId },
        PILOT_LEGACY_EMAIL_LOGIN: { type: "text", value: "1" },
      },
    },
  }],
});

async function request(user, body, query = "") {
  // Fixture identities are supplied here at the trusted gateway boundary only.
  const headers = user?.id ? {
    "oai-authenticated-user-id": user.id,
    "oai-authenticated-user-email": user.email,
  } : {};
  if (user?.cookie) headers.cookie = user.cookie;
  if (body) {
    const multipart = new Request(origin, { method: "POST", body });
    headers.origin = origin;
    headers["content-type"] = multipart.headers.get("content-type");
    body = new Uint8Array(await multipart.arrayBuffer());
  }
  return runtime.dispatchFetch(origin + "/pengajuan" + query, {
    method: body ? "POST" : "GET", headers, body, redirect: "manual",
  });
}

async function accountPost(route, fields, { user, cookie, requestOrigin = origin } = {}) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  const encoded = new Request(origin, { method: "POST", body: form });
  const headers = { origin: requestOrigin, "content-type": encoded.headers.get("content-type") };
  if (user) {
    headers["oai-authenticated-user-id"] = user.id;
    headers["oai-authenticated-user-email"] = user.email;
  }
  if (cookie) headers.cookie = cookie;
  return runtime.dispatchFetch(origin + route, {
    method: "POST", headers, body: new Uint8Array(await encoded.arrayBuffer()), redirect: "manual",
  });
}

function cookieFrom(response) {
  const header = response.headers.get("set-cookie");
  assert.match(header ?? "", /^__Host-idn_student=[a-f0-9]{48};/);
  assert.match(header, /HttpOnly; Secure; SameSite=Lax/);
  return header.split(";")[0];
}

async function temporaryFrom(response) {
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-disposition") ?? "", /attachment/);
  assert.match(response.headers.get("cache-control") ?? "", /no-store/);
  return Object.fromEntries((await response.text()).trim().split(/\r?\n/).slice(1).map((line) => line.split(",")));
}

async function view(user, query = "") {
  const response = await request(user, undefined, query);
  assert.equal(response.status, 200);
  return response.text();
}

function formAction(html, field) {
  const form = [...html.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/g)]
    .map(([markup]) => markup).find((markup) => markup.includes('name="' + field + '"'));
  const action = form?.match(/name="(\$ACTION_ID_[^"]+)"/)?.[1];
  assert(action, "Expected form for " + field);
  return action;
}

async function captureView(name, user, query = "") {
  const directory = new URL("../outputs/", import.meta.url);
  await mkdir(directory, { recursive: true });
  let html = (await view(user, query)).replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, "")
    .replace(/<link\b[^>]*\brel="modulepreload"[^>]*>/g, "");
  for (const [tag, asset] of html.matchAll(/<link[^>]*\shref="([^"]+\.css)"[^>]*>/g)) {
    const css = await readFile(new URL("../client" + asset, server), "utf8");
    html = html.replace(tag, () => "<style>" + css + "</style>");
  }
  const logo = await readFile(new URL("../client/idn-logo.png", server));
  html = html.replaceAll('"/idn-logo.png"', '"data:image/png;base64,' + logo.toString("base64") + '"');
  await writeFile(new URL(name + ".html", directory), html);
}

async function submit(user, action, fields, result) {
  const body = new FormData();
  body.set(action, "");
  for (const [key, value] of Object.entries(fields)) {
    if (Array.isArray(value)) {
      for (const item of value) body.append(key, item);
    } else body.set(key, value);
  }
  const response = await request(user, body);
  const location = response.headers.get("location") || (response.redirected ? response.url : null);
  assert(location, "Expected redirect, got HTTP " + response.status + "; url=" + response.url + "; action=" + response.headers.get("x-action-redirect") + "; feedback=" + (await response.text()).match(/role="status"[^>]*>([^<]+)/)?.[1]);
  assert.equal(new URL(location, origin).pathname, "/pengajuan");
  const destination = new URL(location, origin);
  if (result) assert.equal(destination.searchParams.get("result"), result);
  return destination;
}

try {
  origin = (await runtime.ready).origin;
  const db = await runtime.getD1Database("DB");
  const dir = new URL("../drizzle/", import.meta.url);
  if (pg) {
    const [{ empty }] = await pg`SELECT NOT (
      EXISTS (SELECT 1 FROM public.student_accounts) OR EXISTS (SELECT 1 FROM public.submissions)
      OR EXISTS (SELECT 1 FROM public.pilot_students)
    ) AS empty`;
    assert.equal(empty, true, "Use a dedicated empty Neon branch");
  } else {
    for (const name of (await readdir(dir)).filter((name) => name.endsWith(".sql")).sort()) {
      const migration = await readFile(new URL(name, dir), "utf8");
      for (const statement of migration.split("--> statement-breakpoint").map((part) => part.trim()).filter(Boolean)) {
        await db.prepare(statement).run();
      }
    }
  }
  async function fixtureQuery(sql, ...params) {
    if (pg) {
      let position = 0;
      return pg.query(sql.replaceAll("?", () => "$" + ++position), params);
    }
    return (await db.prepare(sql).bind(...params).all()).results;
  }

  const loginRedirect = await request();
  assert.match(loginRedirect.headers.get("location") ?? "", /\/masuk/);
  assert.match(loginRedirect.headers.get("Cache-Control") ?? "", /no-store/);
  const loginForm = await runtime.dispatchFetch(origin + "/masuk");
  assert.equal(loginForm.headers.get("Referrer-Policy"), "same-origin");
  assert.match(await view(studentA), /Akses belum terdaftar/);
  const manage = formAction(await view(pic), "email");
  for (const student of [studentA, studentB]) {
    await submit(pic, manage, { email: student.email, action: "register" }, "registered");
  }
  async function saveDraft(student, name, memberIds = ["demo-1", "demo-2"], studentNote = "") {
    if (student.cookie) {
      const page = await view(student, "?program=mengajar-pertama");
      assert.doesNotMatch(page, /DEMO000001/);
      const action = formAction(page, "institution");
      await submit(student, action, {
        institution: name, location: "Bogor", program: "visit", memberIds: ["demo-1", "demo-2", "demo-3"],
      }, "invalid");
      return submit(student, action, {
        institution: name, location: "Bogor", program: "mengajar-pertama", memberIds, studentNote,
      }, "draft-saved");
    }
    const action = formAction(await view(student), "applicantName");
    return submit(student, action, {
      applicantName: name, institution: "Sekolah Fiktif", activity: "Latihan literasi digital",
      program: "mengajar-pertama", members: "Santri Contoh A\nSantri Contoh B",
    }, "draft-saved");
  }
  async function sendDraft(student, draft) {
    const preview = await view(student, draft.search);
    const action = formAction(preview, "draftVersion");
    const version = preview.match(/name="draftVersion" value="([^"]+)"/)?.[1];
    assert(version, "Preview must submit the saved draft version");
    return submit(student, action, { draftId: draft.searchParams.get("draft"), draftVersion: version }, "submitted");
  }

  const draft = await saveDraft(studentA, "Kelompok Fiktif Alpha");
  assert(draft.searchParams.get("draft"));
  const preview = await view(studentA, draft.search);
  assert.match(preview, /Pratinjau pengajuan/);
  assert.match(preview, /Santri Contoh A, Santri Contoh B/);
  assert.doesNotMatch(await view(studentB, draft.search), /Kelompok Fiktif Alpha/);
  assert.doesNotMatch(await view(pic), /Kelompok Fiktif Alpha/);
  const oldVersion = preview.match(/name="draftVersion" value="([^"]+)"/)?.[1];
  assert(oldVersion);
  const send = formAction(preview, "draftVersion");
  const draftId = draft.searchParams.get("draft");
  await submit(studentB, send, { draftId, draftVersion: oldVersion }, "stale");
  const edit = formAction(await view(studentA, draft.search + "&edit=1"), "applicantName");
  const changes = {
    draftId, draftVersion: oldVersion, applicantName: "Kelompok Fiktif Alpha",
    institution: "Sekolah Fiktif", activity: "Rencana terbaru",
    program: "visit", members: "Santri Contoh A\nSantri Contoh B",
  };
  await submit(studentB, edit, changes, "stale");
  await submit(studentA, edit, changes, "draft-saved");
  await submit(studentA, send, { draftId, draftVersion: oldVersion }, "stale");
  assert.match(await view(studentA, draft.search), /Rencana terbaru/);
  await sendDraft(studentA, draft);
  await submit(studentA, send, { draftId, draftVersion: String(Number(oldVersion) + 1) }, "stale");
  assert.match(await view(studentA), /Kelompok Fiktif Alpha/);
  assert.doesNotMatch(await view(studentB), /Kelompok Fiktif Alpha|Kelola akses santri/);
  const picPage = await view(pic);
  assert.match(picPage, /Kelompok Fiktif Alpha/);
  const id = draftId;
  const detail = await view(pic, "?review=" + id);
  assert.match(detail, /Riwayat pengajuan/);
  const review = formAction(detail, "revisionNote");
  const reviewVersion = String(Number(oldVersion) + 1);
  await submit(pic, review, { id, reviewVersion, decision: "revise", revisionNote: "Lengkapi jadwal." }, "reviewed");
  await submit(pic, review, { id, reviewVersion, decision: "approve" }, "closed");
  assert.match(await view(studentA), /Lengkapi jadwal\./);
  const audit = await fixtureQuery("SELECT action FROM audit_events WHERE submission_id = ? ORDER BY id", id);
  assert.deepEqual(audit.map((event) => event.action), ["submitted", "revise"]);

  const revisionEditor = await view(studentA, "?draft=" + id + "&edit=1");
  assert.match(revisionEditor, /Perbaiki pengajuan/);
  assert.match(revisionEditor, /Lengkapi jadwal\./);
  const reviseDraft = formAction(revisionEditor, "applicantName");
  const revised = { ...changes, draftVersion: reviewVersion, activity: "Jadwal revisi pukul 09.00" };
  await submit(studentB, reviseDraft, revised, "stale");
  await submit(studentA, reviseDraft, revised, "draft-saved");
  assert.doesNotMatch(await view(pic, "?review=" + id), /Jadwal revisi pukul 09.00/);
  await sendDraft(studentA, draft);
  await submit(pic, review, { id, reviewVersion, decision: "approve" }, "closed");
  const updatedDetail = await view(pic, "?review=" + id);
  assert.match(updatedDetail, /Rencana terbaru/);
  assert.match(updatedDetail, /Jadwal revisi pukul 09.00/);
  assert.match(updatedDetail, /Lengkapi jadwal\./);
  await submit(pic, review, { id, reviewVersion: String(Number(reviewVersion) + 1), decision: "approve" }, "reviewed");
  assert.equal((await fixtureQuery("SELECT letter_sequence FROM submissions WHERE id = ?", id))[0].letter_sequence, 1);
  assert.match(await view(studentA), /Disetujui/);
  const versionAudit = await fixtureQuery("SELECT action, review_version FROM audit_events WHERE submission_id = ? ORDER BY id", id);
  assert.deepEqual(versionAudit.map((event) => [event.action, event.review_version]), [
    ["submitted", Number(reviewVersion)], ["revise", Number(reviewVersion)],
    ["submitted", Number(reviewVersion) + 1], ["approve", Number(reviewVersion) + 1],
  ]);

  await submit(pic, manage, { email: studentA.email, action: "revoke" }, "revoked");
  assert.match(await view(studentA), /Akses belum terdaftar/);
  assert.match(await view(pic), /Kelompok Fiktif Alpha/);
  await submit(pic, manage, { email: studentA.email, action: "register" }, "registered");
  assert.match(await view(studentA), /Kelompok Fiktif Alpha/);
  await sendDraft(studentB, await saveDraft(studentB, "Kelompok Fiktif Beta & <Tim>"));
  assert.doesNotMatch(await view(studentA), /Kelompok Fiktif Beta/);
  const [beta] = await fixtureQuery("SELECT id FROM submissions WHERE owner_id = ?", studentB.id);
  assert(beta);
  const letter = "?surat=" + beta.id;
  const download = "/surat/docx?id=" + beta.id;
  const pdfRoute = "/pengajuan/surat/pdf";
  const pdfDownload = "/surat/pdf?id=" + beta.id;
  const pdfBytes = await readFile(new URL("../app/pengajuan/google/uji-pdf/templates/surat-uji.pdf", import.meta.url));
  const pdfForm = { id: beta.id, pdf: new File([pdfBytes], "surat.pdf", { type: "application/pdf" }) };
  assert.equal((await request(studentB, undefined, letter)).status, 404);
  assert.equal((await request(studentB, undefined, download)).status, 404);
  assert.equal((await accountPost(pdfRoute, pdfForm, { user: pic })).status, 404);
  const concurrent = await Promise.all([1, 2].map(() =>
    submit(pic, review, { id: beta.id, reviewVersion: "1", decision: "approve" })));
  assert.deepEqual(concurrent.map((destination) => destination.searchParams.get("result")).sort(), ["closed", "reviewed"]);
  assert.equal((await fixtureQuery("SELECT letter_sequence FROM submissions WHERE id = ?", beta.id))[0].letter_sequence, 2);
  assert.match(await view(studentB), /Disetujui/);
  assert.equal((await request(studentA, undefined, letter)).status, 404);
  assert.equal((await request(studentA, undefined, download)).status, 404);
  assert.equal((await request(undefined, undefined, download)).status, 307);
  assert.equal((await request(studentB, undefined, download)).status, 404);
  const printable = "/surat/draf-pdf?id=" + beta.id;
  assert.equal((await request(studentB, undefined, printable)).status, 404);
  const picPdf = await request(pic, undefined, printable);
  assert.equal(picPdf.status, 200);
  assert.equal(picPdf.headers.get("content-type"), "application/pdf");
  const previewBytes = Buffer.from(await picPdf.arrayBuffer());
  assert.equal(previewBytes.subarray(0, 5).toString(), "%PDF-");
  if (process.argv.includes("--capture")) {
    await writeFile(new URL("../outputs/surat-pic-demo.pdf", import.meta.url), previewBytes);
  }
  assert.match(await view(pic, letter), /Surat pengantar/);
  const privateLetter = await request(studentB, undefined, letter);
  assert.match(privateLetter.headers.get("Cache-Control") ?? "", /private.*no-store/);
  assert.equal(privateLetter.headers.get("Referrer-Policy"), "same-origin");
  assert.equal(privateLetter.headers.get("X-Content-Type-Options"), "nosniff");
  const approvedLetter = await view(studentB, letter);
  assert.doesNotMatch(approvedLetter, /Unduh DOCX|Unduh PDF draf/);
  assert.match(approvedLetter, /Menunggu penerbitan/);
  assert.match(approvedLetter, /002\/SMKIDN\/[IVX]+\/\d{4}/);
  assert.match(approvedLetter, /Sekolah Fiktif/);
  for (const viewer of [pic]) {
    const response = await request(viewer, undefined, download);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("Content-Type") ?? "", /wordprocessingml\.document/);
    assert.match(response.headers.get("Cache-Control") ?? "", /private.*no-store/);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const files = unzipSync(bytes);
    const xml = strFromU8(files["word/document.xml"]);
    assert.match(xml, /Santri Contoh A/);
    assert.match(xml, /Sekolah Fiktif/);
    assert.doesNotMatch(xml, /Kelompok Fiktif Beta/);
    assert.equal((xml.match(/<w:tr(?:\s[^>]*)?>/g) ?? []).length, 3);
    assert.match(xml, /SIMULASI.*BELUM DISAHKAN/);
    assert.match(xml, /002\/SMKIDN\/[IVX]+\/\d{4}/);
    assert.match(xml, /Beny Fitriyanto, S\.S\./);
    const institutionRun = [...xml.matchAll(/<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g)]
      .find(([run]) => />Sekolah Fiktif<\/w:t>/.test(run));
    assert.match(institutionRun?.[0] ?? "", /<w:b w:val="1"\/>/);
    assert.doesNotMatch(xml, /\[\[IDN_|Santri Fiktif \d|SIMULASI-001/);
    if (process.argv.includes("--capture")) {
      await writeFile(new URL("../outputs/surat-dari-pengajuan-fiktif.docx", import.meta.url), bytes);
    }
  }
  assert.doesNotMatch(approvedLetter, /Belum disahkan/);
  assert.equal((await request(studentB, undefined, pdfDownload)).status, 404);
  assert.equal((await accountPost(pdfRoute, pdfForm, { user: studentB })).status, 403);
  assert.equal((await accountPost(pdfRoute, { id: beta.id, mode: "demo" }, { user: pic })).status, 404);
  assert.equal((await accountPost(pdfRoute, pdfForm, { user: pic, requestOrigin: "https://example.invalid" })).status, 400);
  const invalidPdf = await accountPost(pdfRoute, { ...pdfForm, pdf: new File(["bukan pdf"], "surat.pdf") }, { user: pic });
  assert.match(invalidPdf.headers.get("location") ?? "", /delivery=invalid/);
  const publishes = await Promise.all([1, 2].map(() => accountPost(pdfRoute, pdfForm, { user: pic })));
  assert.deepEqual(publishes.map((response) => new URL(response.headers.get("location"), origin).searchParams.get("delivery")).sort(), ["exists", "sent"]);
  assert.match(await view(studentB), /Surat resmi tersedia/);
  assert.match(await view(studentB, letter), /Unduh PDF resmi/);
  assert.equal((await request(studentA, undefined, pdfDownload)).status, 404);
  assert.equal((await request(undefined, undefined, pdfDownload)).status, 307);
  const delivered = await request(studentB, undefined, pdfDownload);
  assert.equal(delivered.status, 200);
  assert.match(delivered.headers.get("cache-control") ?? "", /private.*no-store/);
  assert.match(delivered.headers.get("content-disposition") ?? "", /^attachment/);
  assert.deepEqual(Buffer.from(await delivered.arrayBuffer()), pdfBytes);
  assert.match(approvedLetter, /Sekolah Fiktif/);
  assert.match(await view(pic, "?status=approved_pending_google"), /Kelompok Fiktif Beta/);
  assert.doesNotMatch(await view(pic, "?status=submitted"), /Kelompok Fiktif Beta/);
  assert.doesNotMatch(await view(studentA, "?status=approved_pending_google"), /Kelompok Fiktif Beta/);
  for (let i = 0; i < 13; i++) {
    await fixtureQuery(
      "INSERT INTO submissions (id, owner_id, applicant_name, applicant_email, institution, activity, status, created_at) VALUES (?, ?, ?, 'pilot@example.invalid', 'Sekolah', 'Kegiatan', 'draft', ?)",
      crypto.randomUUID(), studentB.id, "Draf Halaman " + i, new Date(Date.UTC(2026, 0, i + 1)).toISOString(),
    );
  }
  assert.doesNotMatch(await view(pic, "?status=draft"), /Draf Halaman/);
  const secondPage = await view(studentB, "?status=draft&page=2");
  assert.match(secondPage, /Halaman 2 dari 2/);
  assert.match(secondPage, /Draf Halaman 0/);
  assert.doesNotMatch(secondPage, /Draf Halaman 12/);

  const accountPath = "/pengajuan/akun/aksi";
  const loginPath = "/masuk/aksi";
  const passwordPath = "/atur-sandi/aksi";
  const picTemporary = "pic-temporary-test-secret";
  const picHash = "temp:" + createHash("sha256").update(picTemporary).digest("hex");
  await fixtureQuery(
    "INSERT INTO student_accounts (id, username, name, password_hash, temporary_until, changed_by) VALUES (?, ?, ?, ?, ?, ?)",
    picAccountId, "pic-idn-test", "PIC Fiktif", picHash, Date.now() + 60_000, "test-setup",
  );
  const picInitial = await accountPost(loginPath, { username: "pic-idn-test", password: picTemporary });
  assert.equal(picInitial.headers.get("location"), "/atur-sandi");
  const picInitialCookie = cookieFrom(picInitial);
  assert.equal((await accountPost(accountPath, { action: "disable", username: "santri01" }, { cookie: picInitialCookie })).status, 403);
  const newPicPassword = "frasa khusus untuk PIC fiktif";
  const picReady = await accountPost(passwordPath, { password: newPicPassword, confirmation: newPicPassword }, { cookie: picInitialCookie });
  const managedPic = { cookie: cookieFrom(picReady) };
  assert.match(await view(managedPic, "?view=akun"), /Data akun/);
  assert.match(await view(managedPic), /Koneksi Google untuk surat/);
  assert.equal((await accountPost("/pengajuan/google", {}, managedPic)).headers.get("location"), "/pengajuan?google=setup#google");
  assert.equal((await accountPost("/pengajuan/google", {}, { user: studentA })).status, 403);
  assert.equal((await accountPost("/pengajuan/google/uji-pdf", {}, { user: studentA })).status, 403);
  assert.match((await accountPost("/pengajuan/google/uji-pdf", {}, managedPic)).headers.get("location"), /google=setup/);
  assert.equal((await accountPost("/pengajuan/google/uji-pdf", { format: "google" }, { user: studentA })).status, 403);
  assert.equal((await accountPost("/pengajuan/google/uji-pdf", { format: "google" }, { ...managedPic, requestOrigin: "https://example.invalid" })).status, 400);
  assert.equal((await accountPost("/pengajuan/google/uji-pdf", { format: "other" }, managedPic)).status, 400);
  assert.match((await accountPost("/pengajuan/google/uji-pdf", { format: "google" }, managedPic)).headers.get("location"), /google=setup/);
  const referencePdf = await accountPost("/pengajuan/google/uji-pdf", { format: "reference" }, managedPic);
  assert.equal(referencePdf.status, 200);
  assert.deepEqual(Buffer.from(await referencePdf.arrayBuffer()), pdfBytes);
  assert.equal((await accountPost(accountPath, { action: "reset", username: "pic-idn-test" }, managedPic)).status, 303);
  assert.match((await accountPost(accountPath, { action: "disable", username: "pic-idn-test" }, managedPic)).headers.get("location"), /akun=missing/);
  const schoolPassword = "s4nTr!";
  const firstAccount = { action: "create", username: "santri01", name: "Santri Akun A" };
  const login = (password) => accountPost(loginPath, { username: firstAccount.username, password });
  assert.equal((await accountPost(accountPath, firstAccount, { user: studentA })).status, 403);
  assert.equal((await accountPost(accountPath, firstAccount, { user: pic, requestOrigin: "https://other.invalid" })).status, 400);
  const { santri01: temporary } = await temporaryFrom(await accountPost(accountPath, firstAccount, managedPic));
  await fixtureQuery("UPDATE student_accounts SET id = ? WHERE username = ?", "dd6f4590-ba74-4aa9-b6c6-5ec1f4b666e1", firstAccount.username);
  assert.match(temporary, /^[a-f0-9]{32}$/);
  const imported = await temporaryFrom(await accountPost(accountPath, {
    action: "import",
    roster: new File(["username,nama\nsantri02,Santri Akun B\nsantri03,Santri Akun C"], "uji.csv"),
  }, { user: pic }));
  assert.deepEqual(Object.keys(imported), ["santri02", "santri03"]);
  const duplicate = await accountPost(accountPath, {
    action: "import", roster: new File(["username,nama\nsantri03,C\nsantri04,D"], "duplikat.csv"),
  }, { user: pic });
  assert.match(duplicate.headers.get("location"), /akun=duplicate/);
  assert.equal((await fixtureQuery("SELECT id FROM student_accounts WHERE username = 'santri04'")).length, 0);
  const initial = await login(temporary);
  assert.equal(initial.headers.get("location"), "/atur-sandi");
  const initialCookie = cookieFrom(initial);
  assert.equal((await request({ cookie: initialCookie })).headers.get("location"), "/atur-sandi");
  const tooShort = await accountPost(passwordPath, { password: "12345", confirmation: "12345" }, { cookie: initialCookie });
  assert.equal(tooShort.headers.get("location"), "/atur-sandi?gagal=1");
  const mismatch = await accountPost(passwordPath, { password: schoolPassword, confirmation: "tidak sama" }, { cookie: initialCookie });
  assert.equal(mismatch.headers.get("location"), "/atur-sandi?gagal=1");
  const changed = await accountPost(passwordPath, { password: schoolPassword, confirmation: schoolPassword }, { cookie: initialCookie });
  assert.equal(changed.headers.get("location"), "/pengajuan");
  assert.equal((await request({ cookie: initialCookie })).headers.get("location"), "/masuk");
  const managed = { cookie: cookieFrom(await login(schoolPassword)) };
  assert.equal((await login(temporary)).headers.get("location"), "/masuk?gagal=1");
  assert.doesNotMatch(await view(managed), /Kelola akses santri|Kelompok Fiktif/);
  const chooser = await view(managed, "?baru=1");
  assert.match(chooser, /Pilih kegiatan/);
  assert.doesNotMatch(chooser, /Filter pengajuan/);
  const managedForm = await view(managed, "?program=mengajar-pertama");
  assert.match(managedForm, /Tahap pengajuan/);
  assert.doesNotMatch(managedForm, /Filter pengajuan/);
  const managedDraft = await saveDraft(managed, "Pengajuan akun terkelola");
  const managedId = managedDraft.searchParams.get("draft");
  assert(managedId);
  if (process.argv.includes("--capture")) {
    await captureView("portal-form-fixture", managed, "?program=mengajar-pertama");
    await captureView("portal-draft-fixture", managed, managedDraft.search);
  }
  const managedEditor = await view(managed, managedDraft.search + "&edit=1");
  assert.match(managedEditor, /name="memberIds" value="demo-1"/);
  assert.match(managedEditor, /name="memberIds" value="demo-2"/);
  assert.doesNotMatch(managedEditor, /Pilih ulang dari daftar/);
  await sendDraft(managed, managedDraft);
  const managedReview = formAction(await view(managedPic, "?review=" + managedId), "revisionNote");
  const afterApproval = await submit(managedPic, managedReview, { id: managedId, reviewVersion: "1", decision: "approve" }, "reviewed");
  assert.equal(afterApproval.searchParams.get("surat"), managedId);
  assert.equal((await fixtureQuery("SELECT letter_sequence FROM submissions WHERE id = ?", managedId))[0].letter_sequence, null);
  // PostgreSQL keeps the counter private to the numbering trigger's owner.
  if (!pg) assert.equal((await fixtureQuery("SELECT last_number FROM letter_counter WHERE id = 1"))[0].last_number, 2);
  assert.match(await view(managed, "?surat=" + managedId), /Unduh PDF uji/);
  assert.match(await view(managedPic, "?surat=" + managedId), /PDF uji tersedia/);
  if (process.argv.includes("--capture")) await captureView("surat-pic-demo", managedPic, "?surat=" + managedId);
  const managedSent = await accountPost(pdfRoute, { mode: "demo", id: managedId }, managedPic);
  assert.match(managedSent.headers.get("location") ?? "", /delivery=exists/);
  const managedDownload = "/surat/pdf?id=" + managedId;
  const managedPdf = await request(managed, undefined, managedDownload);
  assert.equal(managedPdf.status, 200);
  assert.match(managedPdf.headers.get("content-disposition") ?? "", /uji/);
  assert.equal(Buffer.from(await managedPdf.arrayBuffer()).subarray(0, 5).toString(), "%PDF-");
  const snapshot = (await fixtureQuery("SELECT data FROM submission_versions WHERE submission_id = ?", managedId))[0].data;
  const { memberDetails } = typeof snapshot === "string" ? JSON.parse(snapshot) : snapshot;
  assert.deepEqual(memberDetails.map(({ id, nis, nisn }) => [id, nis, nisn]), [
    ["demo-1", "DEMO001", "DEMO000001"], ["demo-2", "DEMO002", "DEMO000002"],
  ]);

  const scheduleRoute = "/pengajuan/jadwal/aksi";
  const scheduledDay = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
  const dates = { startDate: scheduledDay, endDate: scheduledDay };
  const propose = { action: "propose", id: managedId, ...dates };
  const confirm = { ...propose, action: "confirm" };
  const resultOf = (response) => new URL(response.headers.get("location"), origin).searchParams.get("jadwalResult");
  assert.equal(resultOf(await accountPost(scheduleRoute, propose, managed)), "unavailable");
  const reply = { action: "reply", id: managedId, schoolReply: "Sekolah fiktif setuju.", attachment: pdfForm.pdf };
  assert.equal((await accountPost(scheduleRoute, reply, { user: studentB })).status, 404);
  assert.equal(resultOf(await accountPost(scheduleRoute, reply, managed)), "reply-saved");
  assert.equal(resultOf(await accountPost(scheduleRoute, { action: "block", reason: "Libur uji", ...dates }, managedPic)), "blocked");
  assert.equal(resultOf(await accountPost(scheduleRoute, propose, managed)), "blocked-dates");
  const [closedDate] = await fixtureQuery("SELECT id FROM activity_blocks WHERE start_date = ?", scheduledDay);
  assert.equal(resultOf(await accountPost(scheduleRoute, { action: "unblock", id: closedDate.id }, managedPic)), "unblocked");
  assert.equal(resultOf(await accountPost(scheduleRoute, { ...propose, endDate: "" }, managed)), "proposed");
  const scheduleLink = `/pengajuan?review=${managedId}#jadwal-kegiatan`;
  assert.ok((await view(managedPic, "?status=approved_pending_google")).includes(`href="${scheduleLink}"`));
  assert.match(await view(managedPic, "?review=" + managedId), /Konfirmasi tanggal/);
  assert.match(await view(managed, "?jadwal=" + managedId), /Menunggu konfirmasi PIC/);
  assert.equal((await accountPost(scheduleRoute, confirm, managed)).status, 403);
  const confirmations = await Promise.all([1, 2].map(() => accountPost(scheduleRoute, confirm, managedPic)));
  assert.deepEqual(confirmations.map(resultOf).sort(), ["confirmed", "unavailable"]);
  assert.match(await view(managed, "?jadwal=" + managedId), /Jadwal dikonfirmasi|terkonfirmasi/i);
  assert.equal((await request({ ...managedPic }, undefined, "/jadwal/aksi?id=" + managedId)).status, 200);
  assert.equal((await request(studentB, undefined, "/jadwal/aksi?id=" + managedId)).status, 404);
  const overlappingDraft = await saveDraft(managed, "Mitra uji bentrok jadwal");
  const overlappingId = overlappingDraft.searchParams.get("draft");
  await sendDraft(managed, overlappingDraft);
  await submit(managedPic, managedReview, { id: overlappingId, reviewVersion: "1", decision: "approve" }, "reviewed");
  assert.equal(resultOf(await accountPost(scheduleRoute,
    { id: overlappingId, action: "reply", schoolReply: "Mitra uji menyetujui." }, managed)), "reply-saved");
  const overlapping = await accountPost(scheduleRoute, { ...propose, id: overlappingId, endDate: "" }, managed);
  assert.equal(resultOf(overlapping), "busy-dates");
  const retry = new URL(overlapping.headers.get("location"), origin);
  assert.equal(retry.searchParams.get("mulai"), scheduledDay);
  const conflictPage = await view(managed, retry.search);
  assert.match(conflictPage, /Anggota kelompok punya jadwal lain/);
  assert.match(conflictPage, /Tanggal yang tidak tersedia/);
  assert.doesNotMatch(conflictPage, /Pengajuan akun terkelola/);
  if (process.argv.includes("--capture")) await captureView("jadwal-bentrok-fixture", managed, retry.search);
  const freeDay = new Date(Date.now() + 11 * 86_400_000).toISOString().slice(0, 10);
  assert.equal(resultOf(await accountPost(scheduleRoute,
    { ...propose, id: overlappingId, startDate: freeDay, endDate: "" }, managed)), "proposed");
  if (process.argv.includes("--capture")) await captureView("surat-siswa-demo", managed, "?surat=" + managedId);
  const permitDraft = await saveDraft(managed, "Sekolah Mitra Demo", ["demo-rpl-b-1", "demo-rpl-c-1"], "Catatan pengajuan uji.");
  const permitId = permitDraft.searchParams.get("draft");
  const permitRoute = "/pengajuan/izin/aksi";
  const permitPage = "?izin=" + permitId;
  const permitDownload = "/izin/aksi?id=" + permitId;
  const permitResult = (response) => new URL(response.headers.get("location"), origin).searchParams.get("izinResult");
  await sendDraft(managed, permitDraft);
  assert.match(await view(managedPic, "?review=" + permitId), /Catatan pengajuan uji\./);
  await submit(managedPic, managedReview,
    { id: permitId, reviewVersion: "1", decision: "approve", revisionNote: "Catatan ACC pengajuan uji." }, "reviewed");
  assert.match(await view(managed, "?surat=" + permitId), /Catatan ACC pengajuan uji\./);
  assert.equal((await request(managed, undefined, permitDownload)).status, 404);
  for (const [actor, action, fields, expected] of [
    [managed, "reply", { schoolReply: "Mitra demo setuju." }, "reply-saved"],
    [managed, "propose", { ...dates, note: "Catatan usulan jadwal." }, "proposed"],
    [managedPic, "confirm", { ...dates, note: "Catatan ACC jadwal." }, "confirmed"],
  ]) {
    assert.equal(resultOf(await accountPost(scheduleRoute, { id: permitId, action, ...fields }, actor)), expected);
  }
  const confirmedSchedule = await view(managed, "?jadwal=" + permitId);
  assert.match(confirmedSchedule, /Catatan usulan jadwal\./);
  assert.match(confirmedSchedule, /Catatan ACC jadwal\./);
  const permitHtml = await view(managed, permitPage);
  assert.match(permitHtml, /5 guru/);
  assert.match(permitHtml, /Cetak surat balasan sekolah/);
  assert.match(permitHtml, /10 RPL B/);
  assert.match(permitHtml, /10 RPL C/);
  assert.equal((permitHtml.split("</table>")[0].match(/Mr B<\/th>/g) ?? []).length, 1);
  assert.doesNotMatch(await view(managed), /<span[^>]*>Siap mengajar<\/span>/);
  assert.equal((await request(studentB, undefined, permitDownload)).status, 404);
  const printablePermit = await request(managed, undefined, permitDownload);
  assert.equal(printablePermit.status, 200);
  assert.match(printablePermit.headers.get("cache-control"), /no-store/);
  const permitPdf = Buffer.from(await printablePermit.arrayBuffer());
  assert.equal(permitPdf.subarray(0, 5).toString(), "%PDF-");
  if (process.argv.includes("--capture")) {
    await captureView("izin-siswa-fixture", managed, permitPage);
    await writeFile(new URL("../outputs/izin-mengajar-demo.pdf", import.meta.url), permitPdf);
    if (!pg) {
      const [record] = await fixtureQuery("SELECT data FROM submission_versions WHERE submission_id = ?", permitId);
      const original = JSON.parse(record.data);
      const longGroup = { ...original, institution: "W".repeat(150), memberDetails: Array.from({ length: 5 }, (_, index) => ({
        ...original.memberDetails[0], id: "large-" + index, name: String(index) + "W".repeat(99),
      })) };
      try {
        await fixtureQuery("UPDATE submission_versions SET data = ? WHERE submission_id = ?", JSON.stringify(longGroup), permitId);
        const longPdf = await request(managed, undefined, permitDownload);
        assert.equal(longPdf.status, 200);
        await writeFile(new URL("../outputs/izin-mengajar-long-demo.pdf", import.meta.url), Buffer.from(await longPdf.arrayBuffer()));
      } finally {
        await fixtureQuery("UPDATE submission_versions SET data = ? WHERE submission_id = ?", JSON.stringify(original), permitId);
      }
    }
  }
  const signedScan = new File([permitPdf], "scan-demo.pdf");
  const upload = { id: permitId, action: "upload", revision: "0", attachment: signedScan, replyPhoto: signedScan, note: "Catatan dua bukti." };
  const reviewPermit = (action, revision, note, actor = managedPic) =>
    accountPost(permitRoute, { id: permitId, action, revision, note }, actor);
  assert.equal(permitResult(await reviewPermit("approve", "1", "")), "stale");
  assert.equal((await reviewPermit("approve", "1", "", managed)).status, 403);
  const otherInitial = cookieFrom(await accountPost(loginPath, { username: "santri02", password: imported.santri02 }));
  const other = { cookie: cookieFrom(await accountPost(passwordPath,
    { password: schoolPassword, confirmation: schoolPassword }, { cookie: otherInitial })) };
  assert.equal((await accountPost(permitRoute, upload, other)).status, 404);
  const schoolReplyFile = { id: permitId, action: "reply", attachment: new File([permitPdf], "balasan-uji.pdf") };
  assert.equal(permitResult(await accountPost(permitRoute, upload, managed)), "invalid-reply-required");
  assert.equal((await accountPost(permitRoute, schoolReplyFile, other)).status, 404);
  assert.equal(permitResult(await accountPost(permitRoute, schoolReplyFile, managed)), "reply-saved");
  const letterForPrinting = "/jadwal/aksi?id=" + permitId;
  assert.equal((await request(managed, undefined, letterForPrinting)).status, 200);
  assert.equal((await request(other, undefined, letterForPrinting)).status, 404);
  assert.match(await view(managed, permitPage), /Unduh surat balasan untuk dicetak/);
  assert.equal(permitResult(await accountPost(permitRoute, { ...upload, replyPhoto: "" }, managed)), "invalid-photo-required");
  assert.equal(permitResult(await accountPost(permitRoute, { ...upload, attachment: new File(["invalid"], "bad.pdf") }, managed)), "invalid-file");
  assert.equal(permitResult(await accountPost(permitRoute, upload, managed)), "submitted");
  assert.match(await view(managedPic, permitPage), /Catatan dua bukti\./);
  assert.equal(permitResult(await accountPost(permitRoute, schoolReplyFile, managed)), "stale");
  assert.equal((await request(managedPic, undefined, permitDownload + "&file=scan")).status, 200);
  assert.equal((await request(managedPic, undefined, permitDownload + "&file=printed-reply")).status, 200);
  assert.equal((await request(other, undefined, permitDownload + "&file=printed-reply")).status, 404);
  assert.equal((await request(other, undefined, permitDownload + "&file=scan")).status, 404);
  if (process.argv.includes("--capture")) await captureView("izin-pic-fixture", managedPic, permitPage);
  assert.equal(permitResult(await reviewPermit("revise", "1", "")), "invalid-note");
  assert.equal(permitResult(await reviewPermit("revise", "1", "Tanda tangan belum lengkap.")), "revised");
  assert.match(await view(managed, permitPage), /Tanda tangan belum lengkap\./);
  assert.equal(permitResult(await accountPost(permitRoute, upload, managed)), "stale");
  assert.equal(permitResult(await accountPost(permitRoute, { ...upload, revision: "1" }, managed)), "submitted");
  assert.equal(permitResult(await reviewPermit("approve", "1", "")), "stale");
  const permitReviews = await Promise.all([1, 2].map(() => reviewPermit("approve", "2", "Catatan ACC izin.")));
  assert.deepEqual(permitReviews.map(permitResult).sort(), ["approved", "stale"]);
  assert.match(await view(managed, permitPage), /Siap mengajar/);
  assert.match(await view(managed, permitPage), /Catatan ACC izin\./);
  assert.match(await view(managed), /<span[^>]*>Siap mengajar<\/span>/);
  if (process.argv.includes("--capture")) await captureView("izin-siap-fixture", managed, permitPage);
  const reportFields = { id: permitId, action: "report",
    materialPdf: new File([permitPdf], "materi-uji.pdf"),
    documentationUrl: "https://example.invalid/dokumentasi", note: "Catatan laporan uji." };
  assert.equal(permitResult(await accountPost(permitRoute, reportFields, managed)), "invalid-report-timing");
  const previousDay = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);
  await fixtureQuery("UPDATE activity_schedules SET start_date = ?, end_date = ? WHERE submission_id = ?", previousDay, previousDay, permitId);
  assert.match(await view(managed, permitPage), /Kirim materi dan dokumentasi/);
  if (process.argv.includes("--capture")) await captureView("laporan-siswa-fixture", managed, permitPage);
  assert.equal((await accountPost(permitRoute, reportFields, other)).status, 404);
  assert.equal((await accountPost(permitRoute, reportFields, managedPic)).status, 403);
  assert.equal(permitResult(await accountPost(permitRoute, { ...reportFields, documentationUrl: "javascript:void(0)" }, managed)), "invalid-report");
  assert.equal(permitResult(await accountPost(permitRoute, { ...reportFields, materialPdf: "" }, managed)), "invalid-report");
  const submittedReports = await Promise.all([1, 2].map(() => accountPost(permitRoute, reportFields, managed)));
  assert.deepEqual(submittedReports.map(permitResult).sort(), ["reported", "stale"]);
  const picReport = await view(managedPic, permitPage);
  assert.match(picReport, /Catatan laporan uji\./);
  assert.match(picReport, /https:\/\/example\.invalid\/dokumentasi/);
  assert.match(await view(managed), /Laporan terkirim/);
  assert.equal((await request(other, undefined, permitDownload + "&file=material")).status, 404);
  assert.deepEqual(Buffer.from(await (await request(managedPic, undefined, permitDownload + "&file=material")).arrayBuffer()), permitPdf);
  if (process.argv.includes("--capture")) await captureView("laporan-pic-fixture", managedPic, permitPage);
  console.log("PASS: laporan hanya setelah jadwal, tautan HTTPS, akses privat, dan satu pengiriman.");
  console.log("PASS: lima guru lintas kelas, PDF privat, revisi scan, persetujuan tunggal, dan status Siap mengajar.");
  await saveDraft(managed, "Draf akun terkelola");
  const reset = await temporaryFrom(await accountPost(accountPath, { action: "reset", username: "santri01" }, { user: pic }));
  assert.equal((await request(managed)).headers.get("location"), "/masuk");
  assert.equal((await login(schoolPassword)).headers.get("location"), "/masuk?gagal=1");
  const resetCookie = cookieFrom(await login(reset.santri01));
  const recovered = { cookie: cookieFrom(await accountPost(passwordPath, {
    password: "frasa baru yang panjang", confirmation: "frasa baru yang panjang",
  }, { cookie: resetCookie })) };
  assert.match(await view(recovered), /Draf akun terkelola/);
  const logout = await accountPost("/keluar", {}, recovered);
  assert.match(logout.headers.get("set-cookie"), /Max-Age=0/);
  assert.equal((await request(recovered)).headers.get("location"), "/masuk");
  const recoveredAgain = { cookie: cookieFrom(await login("frasa baru yang panjang")) };
  await accountPost(accountPath, { action: "disable", username: "santri01" }, { user: pic });
  await accountPost("/keluar", {}, managedPic);
  assert.equal((await accountPost(accountPath, firstAccount, managedPic)).status, 403);
  assert.equal((await request(recoveredAgain)).headers.get("location"), "/masuk");
  assert.equal((await request(recoveredAgain, undefined, managedDownload)).headers.get("location"), "/masuk");
  assert.equal((await login("frasa baru yang panjang")).headers.get("location"), "/masuk?gagal=1");
  if (process.argv.includes("--capture")) {
    await captureView("ruang-santri-fixture", studentA);
    await captureView("ruang-pic-fixture", pic);
  }
  console.log("PASS: isolasi dua santri, draf dan revisi, riwayat versi, keputusan PIC per versi, serta pencabutan akses.");
  console.log("PASS: akun PIC, impor CSV atomik, sandi awal wajib diubah, sesi, reset PIC, dan akses akun terkelola.");
  console.log("PASS: siswa mengirim, PIC menyetujui, PDF kembali ke pengaju, dan pengiriman ulang tidak menimpa berkas.");
  console.log("PASS: snapshot identitas, balasan mitra privat, tanggal tutup dan konfirmasi PIC.");
} finally {
  await runtime.dispose();
}







