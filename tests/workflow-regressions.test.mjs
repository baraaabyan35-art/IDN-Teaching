import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";
import { Miniflare } from "miniflare";
import { PDFArray, PDFDocument, PDFName, PDFRawStream, PDFRef } from "pdf-lib";
import { readAccountFormResult } from "../lib/account-request.ts";

const serverUrl = new URL("../dist/server/", import.meta.url);
const root = fileURLToPath(serverUrl);
const config = JSON.parse(await readFile(new URL("wrangler.json", serverUrl), "utf8"));
const modules = (await readdir(root, { recursive: true, withFileTypes: true }))
  .filter((entry) => entry.isFile() && /\.[cm]?js$/.test(entry.name))
  .map((entry) => path.join(entry.parentPath, entry.name));
const main = fileURLToPath(new URL(config.main, serverUrl));
const moduleName = (filename) => path.relative(root, filename).replaceAll(path.sep, "/");

const pic = { id: "pic-regression", email: "pic@example.invalid" };
const picAccountId = "db-pic-regression";

function decodeStreamBytes(stream) {
  const bytes = stream.getContents();
  const filter = stream.dict.get(PDFName.of("Filter"));
  if (filter && filter.toString() === "/FlateDecode") {
    return inflateSync(bytes).toString("latin1");
  }
  return Buffer.from(bytes).toString("latin1");
}

function parseToUnicodeCMap(cmapText) {
  const map = new Map();
  for (const [, block] of cmapText.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const [, srcHex, dstHex] of block.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) {
      let str = "";
      for (let i = 0; i < dstHex.length; i += 4) {
        str += String.fromCharCode(parseInt(dstHex.slice(i, i + 4), 16));
      }
      map.set(srcHex.toUpperCase(), str);
    }
  }
  for (const [, block] of cmapText.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const line of block.split(/\r?\n/)) {
      const m = line.match(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/);
      if (m) {
        const start = parseInt(m[1], 16);
        const end = parseInt(m[2], 16);
        let dst = parseInt(m[3], 16);
        const width = m[1].length;
        for (let code = start; code <= end; code++, dst++) {
          map.set(code.toString(16).toUpperCase().padStart(width, "0"), String.fromCharCode(dst));
        }
      }
    }
  }
  return map;
}

async function extractPdfPages(pdfBytes) {
  const doc = await PDFDocument.load(pdfBytes);
  const pages = [];
  for (const page of doc.getPages()) {
    const fontMaps = new Map();
    const resources = page.node.Resources();
    const fonts = resources?.lookup(PDFName.of("Font"));
    if (fonts && typeof fonts.entries === "function") {
      for (const [fontName, fontRef] of fonts.entries()) {
        const fontDict = doc.context.lookup(fontRef);
        const toUnicodeRef = fontDict?.get?.(PDFName.of("ToUnicode"));
        if (toUnicodeRef) {
          const toUnicodeStream = doc.context.lookup(toUnicodeRef);
          if (toUnicodeStream instanceof PDFRawStream) {
            fontMaps.set(fontName.toString(), parseToUnicodeCMap(decodeStreamBytes(toUnicodeStream)));
          }
        }
      }
    }
    const contentsRef = page.node.Contents();
    const streamRefs = contentsRef instanceof PDFArray ? contentsRef.asArray() : [contentsRef];
    let combined = "";
    for (const ref of streamRefs) {
      const stream = ref instanceof PDFRef ? doc.context.lookup(ref) : ref;
      if (stream instanceof PDFRawStream) {
        combined += decodeStreamBytes(stream) + "\n";
      }
    }
    const events = [];
    let currentFont = null;
    let currentY = null;
    for (const line of combined.split(/\r?\n/)) {
      const fontMatch = line.match(/(\/\S+)\s+[\d.]+\s+Tf/);
      if (fontMatch) currentFont = fontMatch[1];
      const tmMatch = line.match(/([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+Tm/);
      if (tmMatch) currentY = Number(tmMatch[6]);
      for (const hm of line.matchAll(/<([0-9a-fA-F]+)>\s*Tj/g)) {
        const hex = hm[1].toUpperCase();
        const cmap = fontMaps.get(currentFont);
        let decoded = "";
        if (cmap) {
          for (let i = 0; i < hex.length; i += 4) {
            decoded += cmap.get(hex.slice(i, i + 4)) ?? "?";
          }
        }
        events.push({ text: decoded, y: currentY });
      }
    }
    pages.push({
      fullText: events.map((e) => e.text).join("\n"),
      events,
      rawContent: combined,
    });
  }
  return pages;
}

test("readAccountFormResult distinguishes CSRF origin mismatches from oversized streaming bodies", async () => {
  const form = new FormData();
  form.set("note", "x".repeat(5000));
  const encoded = new Request("https://portal.example/pengajuan/izin/aksi", { method: "POST", body: form });
  const contentType = encoded.headers.get("content-type");
  const bodyBytes = new Uint8Array(await encoded.arrayBuffer());

  // Cross-origin with oversized body MUST still be classified as CSRF
  const csrfReq = new Request("https://portal.example/pengajuan/izin/aksi", {
    method: "POST",
    headers: { origin: "https://evil.example", "content-type": contentType },
    body: bodyBytes,
  });
  assert.deepEqual(await readAccountFormResult(csrfReq, 1024), { ok: false, reason: "csrf" });

  // Missing origin MUST be classified as CSRF
  const noOriginReq = new Request("https://portal.example/pengajuan/izin/aksi", {
    method: "POST",
    headers: { "content-type": contentType },
    body: bodyBytes,
  });
  assert.deepEqual(await readAccountFormResult(noOriginReq, 1024), { ok: false, reason: "csrf" });

  // Same-origin streaming body without Content-Length exceeding maxBytes MUST be "too-large"
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(bodyBytes.subarray(0, 600));
      controller.enqueue(bodyBytes.subarray(600));
      controller.close();
    },
  });
  const chunkedReq = new Request("https://portal.example/pengajuan/izin/aksi", {
    method: "POST",
    headers: { origin: "https://portal.example", "content-type": contentType },
    body: stream,
    duplex: "half",
  });
  assert.deepEqual(await readAccountFormResult(chunkedReq, 1024), { ok: false, reason: "too-large" });
});

