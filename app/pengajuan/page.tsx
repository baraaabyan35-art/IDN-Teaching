import { env } from "cloudflare:workers";
import { and, count, desc, eq, isNotNull, ne, sql } from "drizzle-orm";
import { ArrowLeft, ArrowRight, Building2, CalendarDays, Check, ClipboardList, Download, FileText, Laptop, MessageCircle, Plus, School, UserRound, Users } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db";
import { neonDb, neonSubmissionReads } from "@/db/neon";
import { auditEvents, submissions, submissionVersions, type GroupSnapshot } from "@/db/schema";
import { programs } from "@/lib/pilot";
import { demoStudentId } from "@/lib/demo-student";
import { getStudentActivityStatuses, listPortalSchedules, readActivityDate, type PortalSchedule } from "@/lib/activity-schedule";
import { getPickerRoster } from "@/lib/portal-data";
import { needsTeachingPermit } from "@/lib/teaching-permit";
import { chatGPTSignOutPath } from "../chatgpt-auth";
import { requireWorkspaceUser } from "../workspace-auth";
import { LetterPreview } from "./letter-preview";
import { readApprovedLetter } from "./surat/approved-letter";
import { readLetterIssuance } from "./surat/issue-letter";
import { listReleasedVersions } from "./surat/released-pdf";
import { QueueNav, labels, stageLabels, type OperationalStage, type SubmissionStatus } from "./queue-nav";
import { draftOwner, editableOwner } from "./access";
import { decide, manageStudentAccess, sendDraft } from "./actions";
import AccountManagement from "./akun/account-management";
import { GroupForm } from "./group-form";
import { CalendarView, PicSchedule, StudentData, StudentSchedule } from "./portal-panels";
import { GoogleConnection } from "./google-connection";
import { PendingForm, SubmitButton } from "./submit-button";
import { loadPermitCase } from "./izin/permit-case";
import { PermitLink, PermitPanel, permitFeedbackMessages } from "./izin/permit-panel";
import "./workspace.css";

export const dynamic = "force-dynamic";

const messages = {
  "draft-saved": "Draf tersimpan. Periksa pratinjau sebelum mengirim.",
  stale: "Draf sudah berubah atau dikirim. Buka versi terbaru dari daftar.",
  registered: "Akses akun santri aktif.",
  revoked: "Akses akun santri dicabut.",
  inactive: "Email ini tidak memiliki akses aktif.",
  invalid: "Periksa kembali isian formulir.",
  note: "Isi alasan sebelum meminta revisi.",
  submitted: "Pengajuan masuk antrean PIC. Hasil review akan muncul di daftar pengajuanmu.",
  reviewed: "Keputusan PIC berhasil disimpan.",
  closed: "Pengajuan ini sudah diproses atau tidak tersedia.",
};

const picViews = {
  pengajuan: { label: "Pengajuan", icon: ClipboardList },
  siswa: { label: "Data siswa", icon: Users },
  akun: { label: "Data akun", icon: UserRound },
  kalender: { label: "Kalender", icon: CalendarDays },
};

const programIcons = {
  visit: Building2,
  "mengajar-pertama": School,
  "mengajar-lanjutan": Laptop,
};

const programMeta: Record<keyof typeof programs, { limit: string; description: string }> = {
  visit: {
    limit: "Maks. 2 santri",
    description: "Kunjungan belajar ke instansi atau industri mitra. Selesai setelah jadwal dikonfirmasi PIC.",
  },
  "mengajar-pertama": {
    limit: "Maks. 5 santri",
    description: "Mengajar perdana di sekolah mitra. Memerlukan surat izin dan laporan setelah mengajar.",
  },
  "mengajar-lanjutan": {
    limit: "Maks. 5 santri",
    description: "Mengajar lanjutan untuk kelompok berpengalaman. Memerlukan surat izin dan laporan.",
  },
};

const scheduleMessages = {
  invalid: "Periksa tanggal dan alasan yang diisi.",
  "invalid-reply": "Catat balasan mitra atau unggah lampiran PDF, JPG, atau PNG maksimal 1 MB.",
  "invalid-note": "Tulis catatan maksimal 500 karakter.",
  unavailable: "Perubahan belum tersimpan. Periksa jadwal terbaru dan coba lagi.",
  "invalid-dates": "Pilih tanggal mulai hari ini atau sesudahnya. Tanggal selesai harus sama dengan atau setelah tanggal mulai.",
  "blocked-dates": "Rentang ini mencakup tanggal yang ditutup PIC. Pilih tanggal lain.",
  "busy-dates": "Anggota kelompok punya jadwal lain pada rentang ini. Pilih tanggal lain.",
  "reply-saved": "Balasan mitra tersimpan. Sekarang kamu bisa memilih tanggal.",
  proposed: "Usulan tanggal dikirim ke PIC.",
  confirmed: "Jadwal kegiatan dikonfirmasi.",
  blocked: "Rentang tanggal ditutup.",
  unblocked: "Rentang tanggal tersedia kembali.",
};