test("permit PDF layout, upload error vs CSRF boundary, and PIC search/stage partitioning", async () => {
  const fixtureEntry = "workflow-fixture.js";
  const runtime = new Miniflare({
    host: "127.0.0.1",
    workers: [{
      config: {
        name: "workflow-regressions",
        compatibilityDate: config.compatibility_date,
        compatibilityFlags: config.compatibility_flags,
        manifest: {
          mainModule: fixtureEntry,
          modulesRoot: root,
          modules: {
            ...Object.fromEntries(await Promise.all(modules.map(async (filename) => [
              moduleName(filename), { type: "esm", contents: await readFile(filename, "utf8") },
            ]))),
            [fixtureEntry]: {
              type: "esm",
              contents: `
                import app from ${JSON.stringify(`./${moduleName(main)}`)};
                export default {
                  async fetch(request, env, ctx) {
                    // Drain our multipart fixtures so early rejections cannot reset Miniflare's loopback socket.
                    if (request.headers.get("content-type")?.startsWith("multipart/form-data")) {
                      request = new Request(request, { body: await request.arrayBuffer() });
                    }
                    return app.fetch(request, env, ctx);
                  },
                };
              `,
            },
          },
        },
        env: {
          DB: { type: "d1", id: "workflow-regressions" },
          PILOT_PIC_USER_ID: { type: "text", value: pic.id },
          PILOT_PIC_ACCOUNT_ID: { type: "text", value: picAccountId },
          PILOT_LEGACY_EMAIL_LOGIN: { type: "text", value: "1" },
        },
      },
    }],
  });

  try {
    const origin = (await runtime.ready).origin;
    const db = await runtime.getD1Database("DB");
    const migrationDir = new URL("../drizzle/", import.meta.url);
    for (const name of (await readdir(migrationDir)).filter((n) => n.endsWith(".sql")).sort()) {
      const sqlText = await readFile(new URL(name, migrationDir), "utf8");
      for (const stmt of sqlText.split("--> statement-breakpoint").map((s) => s.trim()).filter(Boolean)) {
        await db.prepare(stmt).run();
      }
    }

    const picHeaders = {
      "oai-authenticated-user-id": pic.id,
      "oai-authenticated-user-email": pic.email,
    };

    async function postMultipart(route, fields, { headers = {}, reqOrigin = origin } = {}) {
      const form = new FormData();
      for (const [k, v] of Object.entries(fields)) {
        if (Array.isArray(v)) v.forEach((item) => form.append(k, item));
        else form.set(k, v);
      }
      const encoded = new Request(origin, { method: "POST", body: form });
      return runtime.dispatchFetch(origin + route, {
        method: "POST",
        headers: {
          origin: reqOrigin,
          "content-type": encoded.headers.get("content-type"),
          ...headers,
        },
        body: new Uint8Array(await encoded.arrayBuffer()),
        redirect: "manual",
      });
    }

    async function createStudentSession(username, name) {
      const imp = await postMultipart("/pengajuan/akun/aksi", { action: "create", username, name }, { headers: picHeaders });
      assert.equal(imp.status, 200);
      const tempPw = (await imp.text()).trim().split(/\r?\n/)[1].split(",")[1];
      const loginRes = await postMultipart("/masuk/aksi", { username, password: tempPw });
      const tempCookie = loginRes.headers.get("set-cookie").split(";")[0];
      const pwRes = await postMultipart("/atur-sandi/aksi", {
        password: "sandi panjang aman",
        confirmation: "sandi panjang aman",
      }, { headers: { cookie: tempCookie } });
      const cookie = pwRes.headers.get("set-cookie").split(";")[0];
      const row = await db.prepare("SELECT id FROM student_accounts WHERE username = ?").bind(username).first();
      return { id: row.id, headers: { cookie } };
    }

    const studentA = await createStudentSession("santri01", "Santri Satu");
    const studentB = await createStudentSession("santri02", "Santri Dua");

    // Seed 15 teachers so teacher table spans past page 2 onto page 3
    for (let i = 1; i <= 15; i++) {
      const tid = `teacher-${i}`;
      await db.prepare("INSERT INTO teaching_teachers (id, name, position, is_demo) VALUES (?, ?, ?, 0)")
        .bind(tid, `Guru Produktif Ke-${String(i).padStart(2, "0")} Dengan Nama Panjang`, i === 1 ? "Wali Kelas 10 RPL A" : "Guru Produktif Rekayasa Perangkat Lunak")
        .run();
      await db.prepare("INSERT INTO teaching_class_teachers (class_name, teacher_id) VALUES (?, ?)")
        .bind("10 RPL A", tid)
        .run();
    }

    const longStudents = Array.from({ length: 5 }, (_, idx) => ({
      id: `std-${idx + 1}`,
      name: `Muhammad Abdurrahman Al-Farabi Santoso Kusuma Wijaya Putra Nugroho Pratama Ramadhan Setyawan Hidayatullah Ke-${idx + 1} Yogyakarta`,
      className: "10 RPL A",
      nis: `202600${idx + 1}`,
      nisn: `009988770${idx + 1}`,
      status: "active",
    }));
    for (const s of longStudents) {
      await db.prepare("INSERT INTO student_directory (id, name, class_name, nis, nisn, status) VALUES (?, ?, ?, ?, ?, 'active')")
        .bind(s.id, s.name, s.className, s.nis, s.nisn)
        .run();
    }

    const minPdf = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF");
    const minPdfB64 = minPdf.toString("base64");
    const futureDay = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
    const pastDay = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);
    const subId = "11111111-1111-4111-8111-111111111111";

    const snapshot1 = {
      applicantName: "Kelompok Uji PDF",
      program: "mengajar-pertama",
      members: [longStudents[0].name],
      institution: "SMA Negeri 1 Unggulan Nusantara",
      activity: "Mengajar pemrograman web.",
      location: "Bogor",
      memberIds: [longStudents[0].id],
      memberDetails: [longStudents[0]],
    };
    await db.prepare(`INSERT INTO submissions (id, owner_id, applicant_name, applicant_email, institution, activity, status, program, members, location, member_ids, draft_version, approved_by, approved_at, letter_sequence)
      VALUES (?, ?, ?, 'santri01@example.invalid', ?, ?, 'approved_pending_google', 'mengajar-pertama', ?, 'Bogor', ?, 1, ?, '2026-12-01T00:00:00Z', 1)`)
      .bind(subId, studentA.id, snapshot1.applicantName, snapshot1.institution, snapshot1.activity, JSON.stringify(snapshot1.members), JSON.stringify(snapshot1.memberIds), pic.id)
      .run();
    await db.prepare("INSERT INTO submission_versions (submission_id, version, data) VALUES (?, 1, ?)")
      .bind(subId, JSON.stringify(snapshot1)).run();
    await db.prepare("INSERT INTO released_letters (submission_id, version, pdf_base64, released_by) VALUES (?, 1, ?, ?)")
      .bind(subId, minPdfB64, pic.id).run();
    await db.prepare("INSERT INTO activity_schedules (submission_id, version, school_reply, attachment_base64, attachment_type, start_date, end_date, confirmed_at, member_ids, is_demo) VALUES (?, 1, 'Sekolah setuju', ?, 'application/pdf', ?, ?, '2026-12-02T00:00:00Z', ?, 0)")
      .bind(subId, minPdfB64, futureDay, futureDay, JSON.stringify(snapshot1.memberIds)).run();

    // --- 1. Permit PDF Page-2 Signature Layout ---
    function assertPermitLayout(pages, label, expectedMinPages = 3) {
      assert.ok(pages.length >= expectedMinPages, `${label}: expected >= ${expectedMinPages} pages, got ${pages.length}`);
      // Page 1: Request letter + student table + closing, NO Penanggung Jawab signatures
      assert.match(pages[0].fullText, /PERMOHONAN IZIN KEASRAMAAN/);
      assert.match(pages[0].fullText, /Wassalamualaikum warahmatullahi wabarakatuh/);
      assert.doesNotMatch(pages[0].fullText, /Beny Fitriyanto, S\.S\./);
      assert.doesNotMatch(pages[0].fullText, /Hendra Rauzal S\.pd/);
      assert.doesNotMatch(pages[0].fullText, /Moh Alfani Syahri/);

      // Page 2: 3 Penanggung Jawab signatures at the top BEFORE Persetujuan Wali Kelas & Guru Produktif
      const p2 = pages[1];
      for (const signer of [
        "Kepala SMK IDN",
        "Koordinator Asrama",
        "Penanggung Jawab Program",
        "Beny Fitriyanto, S.S.",
        "Hendra Rauzal S.pd",
        "Moh Alfani Syahri",
      ]) {
        assert.ok(p2.fullText.includes(signer), `${label}: page 2 missing "${signer}"`);
      }
      const sigY = p2.events.find((e) => e.text.includes("Beny Fitriyanto"))?.y;
      const headingY = p2.events.find((e) => e.text.includes("Persetujuan Wali Kelas & Guru Produktif"))?.y;
      const teacherHeaderY = p2.events.find((e) => e.text === "Tanda Tangan")?.y;
      assert.ok(Number.isFinite(sigY) && Number.isFinite(headingY) && Number.isFinite(teacherHeaderY));
      assert.ok(sigY > headingY, `${label}: signatures (y=${sigY}) must be above Persetujuan heading (y=${headingY})`);
      assert.ok(headingY > teacherHeaderY, `${label}: Persetujuan heading (y=${headingY}) must be above teacher table header (y=${teacherHeaderY})`);
      assert.ok(
        p2.fullText.indexOf("Moh Alfani Syahri") < p2.fullText.indexOf("Persetujuan Wali Kelas & Guru Produktif"),
        `${label}: signature text must precede teacher heading in stream order`,
      );

      // Page 3+: Teacher continuation without duplicating Penanggung Jawab signatures
      for (let i = 2; i < pages.length; i++) {
        assert.match(pages[i].fullText, /Persetujuan Wali Kelas & Guru Produktif/);
        assert.doesNotMatch(pages[i].fullText, /Beny Fitriyanto, S\.S\./);
        assert.doesNotMatch(pages[i].fullText, /Hendra Rauzal S\.pd/);
        assert.doesNotMatch(pages[i].fullText, /Moh Alfani Syahri/);
      }
    }

    // 1A: 1 student + 15 teachers (spanning 3 pages)
    const pdf1Res = await runtime.dispatchFetch(`${origin}/pengajuan/izin/aksi?id=${subId}`, { headers: studentA.headers });
    assert.equal(pdf1Res.status, 200);
    assertPermitLayout(await extractPdfPages(new Uint8Array(await pdf1Res.arrayBuffer())), "1 student + 15 teachers", 3);

    // 1B: 5 students with very long Indonesian names + long institution + 15 teachers (Page 1 scaling + 3 pages)
    const longInst = "Sekolah Menengah Atas Islam Terpadu Harapan Bangsa Nusantara Cendekia Mandiri Kabupaten Bogor Provinsi Jawa Barat Republik Indonesia Raya";
    const snapshot5 = {
      ...snapshot1,
      institution: longInst,
      members: longStudents.map((s) => s.name),
      memberIds: longStudents.map((s) => s.id),
      memberDetails: longStudents,
    };
    await db.prepare("UPDATE submission_versions SET data = ? WHERE submission_id = ?").bind(JSON.stringify(snapshot5), subId).run();
    const pdf5Res = await runtime.dispatchFetch(`${origin}/pengajuan/izin/aksi?id=${subId}`, { headers: studentA.headers });
    assert.equal(pdf5Res.status, 200);
    const pages5 = await extractPdfPages(new Uint8Array(await pdf5Res.arrayBuffer()));
    assertPermitLayout(pages5, "5 long students + 15 teachers", 3);
    const scaleMatch = pages5[0].rawContent.match(/^(0\.\d+)\s+0\s+0\s+\1\s+[\d.]+\s+[\d.]+\s+cm$/m);
    assert.ok(scaleMatch, "5 long students must trigger page-1 scaleContent transform");
    assert.ok(Number(scaleMatch[1]) < 1 && Number(scaleMatch[1]) > 0.5);

    // 1C: Demo banner (is_demo = 1) + 5 long students -> Page 1 scaling + Page 2 signatures before teacher table
    await db.prepare("UPDATE activity_schedules SET is_demo = 1 WHERE submission_id = ?").bind(subId).run();
    const pdfDemoRes = await runtime.dispatchFetch(`${origin}/pengajuan/izin/aksi?id=${subId}`, { headers: studentA.headers });
    assert.equal(pdfDemoRes.status, 200);
    const pagesDemo = await extractPdfPages(new Uint8Array(await pdfDemoRes.arrayBuffer()));
    assertPermitLayout(pagesDemo, "5 long students + demo", 2);
    assert.match(pagesDemo[0].fullText, /SIMULASI/);
    await db.prepare("UPDATE activity_schedules SET is_demo = 0 WHERE submission_id = ?").bind(subId).run();

    // --- 2. Upload Error vs CSRF Boundary ---
    const secretReply = "RAHASIA_BALASAN_MITRA_999";
    const secretNote = "RAHASIA_CATATAN_IZIN_888";
    const secretMatUrl = "https://rahasia.example.invalid/materi";
    const secretDocUrl = "https://rahasia.example.invalid/dok";

    const oversized1100KB = new File([minPdf, new Uint8Array(1_100_000 - minPdf.length)], "over1mb.pdf", { type: "application/pdf" });
    const oversized750KB = new File([minPdf, new Uint8Array(750_000 - minPdf.length)], "part750kb.pdf", { type: "application/pdf" });

    // Cross-origin POST -> 400 (even when body is oversized)
    assert.equal((await postMultipart(`/pengajuan/jadwal/aksi?id=${subId}&flow=jadwal`, {
      id: subId, action: "reply", schoolReply: secretReply, attachment: oversized1100KB,
    }, { headers: studentA.headers, reqOrigin: "https://evil.example" })).status, 400);

    assert.equal((await postMultipart(`/pengajuan/izin/aksi?id=${subId}&flow=upload`, {
      id: subId, action: "upload", revision: "0", note: secretNote, attachment: oversized750KB, replyPhoto: oversized750KB,
    }, { headers: studentA.headers, reqOrigin: "https://evil.example" })).status, 400);

    // Other student's oversized upload -> 404 (ownership boundary preserved)
    assert.equal((await postMultipart(`/pengajuan/jadwal/aksi?id=${subId}&flow=jadwal`, {
      id: subId, action: "reply", schoolReply: secretReply, attachment: oversized1100KB,
    }, { headers: studentB.headers })).status, 404);
    assert.equal((await postMultipart(`/pengajuan/izin/aksi?id=${subId}&flow=upload`, {
      id: subId, action: "upload", revision: "0", note: secretNote, attachment: oversized750KB, replyPhoto: oversized750KB,
    }, { headers: studentB.headers })).status, 404);

    // Authenticated same-origin oversized multipart on /pengajuan/jadwal/aksi (>1 MB) -> 303 invalid-reply
    for (const fileSize of [1_048_577, 1_100_000]) {
      const f = new File([minPdf, new Uint8Array(fileSize - minPdf.length)], "big.pdf", { type: "application/pdf" });
      const res = await postMultipart(`/pengajuan/jadwal/aksi?id=${subId}&flow=jadwal`, {
        id: subId, action: "reply", schoolReply: secretReply, attachment: f,
      }, { headers: studentA.headers });
      assert.equal(res.status, 303);
      const loc = res.headers.get("location") ?? "";
      const parsed = new URL(loc, origin);
      assert.equal(parsed.pathname, "/pengajuan");
      assert.equal(parsed.searchParams.get("jadwal"), subId);
      assert.equal(parsed.searchParams.get("jadwalResult"), "invalid-reply");
      assert.doesNotMatch(loc, /RAHASIA_BALASAN/);
    }

    // Authenticated same-origin oversized multipart on /pengajuan/izin/aksi?flow=upload (>1.4 MB) -> 303 invalid-total
    for (const [aSize, bSize] of [[700_300, 700_300], [800_000, 800_000]]) {
      const fileA = new File([minPdf, new Uint8Array(aSize - minPdf.length)], "scan.pdf", { type: "application/pdf" });
      const fileB = new File([minPdf, new Uint8Array(bSize - minPdf.length)], "reply.pdf", { type: "application/pdf" });
      const res = await postMultipart(`/pengajuan/izin/aksi?id=${subId}&flow=upload`, {
        id: subId, action: "upload", revision: "0", note: secretNote, attachment: fileA, replyPhoto: fileB,
      }, { headers: studentA.headers });
      assert.equal(res.status, 303);
      const loc = res.headers.get("location") ?? "";
      const parsed = new URL(loc, origin);
      assert.equal(parsed.pathname, "/pengajuan");
      assert.equal(parsed.searchParams.get("izin"), subId);
      assert.equal(parsed.searchParams.get("izinResult"), "invalid-total");
      assert.doesNotMatch(loc, /RAHASIA_CATATAN/);
    }

    // Authenticated same-origin oversized multipart on /pengajuan/izin/aksi?flow=report -> 303 invalid-report-file, no URL/note leakage
    await db.prepare("INSERT INTO teaching_permits (submission_id, version, teacher_plan, revision, status, scan_base64, scan_type, reply_photo_base64, reply_photo_type) VALUES (?, 1, ?, 1, 'approved', ?, 'application/pdf', ?, 'application/pdf')")
      .bind(subId, JSON.stringify({ classes: ["10 RPL A"], teachers: [{ id: "teacher-1", name: "Mr A", position: "Wali", classes: ["10 RPL A"] }] }), minPdfB64, minPdfB64).run();
    await db.prepare("UPDATE activity_schedules SET start_date = ?, end_date = ? WHERE submission_id = ?").bind(pastDay, pastDay, subId).run();

    for (const matSize of [1_048_577, 1_500_000]) {
      const matFile = new File([minPdf, new Uint8Array(matSize - minPdf.length)], "materi.pdf", { type: "application/pdf" });
      const res = await postMultipart(`/pengajuan/izin/aksi?id=${subId}&flow=report`, {
        id: subId, action: "report", materialUrl: secretMatUrl, documentationUrl: secretDocUrl, note: secretNote, materialPdf: matFile,
      }, { headers: studentA.headers });
      assert.equal(res.status, 303);
      const loc = res.headers.get("location") ?? "";
      const parsed = new URL(loc, origin);
      assert.equal(parsed.pathname, "/pengajuan");
      assert.equal(parsed.searchParams.get("izin"), subId);
      assert.equal(parsed.searchParams.get("izinResult"), "invalid-report-file");
      assert.doesNotMatch(loc, /rahasia\.example|RAHASIA_CATATAN/);
    }

    // --- 3. PIC Queue Search Wildcard Escaping & 12-Stage Filter Partitioning ---
    await db.prepare("DELETE FROM teaching_permits WHERE submission_id = ?").bind(subId).run();
    await db.prepare("DELETE FROM activity_schedules WHERE submission_id = ?").bind(subId).run();
    await db.prepare("DELETE FROM released_letters WHERE submission_id = ?").bind(subId).run();
    await db.prepare("DELETE FROM submission_versions WHERE submission_id = ?").bind(subId).run();
    await db.prepare("DELETE FROM submissions WHERE id = ?").bind(subId).run();

    const rows = [
      { id: "20000000-0000-4000-8000-000000000000", status: "draft", program: "visit", inst: "Draft % _ \\ Sekolah", name: "Kelompok Draft", loc: "Depok", stage: null },
      { id: "20000000-0000-4000-8000-000000000001", status: "submitted", program: "visit", inst: "Sekolah 100% Mantap", name: "Kelompok A", loc: "Bogor", stage: "submitted" },
      { id: "20000000-0000-4000-8000-000000000002", status: "revision_requested", program: "mengajar-pertama", inst: "Sekolah_Garis_Bawah", name: "Kelompok B", loc: "Bekasi", stage: "revision_requested" },
      { id: "20000000-0000-4000-8000-000000000003", status: "approved_pending_google", program: "visit", inst: "Sekolah Backslash\\Test", name: "Kelompok C", loc: "Jakarta", stage: "letter_pending" },
      { id: "20000000-0000-4000-8000-000000000004", status: "approved_pending_google", program: "mengajar-pertama", inst: "Tahap Awaiting Reply", name: "Kelompok D", loc: "Tangerang", stage: "awaiting_reply" },
      { id: "20000000-0000-4000-8000-000000000005", status: "approved_pending_google", program: "mengajar-pertama", inst: "Tahap Reply Received", name: "Kelompok E", loc: "Bandung", stage: "reply_received" },
      { id: "20000000-0000-4000-8000-000000000006", status: "approved_pending_google", program: "mengajar-pertama", inst: "Tahap Schedule Pending", name: "Kelompok F", loc: "Cibubur", stage: "schedule_pending" },
      { id: "20000000-0000-4000-8000-000000000007", status: "approved_pending_google", program: "visit", inst: "Tahap Visit Scheduled", name: "Kelompok G", loc: "Sentul", stage: "visit_scheduled" },
      { id: "20000000-0000-4000-8000-000000000008", status: "approved_pending_google", program: "mengajar-pertama", inst: "Tahap Permit Needed None", name: "Kelompok H", loc: "Cileungsi", stage: "permit_needed" },
      { id: "20000000-0000-4000-8000-000000000009", status: "approved_pending_google", program: "mengajar-lanjutan", inst: "Tahap Permit Needed Revise", name: "Kelompok I", loc: "Jonggol", stage: "permit_needed" },
      { id: "20000000-0000-4000-8000-000000000010", status: "approved_pending_google", program: "mengajar-pertama", inst: "Tahap Permit Review", name: "Kelompok J", loc: "Karawang", stage: "permit_review" },
      { id: "20000000-0000-4000-8000-000000000011", status: "approved_pending_google", program: "mengajar-pertama", inst: "Tahap Permit Approved", name: "Kelompok K", loc: "Purwakarta", stage: "permit_approved" },
      { id: "20000000-0000-4000-8000-000000000012", status: "approved_pending_google", program: "mengajar-pertama", inst: "Tahap Reported", name: "Kelompok L", loc: "Sukabumi", stage: "reported" },
    ];

    const tPlan = JSON.stringify({ classes: ["10 RPL A"], teachers: [{ id: "teacher-1", name: "Mr A", position: "Wali", classes: ["10 RPL A"] }] });
    let seq = 10;
    for (const row of rows) {
      await db.prepare(`INSERT INTO submissions (id, owner_id, applicant_name, applicant_email, institution, activity, status, program, members, location, member_ids, draft_version)
        VALUES (?, ?, ?, 'santri01@example.invalid', ?, 'Kegiatan uji', ?, ?, '["Santri"]', ?, '["std-1"]', 1)`)
        .bind(row.id, studentA.id, row.name, row.inst, row.status, row.program, row.loc).run();
      if (row.status !== "draft") {
        await db.prepare("INSERT INTO submission_versions (submission_id, version, data) VALUES (?, 1, ?)")
          .bind(row.id, JSON.stringify({ applicantName: row.name, program: row.program, members: ["Santri"], institution: row.inst, activity: "Kegiatan uji", location: row.loc })).run();
      }
      if (row.status === "approved_pending_google" && row.stage !== "letter_pending") {
        await db.prepare("UPDATE submissions SET letter_sequence = ?, approved_at = '2026-12-01T00:00:00Z', approved_by = ? WHERE id = ?")
          .bind(seq++, pic.id, row.id).run();
        await db.prepare("INSERT INTO released_letters (submission_id, version, pdf_base64, released_by) VALUES (?, 1, ?, ?)")
          .bind(row.id, minPdfB64, pic.id).run();
      }
    }
    await db.prepare("INSERT INTO activity_schedules (submission_id, version, school_reply, member_ids, is_demo) VALUES (?, 1, 'Balasan', '[\"std-1\"]', 0)")
      .bind("20000000-0000-4000-8000-000000000005").run();
    await db.prepare("INSERT INTO activity_schedules (submission_id, version, school_reply, start_date, end_date, member_ids, is_demo) VALUES (?, 1, 'Balasan', ?, ?, '[\"std-1\"]', 0)")
      .bind("20000000-0000-4000-8000-000000000006", futureDay, futureDay).run();
    for (const id of [
      "20000000-0000-4000-8000-000000000007",
      "20000000-0000-4000-8000-000000000008",
      "20000000-0000-4000-8000-000000000009",
      "20000000-0000-4000-8000-000000000010",
      "20000000-0000-4000-8000-000000000011",
      "20000000-0000-4000-8000-000000000012",
    ]) {
      await db.prepare("INSERT INTO activity_schedules (submission_id, version, school_reply, attachment_base64, attachment_type, start_date, end_date, confirmed_at, member_ids, is_demo) VALUES (?, 1, 'Balasan', ?, 'application/pdf', ?, ?, '2026-12-02T00:00:00Z', '[\"std-1\"]', 0)")
        .bind(id, minPdfB64, futureDay, futureDay).run();
    }
    await db.prepare("INSERT INTO teaching_permits (submission_id, version, teacher_plan, revision, status, scan_base64, scan_type, reply_photo_base64, reply_photo_type) VALUES (?, 1, ?, 1, 'revision_required', ?, 'application/pdf', ?, 'application/pdf')")
      .bind("20000000-0000-4000-8000-000000000009", tPlan, minPdfB64, minPdfB64).run();
    await db.prepare("INSERT INTO teaching_permits (submission_id, version, teacher_plan, revision, status, scan_base64, scan_type, reply_photo_base64, reply_photo_type) VALUES (?, 1, ?, 1, 'submitted', ?, 'application/pdf', ?, 'application/pdf')")
      .bind("20000000-0000-4000-8000-000000000010", tPlan, minPdfB64, minPdfB64).run();
    await db.prepare("INSERT INTO teaching_permits (submission_id, version, teacher_plan, revision, status, scan_base64, scan_type, reply_photo_base64, reply_photo_type) VALUES (?, 1, ?, 1, 'approved', ?, 'application/pdf', ?, 'application/pdf')")
      .bind("20000000-0000-4000-8000-000000000011", tPlan, minPdfB64, minPdfB64).run();
    await db.prepare("INSERT INTO teaching_permits (submission_id, version, teacher_plan, revision, status, scan_base64, scan_type, reply_photo_base64, reply_photo_type) VALUES (?, 1, ?, 1, 'approved', ?, 'application/pdf', ?, 'application/pdf')")
      .bind("20000000-0000-4000-8000-000000000012", tPlan, minPdfB64, minPdfB64).run();
    await db.prepare("INSERT INTO teaching_reports (submission_id, version, material_url, documentation_url, sent_at) VALUES (?, 1, 'https://example.invalid/m', 'https://example.invalid/d', '2026-12-03T00:00:00Z')")
      .bind("20000000-0000-4000-8000-000000000012").run();

    const reviewIdsOf = (html) => [...html.matchAll(/href="\/pengajuan\?review=([0-9a-f-]{36})/g)].map((m) => m[1]);

    // Wildcard escaping: %, _, \ must NOT match arbitrary rows or drafts
    for (const [qVal, expectedId] of [
      ["%", "20000000-0000-4000-8000-000000000001"],
      ["_", "20000000-0000-4000-8000-000000000002"],
      ["\\", "20000000-0000-4000-8000-000000000003"],
    ]) {
      const res = await runtime.dispatchFetch(`${origin}/pengajuan?q=${encodeURIComponent(qVal)}`, { headers: picHeaders });
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.deepEqual(reviewIdsOf(html), [expectedId], `q=${JSON.stringify(qVal)} must match only literal row`);
    }

    // 12-stage partitioning: semua = all 12 non-draft rows; 11 specific stages = disjoint exact partition
    const nonDraftRows = rows.filter((r) => r.status !== "draft");
    const semuaRes = await runtime.dispatchFetch(`${origin}/pengajuan?tahap=semua`, { headers: picHeaders });
    assert.equal(semuaRes.status, 200);
    const semuaIds = new Set(reviewIdsOf(await semuaRes.text()));
    assert.equal(semuaIds.size, nonDraftRows.length);
    assert.ok(!semuaIds.has("20000000-0000-4000-8000-000000000000"), "PIC queue must never include drafts");

    const stageIdsSeen = new Set();
    const stages = [
      "submitted",
      "revision_requested",
      "letter_pending",
      "awaiting_reply",
      "reply_received",
      "schedule_pending",
      "visit_scheduled",
      "permit_needed",
      "permit_review",
      "permit_approved",
      "reported",
    ];
    for (const stage of stages) {
      const res = await runtime.dispatchFetch(`${origin}/pengajuan?tahap=${stage}`, { headers: picHeaders });
      assert.equal(res.status, 200);
      const ids = reviewIdsOf(await res.text());
      const expected = nonDraftRows.filter((r) => r.stage === stage).map((r) => r.id).sort();
      assert.deepEqual([...ids].sort(), expected, `tahap=${stage} must match exact stage partition`);
      for (const id of ids) {
        assert.ok(!stageIdsSeen.has(id), `row ${id} appeared in multiple stages`);
        stageIdsSeen.add(id);
      }
    }
    assert.deepEqual([...stageIdsSeen].sort(), nonDraftRows.map((r) => r.id).sort(), "11 stages must partition all non-draft rows with zero lost rows");
  } finally {
    await runtime.dispose();
  }
});