export default async function Pengajuan({ searchParams }: {
  searchParams: Promise<{ result?: string; draft?: string; edit?: string; review?: string; surat?: string; status?: string;
    page?: string; akun?: string; google?: string; delivery?: string; view?: string; program?: string;
    q?: string; tahap?: string; month?: string; jadwal?: string; jadwalResult?: string; baru?: string; mulai?: string; selesai?: string;
    izin?: string; izinResult?: string }>;
}) {
  const { result, draft: draftId, edit, review, surat, status, page, akun, google, delivery, view,
    program, q, tahap, month, jadwal, jadwalResult, baru, mulai, selesai, izin, izinResult } = await searchParams;
  const selectedProgram = typeof program === "string" && Object.hasOwn(programs, program) ? program : "";
  const user = await requireWorkspaceUser(selectedProgram || undefined);
  const isPic = user.role === "pic";
  if (user.role === "inactive") {
    return <main className="content"><h1>Akses belum terdaftar</h1>
      <p>Hubungi PIC IDN Teaching untuk mengaktifkan aksesmu.</p>
      <PicContact />
      <a className="logout" href={chatGPTSignOutPath("/")} target="_top">Keluar</a>
    </main>;
  }
  const picView = isPic && typeof view === "string" && Object.hasOwn(picViews, view)
    ? view as keyof typeof picViews : akun && isPic ? "akun" : "pengajuan";
  if (surat !== undefined) {
    if (typeof surat !== "string") notFound();
    const approved = await readApprovedLetter(surat, user);
    if (!approved) notFound();
    const [versions, issuance] = await Promise.all([
      listReleasedVersions([surat]),
      isPic ? readLetterIssuance(surat, approved.version) : null,
    ]);
    return <LetterPreview id={surat} group={approved.data} approvedAt={approved.approvedAt} approvalNote={approved.approvalNote}
      letterSequence={approved.letterSequence} isPic={isPic}
      released={versions.get(surat) === approved.version}
      demo={approved.ownerId === demoStudentId} delivery={delivery} issuance={issuance} />;
  }
  const permitCase = typeof izin === "string" ? await loadPermitCase(izin, user) : undefined;
  if (izin !== undefined && !permitCase) notFound();
  if (permitCase) return <div className="shell workspace">
    <header className="topbar">
      <a className="skip-link" href="#content">Lewati ke isi</a>
      <Link className="brand" href="/" prefetch={false}><Image src="/idn-logo.png" width={40} height={40} alt="IDN" unoptimized /> Teaching</Link>
      <a className="logout" href="/pengajuan">Daftar pengajuan</a>
    </header>
    <main className="content" id="content"><PermitPanel context={permitCase} isPic={isPic}
      result={typeof izinResult === "string" ? izinResult : undefined} /></main>
  </div>;
  const scheduleCase = !isPic && typeof jadwal === "string" ? await readApprovedLetter(jadwal, user) : undefined;
  if (!isPic && jadwal && !scheduleCase) notFound();
  const connection = neonDb();
  const pg = connection && neonSubmissionReads(connection, isPic, user.userId);
  const filter = isPic
    ? and(isNotNull(submissions.ownerId), ne(submissions.status, "draft"))
    : eq(submissions.ownerId, user.userId);
  const selectedStatus = typeof status === "string" && Object.hasOwn(labels, status) && !(isPic && status === "draft")
    ? status as SubmissionStatus : null;
  const search = isPic && picView === "pengajuan" && typeof q === "string" ? q.trim().slice(0, 100) : "";
  const selectedStage: OperationalStage = isPic && picView === "pengajuan" && typeof tahap === "string" && Object.hasOwn(stageLabels, tahap)
    ? tahap as OperationalStage : "semua";
  const searchPattern = search ? `%${search.replace(/[\\%_]/g, "\\$&")}%` : "";
  const searchCondition = searchPattern
    ? sql`(${submissions.institution} LIKE ${searchPattern} ESCAPE '\\' OR ${submissions.applicantName} LIKE ${searchPattern} ESCAPE '\\' OR COALESCE(${submissions.location}, '') LIKE ${searchPattern} ESCAPE '\\')`
    : undefined;
  const queryFilter = and(filter, searchCondition, d1StageCondition(selectedStage));
  const statusCounts = picView !== "pengajuan" ? [] : pg ? await pg.counts(search, selectedStage)
    : await getDb().select({ status: submissions.status, total: count() })
      .from(submissions).where(queryFilter).groupBy(submissions.status);
  const counts = new Map(statusCounts.map(({ status, total }) => [status, total]));
  const total = selectedStatus ? counts.get(selectedStatus) ?? 0
    : statusCounts.reduce((sum, item) => sum + item.total, 0);
  const pageSize = 12;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const pageNumber = typeof page === "string" && /^[1-9]\d{0,8}$/.test(page)
    ? Math.min(pageCount, Number(page)) : 1;
  const offset = (pageNumber - 1) * pageSize;
  const rows = picView !== "pengajuan" ? [] : pg ? await pg.queue(selectedStatus, pageSize, offset, search, selectedStage) : await getDb().select().from(submissions)
    .where(and(queryFilter, selectedStatus ? eq(submissions.status, selectedStatus) : undefined))
    .orderBy(desc(submissions.createdAt), desc(submissions.id))
    .limit(pageSize).offset(offset);
  const draft = !isPic && typeof draftId === "string" && draftId.length === 36
    ? pg ? await pg.draft(draftId, edit === "1") : (await getDb().select().from(submissions).where(edit === "1"
      ? editableOwner(draftId, user.userId) : draftOwner(draftId, user.userId)).limit(1))[0]
    : undefined;
  const reviewRow = isPic && picView === "pengajuan" && typeof review === "string" && review.length === 36
    ? pg ? await pg.review(review) : (await getDb().select().from(submissions).where(and(eq(submissions.id, review), filter)).limit(1))[0]
    : undefined;
  const choosing = !isPic && baru === "1" && !draft && !selectedProgram && !scheduleCase;
  const focused = Boolean(choosing || (!isPic && (draft || selectedProgram || scheduleCase)) || reviewRow);
  const eligibleIds = new Set(rows.filter((row) => row.status === "approved_pending_google").map((row) => row.id));
  if (reviewRow?.status === "approved_pending_google") eligibleIds.add(reviewRow.id);
  if (scheduleCase && typeof jadwal === "string") eligibleIds.add(jadwal);
  const releasedVersions = await listReleasedVersions([...eligibleIds]);
  const schedules = new Map((await listPortalSchedules([...releasedVersions.keys()])).map((schedule) => [schedule.id, schedule]));
  if (scheduleCase && typeof jadwal === "string" && releasedVersions.get(jadwal) !== scheduleCase.version) notFound();
  const reviewPermit = reviewRow?.status === "approved_pending_google" && needsTeachingPermit(reviewRow.program)
    ? await loadPermitCase(reviewRow.id, user) : undefined;
  const reviewIzinResult = typeof izinResult === "string" ? izinResult : undefined;
  const reviewIzinError = reviewIzinResult === "stale" || Boolean(reviewIzinResult?.startsWith("invalid-"));
  const reviewIzinApplied = Boolean(
    reviewPermit && (
      (reviewIzinResult === "approved" && reviewPermit.permit?.status === "approved") ||
      (reviewIzinResult === "revised" && reviewPermit.permit?.status === "revision_required")
    ),
  );
  const reviewIzinFeedback = reviewIzinResult && (reviewIzinError || reviewIzinApplied) && Object.hasOwn(permitFeedbackMessages, reviewIzinResult)
    ? permitFeedbackMessages[reviewIzinResult as keyof typeof permitFeedbackMessages] : null;
  const [versions, decisions] = reviewRow ? pg ? await pg.history(reviewRow.id) : await Promise.all([
    getDb().select().from(submissionVersions).where(eq(submissionVersions.submissionId, reviewRow.id))
      .orderBy(desc(submissionVersions.version)),
    getDb().select().from(auditEvents).where(and(eq(auditEvents.submissionId, reviewRow.id), ne(auditEvents.action, "submitted")))
      .orderBy(desc(auditEvents.id)),
  ]) : [[], []];
  const message = result && Object.hasOwn(messages, result) ? messages[result as keyof typeof messages] : null;
  const inStudentForm = Boolean(!isPic && (draft || selectedProgram || (user.role === "legacy" && !focused)));
  const formAlert = inStudentForm && (result === "invalid" || result === "stale") ? message : null;
  const scheduleFeedback = typeof jadwalResult === "string" && Object.hasOwn(scheduleMessages, jadwalResult)
    ? scheduleMessages[jadwalResult as keyof typeof scheduleMessages] : null;
  const scheduleError = ["invalid", "invalid-reply", "invalid-note", "invalid-dates", "blocked-dates", "busy-dates", "unavailable"].includes(jadwalResult ?? "");
  const [pickerRoster, activityStatuses] = user.role === "student" && (selectedProgram || (draft && edit === "1"))
    ? await Promise.all([getPickerRoster(user.userId), getStudentActivityStatuses()]) : [[], new Map<string, string>()];
  const roster = pickerRoster.map((student) => ({ ...student, status: activityStatuses.get(student.id) ?? "Tersedia" }));

  return (
    <div className="shell workspace">
      <header className="topbar">
        <a className="skip-link" href="#content">Lewati ke isi</a>
        <Link className="brand" href="/" prefetch={false}><Image src="/idn-logo.png" width={40} height={40} alt="IDN" unoptimized /> Teaching</Link>
        {user.session
          ? <form method="post" action="/keluar"><button className="logout">Keluar</button></form>
          : <a className="logout" href={chatGPTSignOutPath("/")} target="_top">Keluar</a>}
      </header>
      {isPic && <nav className="pic-nav" aria-label="Ruang PIC">
        <div>
          {Object.entries(picViews).map(([key, { label, icon: Icon }]) => (
            <a href={key === "pengajuan" ? "/pengajuan" : `/pengajuan?view=${key}`}
              key={key} aria-current={picView === key ? "page" : undefined}>
              <Icon size={19} aria-hidden="true" /> {label}
            </a>
          ))}
        </div>
      </nav>}
      <main className={reviewRow ? "content pic-review-content" : focused ? "content task-content" : "content"} id="content">
        {picView !== "pengajuan" ? (
          <>
            <div className="workspace-page-heading"><h1>{picViews[picView].label}</h1></div>
            {picView === "akun" && <AccountManagement result={akun} />}
            {picView === "siswa" && <StudentData query={q} />}
            {picView === "kalender" && <CalendarView month={month} feedback={scheduleFeedback} />}
          </>
        ) : <>
        {focused ? <a href="/pengajuan#daftar" className="task-back"><ArrowLeft size={18} aria-hidden="true" /> Daftar pengajuan</a> :
        <section className="workspace-intro" aria-labelledby="workspace-title">
          <div>
            <h1 id="workspace-title">{isPic ? "Antrean pengajuan" : "Pengajuan kegiatan"}</h1>
            <p>{isPic ? "Tinjau pengajuan, konfirmasi jadwal, dan periksa surat izin." : "Pantau status pengajuan kelompokmu di sini."}</p>
          </div>
          {!isPic && <a className="primary workspace-new" href="/pengajuan?baru=1"><Plus size={18} aria-hidden="true" /> Ajukan kegiatan</a>}
        </section>}
        {message && !formAlert && <p className="feedback" role="status">{message}</p>}
        {choosing && <section className="task-panel program-picker" id="pilih-program" aria-labelledby="judul-pilih-program">
          <div className="task-heading"><h1 id="judul-pilih-program">Pilih kegiatan</h1><p>Pilih program yang sesuai dengan rencana kegiatan kelompokmu.</p></div>
          <ul>
            {Object.entries(programs).map(([key, label]) => {
              const Icon = programIcons[key as keyof typeof programIcons];
              const meta = programMeta[key as keyof typeof programs];
              return <li key={key}><a href={`/pengajuan?program=${key}#formulir`}
                aria-current={selectedProgram === key ? "true" : undefined}>
                <span className="workspace-icon"><Icon size={21} aria-hidden="true" /></span>
                <span className="program-copy">
                  <span className="program-title-row">
                    <strong>{label}</strong>
                    <span className="program-limit">{meta.limit}</span>
                  </span>
                  <span className="program-desc">{meta.description}</span>
                </span>
                <ArrowRight size={18} aria-hidden="true" />
              </a></li>;
            })}
          </ul>
        </section>}
        {!isPic && (draft && edit !== "1" ? (
          <section className="task-panel" id="formulir">
            <div className="task-heading"><TaskSteps current={2} /><h1>Pratinjau pengajuan</h1><p>Periksa tujuan dan nama anggota sebelum mengirim ke PIC.</p></div>
            <div className="submission-form task-form">
              {formAlert && <p className="form-alert" role="alert">{formAlert}</p>}
              <GroupDetails row={draft} />
              <PendingForm action={sendDraft} className="actions">
                <input type="hidden" name="draftId" value={draft.id} />
                <input type="hidden" name="draftVersion" value={draft.draftVersion} />
                <a className="secondary" href={`/pengajuan?draft=${draft.id}&edit=1`}>Edit draf</a>
                <SubmitButton pendingLabel="Mengirim…">Kirim ke PIC</SubmitButton>
              </PendingForm>
            </div>
          </section>
        ) : (draft || selectedProgram || (user.role === "legacy" && !focused)) && (
          <section className="task-panel" id="formulir">
            <div className="task-heading">
              <TaskSteps current={1} />
              <h1>{draft?.revisionNote ? "Perbaiki pengajuan" : draft ? "Edit draf" : programs[selectedProgram as keyof typeof programs] ?? "Pengajuan baru"}</h1>
              {draft?.revisionNote
                ? <p><strong>Alasan PIC</strong> · {draft.revisionNote}</p>
                : <p>Isi tujuan kegiatan dan tambahkan anggota kelompok.</p>}
            </div>
            {formAlert && <div className="task-form-alert"><p className="form-alert" role="alert">{formAlert}</p></div>}
            <GroupForm key={`${draft?.id ?? "new"}-${draft?.draftVersion ?? 0}-${selectedProgram}`}
              draft={draft} initialProgram={draft?.program || selectedProgram} roster={roster}
              legacy={user.role === "legacy"} restoreOnError={result === "invalid"} />
          </section>
        ))}
        {scheduleCase && typeof jadwal === "string" && <section className="task-panel schedule-task">
          <div className="task-heading"><h1>Jadwal kegiatan</h1><p>{scheduleCase.data.institution} · {scheduleCase.data.applicantName}</p></div>
          <StudentSchedule id={jadwal} schedule={schedules.get(jadwal)} feedback={scheduleFeedback}
            error={scheduleError} attemptedStart={readActivityDate(mulai)} attemptedEnd={readActivityDate(selesai)} />
          {needsTeachingPermit(scheduleCase.data.program) && schedules.get(jadwal)?.confirmedAt &&
            <div className="permit-next"><p>{schedules.get(jadwal)?.permitStatus === "approved"
              ? "Surat izin disetujui PIC." : "Selesaikan surat izin sebelum berangkat."}</p>
              <PermitLink id={jadwal} isPic={false} status={schedules.get(jadwal)?.permitStatus}
                report={Boolean(schedules.get(jadwal)?.reportSentAt)} /></div>}
        </section>}
        {reviewRow && (() => {
          const reviewReleased = releasedVersions.get(reviewRow.id) === reviewRow.draftVersion;
          const reviewSchedule = schedules.get(reviewRow.id);
          const permitRoute = `/pengajuan/izin/aksi?id=${reviewRow.id}&flow=review&returnTo=review`;
          const permitDownload = `/pengajuan/izin/aksi?id=${reviewRow.id}`;
          return (
            <section className="task-panel pic-review-panel" aria-labelledby="review-title">
              <div className="task-heading review-heading">
                <div className="review-header-top">
                  <h1 id="review-title">{reviewRow.institution}</h1>
                  <SubmissionBadge status={reviewRow.status} demo={reviewRow.ownerId === demoStudentId}
                    program={reviewRow.program} released={reviewReleased} schedule={reviewSchedule} />
                </div>
                <p>{reviewRow.applicantName} · {programs[reviewRow.program as keyof typeof programs] ?? "—"}</p>
              </div>
              <div className="pic-review-grid">
                <div className="pic-review-main">
                  <div className="review-block">
                    <h2>Ringkasan pengajuan</h2>
                    <GroupDetails row={reviewRow} />
                    {reviewRow.revisionNote && <p className="case-note"><strong>Alasan revisi terakhir</strong> · {reviewRow.revisionNote}</p>}
                    {reviewRow.approvalNote && <p className="case-note"><strong>Catatan ACC awal</strong> · {reviewRow.approvalNote}</p>}
                  </div>

                  {reviewRow.status === "approved_pending_google" && (
                    <div className="review-block">
                      <h2>Surat & bukti kegiatan</h2>
                      <div className="review-evidence-links">
                        <a href={`/pengajuan?surat=${reviewRow.id}`} className="secondary">
                          <FileText size={16} aria-hidden="true" /> {reviewReleased ? "Lihat surat pengantar" : "Pratinjau surat pengantar"}
                        </a>
                        {Boolean(reviewSchedule?.hasAttachment) && (
                          <a href={`/pengajuan/jadwal/aksi?id=${reviewRow.id}`} className="secondary">
                            <Download size={16} aria-hidden="true" /> Lampiran balasan mitra
                          </a>
                        )}
                        {reviewPermit?.permit && (
                          <>
                            <a href={`${permitDownload}&file=scan`} className="secondary">
                              <Download size={16} aria-hidden="true" /> Unduh hasil unggahan izin
                            </a>
                            {Boolean(reviewPermit.permit.hasReplyPhoto) && (
                              <a href={`${permitDownload}&file=printed-reply`} className="secondary">
                                <Download size={16} aria-hidden="true" /> Unduh foto balasan cetak
                              </a>
                            )}
                          </>
                        )}
                      </div>
                      {reviewPermit?.permit?.studentNote && (
                        <p className="case-note"><strong>Catatan izin dari siswa</strong> · {reviewPermit.permit.studentNote}</p>
                      )}
                      {reviewPermit?.report && (
                        <div className="review-report-box">
                          <p><strong>Laporan mengajar sudah diterima</strong></p>
                          <div className="review-evidence-links">
                            {reviewPermit.report.hasMaterialPdf > 0 && (
                              <a className="secondary" href={`${permitDownload}&file=material`}>Unduh materi PDF</a>
                            )}
                            {reviewPermit.report.materialUrl && (
                              <a className="secondary" href={reviewPermit.report.materialUrl} target="_blank" rel="noreferrer">Buka link materi</a>
                            )}
                            <a className="secondary" href={reviewPermit.report.documentationUrl} target="_blank" rel="noreferrer">Buka dokumentasi</a>
                          </div>
                          {reviewPermit.report.studentNote && (
                            <p className="case-note"><strong>Catatan laporan</strong> · {reviewPermit.report.studentNote}</p>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="review-block">
                    <h3>Riwayat pengajuan</h3>
                    {versions.length === 0 && <p>Belum ada versi yang tercatat.</p>}
                    {versions.map((version, index) => {
                      const decision = decisions.find((event) => event.reviewVersion === version.version);
                      return (
                        <details key={version.version} className="review-version">
                          <summary>Pengiriman {versions.length - index}
                            {decision?.action === "revise" ? " · Perlu revisi" : decision?.action === "approve" ? " · Disetujui" : ""}
                          </summary>
                          <p><strong>{version.data.applicantName}</strong></p>
                          <GroupDetails row={version.data} />
                          {decision?.note && <p className="case-note"><strong>{decision.action === "approve" ? "Catatan ACC" : "Alasan revisi"}</strong> · {decision.note}</p>}
                        </details>
                      );
                    })}
                  </div>
                </div>

                <aside className="pic-review-aside" aria-label="Tindakan PIC">
                  {reviewRow.status === "submitted" && (
                    <div className="review-decision-card">
                      <h2>Keputusan review awal</h2>
                      <PendingForm action={decide} className="review-form">
                        <input type="hidden" name="id" value={reviewRow.id} />
                        <input type="hidden" name="reviewVersion" value={reviewRow.draftVersion} />
                        <label>Catatan untuk siswa
                          <textarea name="revisionNote" maxLength={500} rows={3}
                            placeholder="Opsional saat menyetujui. Wajib jika meminta revisi." />
                        </label>
                        <div className="actions">
                          <SubmitButton name="decision" value="revise" className="secondary" pendingLabel="Mengirim revisi…">Minta revisi</SubmitButton>
                          <SubmitButton name="decision" value="approve" className="primary" pendingLabel="Menyetujui…">Setujui</SubmitButton>
                        </div>
                      </PendingForm>
                    </div>
                  )}

                  {reviewRow.status === "revision_requested" && (
                    <div className="review-decision-card">
                      <h2>Menunggu revisi siswa</h2>
                      <p>Siswa sedang memperbarui pengajuan berdasarkan catatan revisi terakhir.</p>
                    </div>
                  )}

                  {reviewRow.status === "approved_pending_google" && (
                    <>
                      <div className="review-decision-card">
                        <h2>Pengiriman surat pengantar</h2>
                        <p>{reviewReleased ? "Surat pengantar sudah diterbitkan ke siswa." : "Terbitkan surat pengantar resmi atau PDF uji untuk siswa."}</p>
                        <a href={`/pengajuan?surat=${reviewRow.id}#pengiriman`} className={reviewReleased ? "secondary" : "primary"}>
                          Buka pengiriman surat
                        </a>
                      </div>

                      {reviewReleased && (
                        <PicSchedule schedule={reviewSchedule} feedback={scheduleFeedback} error={scheduleError} />
                      )}

                      {needsTeachingPermit(reviewRow.program) && reviewSchedule?.confirmedAt && (
                        <section className="review-decision-card" id="izin-pic" aria-labelledby="izin-pic-title">
                          <h3 id="izin-pic-title">Pemeriksaan surat izin</h3>
                          {reviewIzinFeedback && (
                            <p className="permit-feedback" data-error={reviewIzinError ? "" : undefined}
                              role={reviewIzinError ? "alert" : "status"}>
                              {reviewIzinFeedback}
                            </p>
                          )}
                          {!reviewPermit?.plan ? (
                            <p>Data guru atau kelas belum lengkap untuk surat izin.</p>
                          ) : reviewPermit.permit?.status === "submitted" ? (
                            <div className="permit-review">
                              <p>Periksa tanda tangan basah dan foto balasan sekolah sebelum menyetujui.</p>
                              {Boolean(reviewSchedule.hasAttachment) && Boolean(reviewPermit.permit.hasReplyPhoto) && (
                                <PendingForm action={permitRoute}>
                                  <input type="hidden" name="id" value={reviewRow.id} />
                                  <input type="hidden" name="revision" value={reviewPermit.permit.revision} />
                                  <input type="hidden" name="returnTo" value="review" />
                                  <label htmlFor="review-permit-approval-note">Catatan ACC untuk siswa (opsional)</label>
                                  <textarea id="review-permit-approval-note" name="note" rows={2} maxLength={500} />
                                  <SubmitButton className="primary" name="action" value="approve" pendingLabel="Menyetujui izin…">
                                    <Check size={17} aria-hidden="true" /> Setujui surat izin
                                  </SubmitButton>
                                </PendingForm>
                              )}
                              <details open={reviewIzinResult === "invalid-note" || undefined}>
                                <summary>Minta perbaikan surat izin</summary>
                                <PendingForm action={permitRoute}>
                                  <input type="hidden" name="id" value={reviewRow.id} />
                                  <input type="hidden" name="revision" value={reviewPermit.permit.revision} />
                                  <input type="hidden" name="returnTo" value="review" />
                                  <label htmlFor="review-permit-revise-note">Catatan perbaikan untuk siswa</label>
                                  <textarea id="review-permit-revise-note" name="note" rows={3} maxLength={500} required />
                                  <SubmitButton className="secondary" name="action" value="revise" pendingLabel="Mengirim catatan…">
                                    Kirim catatan perbaikan
                                  </SubmitButton>
                                </PendingForm>
                              </details>
                            </div>
                          ) : reviewPermit.permit?.status === "approved" ? (
                            <>
                              <p><strong>Siap mengajar</strong> · Surat izin sudah disetujui.</p>
                              {reviewPermit.permit.note && (
                                <p className="case-note"><strong>Catatan ACC izin</strong> · {reviewPermit.permit.note}</p>
                              )}
                            </>
                          ) : (
                            <p>{reviewPermit.permit?.status === "revision_required"
                              ? "Menunggu siswa mengunggah perbaikan surat izin."
                              : "Menunggu siswa mencetak dan mengunggah surat izin bertanda tangan."}</p>
                          )}
                          <a href={`/pengajuan?izin=${reviewRow.id}`} className="secondary">Buka halaman surat izin</a>
                        </section>
                      )}
                    </>
                  )}
                </aside>
              </div>
            </section>
          );
        })()}
        {!focused && <section className="list workspace-queue" id="daftar" aria-label={isPic ? "Antrean PIC" : "Daftar pengajuan"}>
          <QueueNav isPic={isPic} selected={selectedStatus} counts={counts} total={total} page={pageNumber} pageCount={pageCount}
            query={search} stage={selectedStage} />
          {rows.length === 0 && <div className="empty queue-empty"><ClipboardList size={26} aria-hidden="true" /><p>{selectedStatus || search || selectedStage !== "semua" ? "Belum ada pengajuan yang sesuai filter ini." : "Belum ada pengajuan."}</p></div>}
          {isPic ? rows.length > 0 && <>
            <div className="queue-table-wrap" tabIndex={0} role="region" aria-label="Tabel antrean pengajuan">
            <table className="queue-table case-table">
              <thead><tr>
                <th scope="col">Instansi tujuan</th><th scope="col">Program</th>
                <th scope="col">Kelompok</th><th scope="col">Status</th>
                <th scope="col">Aksi</th>
              </tr></thead>
              <tbody>{rows.map((row) => {
                const schedule = schedules.get(row.id);
                const needsConfirmation = Boolean(schedule?.startDate && !schedule.confirmedAt);
                const needsPermitReview = schedule?.permitStatus === "submitted";
                const needsInitialReview = row.status === "submitted";
                const actionHref = needsConfirmation
                  ? `/pengajuan?review=${row.id}#jadwal-kegiatan`
                  : needsPermitReview || schedule?.reportSentAt
                    ? `/pengajuan?review=${row.id}#izin-pic`
                    : `/pengajuan?review=${row.id}#review-title`;
                const actionLabel = needsConfirmation
                  ? "Konfirmasi tanggal"
                  : needsPermitReview
                    ? "Periksa izin"
                    : needsInitialReview
                      ? "Tinjau"
                      : schedule?.reportSentAt
                        ? "Lihat laporan"
                        : "Detail";
                const isPrimaryAction = needsConfirmation || needsPermitReview || needsInitialReview;
                return <tr key={row.id}>
                  <th scope="row">{row.institution}</th>
                  <td>{programs[row.program as keyof typeof programs] ?? "—"}</td>
                  <td>{row.applicantName}</td>
                  <td><SubmissionBadge status={row.status} demo={row.ownerId === demoStudentId} program={row.program}
                    released={releasedVersions.get(row.id) === row.draftVersion} schedule={schedule} /></td>
                  <td><a href={actionHref}
                    className={isPrimaryAction ? "primary" : "secondary"}
                    aria-label={`${actionLabel} ${row.institution}`}>
                    {actionLabel}
                  </a></td>
                </tr>;
              })}</tbody>
            </table>
            </div>
          </> : rows.map((row) => {
            const released = releasedVersions.get(row.id) === row.draftVersion;
            const schedule = schedules.get(row.id);
            const stage = studentStage(row.id, row.status, row.program, released, schedule);
            return (
              <article className="student-case" key={row.id}>
                <header className="case-header">
                  <h2>{row.location ? row.institution : row.applicantName}</h2>
                  <SubmissionBadge status={row.status} released={released} demo={row.ownerId === demoStudentId} schedule={schedule} program={row.program} />
                </header>
                <p className="case-processor"><span>Sedang diproses oleh:</span> <strong>{stage.processor}</strong></p>
                <GroupDetails row={row} showInstitution={!row.location} />
                {row.revisionNote && <p className="case-note"><strong>Alasan revisi</strong> · {row.revisionNote}</p>}
                {row.approvalNote && <p className="case-note"><strong>Catatan ACC dari PIC</strong> · {row.approvalNote}</p>}
                <ProgressSteps status={row.status} released={released} schedule={schedule} program={row.program} />
                <div className="case-next">
                  <p className="case-next-copy">{stage.instruction}</p>
                  {(stage.primary || stage.secondary.length > 0) && (
                    <div className="case-next-actions">
                      {stage.primary}
                      {stage.secondary.map((link) => (
                        <a key={link.href} href={link.href} className="secondary">{link.label}</a>
                      ))}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </section>}
        {isPic && env.PILOT_LEGACY_EMAIL_LOGIN === "1" && <section className="list" id="akses">
          <div className="sectionhead"><h2>Akses email pilot lama</h2></div>
          <form action={manageStudentAccess} className="submission-form">
            <label>Email akun santri<input name="email" type="email" required maxLength={254} /></label>
            <div className="actions">
              <button type="submit" name="action" value="register" className="primary">Aktifkan akses</button>
              <button type="submit" name="action" value="revoke" className="secondary">Cabut akses</button>
            </div>
          </form>
        </section>}
        {isPic && user.session && !focused && <GoogleConnection accountId={user.userId} result={google} />}
        {!isPic && <div className="workspace-help"><PicContact /></div>}
        </>}
      </main>
    </div>
  );
}

function TaskSteps({ current }: { current: 1 | 2 }) {
  return <ol className="task-steps" aria-label="Tahap pengajuan">
    {["Isi data kelompok", "Periksa & kirim"].map((label, index) => <li key={label} aria-current={current === index + 1 ? "step" : undefined}>
      <span aria-hidden="true">{index + 1}</span> {label}
    </li>)}
  </ol>;
}

function studentStage(
  id: string,
  status: SubmissionStatus,
  program: string | null,
  released: boolean,
  schedule?: PortalSchedule,
) {
  const secondary: { href: string; label: string }[] = [];
  if (status === "draft") {
    return {
      processor: "Siswa",
      instruction: "Periksa tujuan dan anggota kelompok, lalu kirim ke PIC.",
      primary: <a href={`/pengajuan?draft=${id}#formulir`} className="primary">Periksa draf</a>,
      secondary,
    };
  }
  if (status === "revision_requested") {
    return {
      processor: "Siswa",
      instruction: "Perbaiki pengajuan sesuai alasan PIC di atas, lalu kirim ulang.",
      primary: <a href={`/pengajuan?draft=${id}&edit=1#formulir`} className="primary">Perbaiki pengajuan</a>,
      secondary,
    };
  }
  if (status === "submitted") {
    return {
      processor: "PIC IDN Teaching",
      instruction: "Pengajuan sedang ditinjau PIC. Hasil pemeriksaan akan muncul di sini.",
      primary: null,
      secondary,
    };
  }
  if (!released) {
    return {
      processor: "PIC IDN Teaching",
      instruction: "Pengajuan disetujui. PIC sedang menyiapkan surat pengantar.",
      primary: null,
      secondary: [{ href: `/pengajuan?surat=${id}`, label: "Buka surat" }],
    };
  }
  if (!schedule) {
    return {
      processor: "Siswa & sekolah mitra",
      instruction: "Kirim surat pengantar ke tujuan, lalu catat balasan mitra sebelum memilih tanggal.",
      primary: <a href={`/pengajuan?jadwal=${id}#jadwal-kegiatan`} className="primary">Catat balasan mitra</a>,
      secondary: [{ href: `/pengajuan?surat=${id}`, label: "Buka surat" }],
    };
  }
  if (!schedule.startDate) {
    return {
      processor: "Siswa",
      instruction: "Balasan mitra tersimpan. Pilih tanggal kegiatan yang disepakati.",
      primary: <a href={`/pengajuan?jadwal=${id}#jadwal-kegiatan`} className="primary">Pilih tanggal</a>,
      secondary: [{ href: `/pengajuan?surat=${id}`, label: "Buka surat" }],
    };
  }
  if (!schedule.confirmedAt) {
    return {
      processor: "PIC IDN Teaching",
      instruction: "Usulan tanggal sudah dikirim. Tunggu konfirmasi jadwal dari PIC.",
      primary: null,
      secondary: [
        { href: `/pengajuan?jadwal=${id}#jadwal-kegiatan`, label: "Lihat jadwal" },
        { href: `/pengajuan?surat=${id}`, label: "Buka surat" },
      ],
    };
  }
  if (!needsTeachingPermit(program)) {
    return {
      processor: "Siswa (siap visit)",
      instruction: "Jadwal visit dikonfirmasi PIC. Laksanakan kunjungan sesuai jadwal.",
      primary: <a href={`/pengajuan?jadwal=${id}#jadwal-kegiatan`} className="primary">Lihat jadwal</a>,
      secondary: [{ href: `/pengajuan?surat=${id}`, label: "Buka surat" }],
    };
  }
  const refs = [
    { href: `/pengajuan?jadwal=${id}#jadwal-kegiatan`, label: "Lihat jadwal" },
    { href: `/pengajuan?surat=${id}`, label: "Buka surat" },
  ];
  if (schedule.reportSentAt) {
    return {
      processor: "Selesai (diterima PIC)",
      instruction: "Materi dan dokumentasi sudah dikirim ke PIC.",
      primary: <PermitLink id={id} isPic={false} status={schedule.permitStatus} report />,
      secondary: refs,
    };
  }
  if (schedule.permitStatus === "approved") {
    return {
      processor: "Siswa",
      instruction: "Surat izin disetujui. Setelah selesai mengajar, kirim materi dan dokumentasi.",
      primary: <PermitLink id={id} isPic={false} status={schedule.permitStatus} />,
      secondary: refs,
    };
  }
  if (schedule.permitStatus === "submitted") {
    return {
      processor: "PIC IDN Teaching",
      instruction: "Bukti surat izin sedang diperiksa PIC.",
      primary: null,
      secondary: [{ href: `/pengajuan?izin=${id}`, label: "Pantau surat izin" }, ...refs],
    };
  }
  return {
    processor: "Siswa",
    instruction: schedule.permitStatus === "revision_required"
      ? "PIC meminta perbaikan pada bukti surat izin. Unggah ulang sesuai catatan PIC."
      : "Cetak surat izin, lengkapi tanda tangan basah, lalu unggah ke portal.",
    primary: <PermitLink id={id} isPic={false} status={schedule.permitStatus} />,
    secondary: refs,
  };
}

function GroupDetails({ row, showInstitution = true }: { row: GroupSnapshot; showInstitution?: boolean }) {
  const program = row.program && Object.hasOwn(programs, row.program)
    ? programs[row.program as keyof typeof programs]
    : null;
  return (
    <dl className="group-summary">
      {program && <div><dt>Kegiatan</dt><dd>{program}</dd></div>}
      {row.members.length > 0 && <div><dt>Anggota</dt><dd>{row.members.join(", ")}</dd></div>}
      {showInstitution && <div><dt>Instansi tujuan</dt><dd>{row.institution}</dd></div>}
      {row.location && <div><dt>Lokasi</dt><dd>{row.location}</dd></div>}
      <div><dt>Rencana</dt><dd className="activity">{row.activity}</dd></div>
      {row.studentNote && <div><dt>Catatan untuk PIC</dt><dd className="activity">{row.studentNote}</dd></div>}
    </dl>
  );
}

type BadgeTone = "neutral" | "warning" | "danger" | "info" | "success";

function SubmissionBadge({ status, released, demo, schedule, program }: {
  status: SubmissionStatus; released: boolean; demo: boolean; schedule?: PortalSchedule; program: string | null;
}) {
  let label = labels[status];
  let tone: BadgeTone = status === "draft" ? "neutral"
    : status === "revision_requested" ? "danger"
      : status === "submitted" ? "warning"
        : "info";

  if (schedule?.reportSentAt) {
    label = "Laporan terkirim";
    tone = "success";
  } else if (schedule?.confirmedAt) {
    if (!needsTeachingPermit(program)) {
      label = "Jadwal dikonfirmasi";
      tone = "success";
    } else if (schedule.permitStatus === "approved") {
      label = "Siap mengajar";
      tone = "success";
    } else if (schedule.permitStatus === "submitted") {
      label = "Izin menunggu pemeriksaan";
      tone = "warning";
    } else if (schedule.permitStatus === "revision_required") {
      label = "Izin perlu diperbaiki";
      tone = "danger";
    } else {
      label = "Perlu surat izin";
      tone = "info";
    }
  } else if (schedule?.startDate) {
    label = "Menunggu konfirmasi tanggal";
    tone = "warning";
  } else if (schedule) {
    label = "Balasan diterima";
    tone = "info";
  } else if (released) {
    label = demo ? "PDF uji tersedia" : "Surat resmi tersedia";
    tone = "info";
  }

  return <span className={`status status--${tone}`}>{label}</span>;
}

function ProgressSteps({ status, released, schedule, program }: {
  status: SubmissionStatus; released: boolean; schedule?: PortalSchedule; program: string | null;
}) {
  const permitNeeded = needsTeachingPermit(program);
  const current = status === "draft" ? 0
    : status !== "approved_pending_google" ? 1
      : !released ? 2
        : !schedule?.startDate ? 3
          : !schedule.confirmedAt ? 4
            : !permitNeeded ? 5
              : schedule.reportSentAt ? 9
                : schedule.permitStatus === "approved" ? 7
                  : schedule.permitStatus === "submitted" ? 6
                    : 5;
  const steps = [
    "Draf",
    status === "revision_requested" ? "Perlu revisi" : "Review PIC",
    "Surat pengantar",
    "Balasan sekolah",
    "Konfirmasi jadwal",
  ];
  if (permitNeeded) steps.push("Surat izin", "Pemeriksaan PIC", "Siap mengajar", "Laporan");
  return <ol className="case-progress" aria-label="Kemajuan pengajuan">
    {steps.map((step, index) => <li key={step} aria-current={index === current ? "step" : undefined}
      data-complete={index < current ? "" : undefined}>
      <span aria-hidden="true">{index < current ? <Check size={14} /> : index + 1}</span>
      {step}
      {index < current && <span className="sr-only"> selesai</span>}
    </li>)}
  </ol>;
}

function d1StageCondition(stage: OperationalStage) {
  switch (stage) {
    case "submitted":
      return eq(submissions.status, "submitted");
    case "revision_requested":
      return eq(submissions.status, "revision_requested");
    case "letter_pending":
      return sql`${submissions.status} = 'approved_pending_google' AND NOT EXISTS (SELECT 1 FROM released_letters rl WHERE rl.submission_id = ${submissions.id} AND rl.version = ${submissions.draftVersion})`;
    case "awaiting_reply":
      return sql`${submissions.status} = 'approved_pending_google' AND EXISTS (SELECT 1 FROM released_letters rl WHERE rl.submission_id = ${submissions.id} AND rl.version = ${submissions.draftVersion}) AND NOT EXISTS (SELECT 1 FROM activity_schedules a WHERE a.submission_id = ${submissions.id} AND a.version = ${submissions.draftVersion})`;
    case "reply_received":
      return sql`${submissions.status} = 'approved_pending_google' AND EXISTS (SELECT 1 FROM activity_schedules a WHERE a.submission_id = ${submissions.id} AND a.version = ${submissions.draftVersion} AND a.start_date IS NULL)`;
    case "schedule_pending":
      return sql`${submissions.status} = 'approved_pending_google' AND EXISTS (SELECT 1 FROM activity_schedules a WHERE a.submission_id = ${submissions.id} AND a.version = ${submissions.draftVersion} AND a.start_date IS NOT NULL AND a.confirmed_at IS NULL)`;
    case "visit_scheduled":
      return sql`${submissions.status} = 'approved_pending_google' AND COALESCE(${submissions.program}, 'visit') NOT IN ('mengajar-pertama', 'mengajar-lanjutan') AND EXISTS (SELECT 1 FROM activity_schedules a WHERE a.submission_id = ${submissions.id} AND a.version = ${submissions.draftVersion} AND a.confirmed_at IS NOT NULL)`;
    case "permit_needed":
      return sql`${submissions.status} = 'approved_pending_google' AND ${submissions.program} IN ('mengajar-pertama', 'mengajar-lanjutan') AND EXISTS (SELECT 1 FROM activity_schedules a WHERE a.submission_id = ${submissions.id} AND a.version = ${submissions.draftVersion} AND a.confirmed_at IS NOT NULL) AND NOT EXISTS (SELECT 1 FROM teaching_permits p WHERE p.submission_id = ${submissions.id} AND p.version = ${submissions.draftVersion} AND p.status IN ('submitted', 'approved'))`;
    case "permit_review":
      return sql`${submissions.status} = 'approved_pending_google' AND ${submissions.program} IN ('mengajar-pertama', 'mengajar-lanjutan') AND EXISTS (SELECT 1 FROM teaching_permits p WHERE p.submission_id = ${submissions.id} AND p.version = ${submissions.draftVersion} AND p.status = 'submitted')`;
    case "permit_approved":
      return sql`${submissions.status} = 'approved_pending_google' AND ${submissions.program} IN ('mengajar-pertama', 'mengajar-lanjutan') AND EXISTS (SELECT 1 FROM teaching_permits p WHERE p.submission_id = ${submissions.id} AND p.version = ${submissions.draftVersion} AND p.status = 'approved') AND NOT EXISTS (SELECT 1 FROM teaching_reports r WHERE r.submission_id = ${submissions.id} AND r.version = ${submissions.draftVersion})`;
    case "reported":
      return sql`${submissions.status} = 'approved_pending_google' AND ${submissions.program} IN ('mengajar-pertama', 'mengajar-lanjutan') AND EXISTS (SELECT 1 FROM teaching_reports r WHERE r.submission_id = ${submissions.id} AND r.version = ${submissions.draftVersion})`;
    case "semua":
    default:
      return undefined;
  }
}

function PicContact() {
  return <p className="pic-contact">
    <span>WhatsApp PIC <strong>+62 815-8673-5370</strong></span>
    <a href="https://wa.me/6281586735370"><MessageCircle size={17} aria-hidden="true" /> Chat di WhatsApp</a>
  </p>;
}
