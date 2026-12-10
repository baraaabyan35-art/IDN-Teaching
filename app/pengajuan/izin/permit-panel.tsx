import { ArrowLeft, ArrowRight, CalendarDays, Check, CircleCheck, Clock3, Download, FileText, Printer } from "lucide-react";
import { programs } from "@/lib/pilot";
import { dateRange } from "../portal-panels";
import { PendingForm, SubmitButton } from "../submit-button";
import type { PermitCase } from "./permit-case";
import { PermitDualUpload, PermitReportForm, PermitUpload } from "./permit-upload";

const route = "/pengajuan/izin/aksi";
export const permitFeedbackMessages = {
  submitted: "Surat sudah dikirim ke PIC.",
  approved: "Surat izin sudah disetujui.",
  revised: "Catatan revisi sudah dikirim ke siswa.",
  "reply-saved": "Surat balasan sekolah tersimpan dan bisa dicetak.",
  stale: "Status surat sudah berubah. Periksa informasi terbaru di bawah.",
  "invalid-file": "Pilih PDF, JPG, atau PNG yang bisa dibuka dan berukuran maksimal 1 MB.",
  "invalid-note": "Catatan maksimal 500 karakter dan wajib diisi saat meminta perbaikan.",
  "invalid-reply-file": "Pilih file surat balasan sekolah dalam format PDF, JPG, atau PNG, maksimal 1 MB.",
  "invalid-reply-required": "Unggah surat balasan dari sekolah sebelum melanjutkan.",
  "invalid-photo-required": "Sertakan foto surat balasan sekolah yang sudah dicetak.",
  "invalid-total": "Ukuran kedua berkas melebihi 1,4 MB. Kompres berkas sebelum mengirim.",
  reported: "Materi dan dokumentasi sudah dikirim ke PIC.",
  "invalid-report-timing": "Laporan bisa dikirim mulai hari terakhir kegiatan, setelah selesai mengajar.",
  "invalid-report-file": "Pilih materi dalam format PDF, maksimal 1 MB.",
  "invalid-report": "Sertakan materi dan link dokumentasi. Gunakan tautan yang diawali https://.",
};
const feedback = permitFeedbackMessages;

export function PermitPanel({ context, isPic, result }: { context: PermitCase; isPic: boolean; result?: string }) {
  const { id, schedule, letter, permit, plan, members, missing, report, canReport } = context;
  const status = permit?.status;
  const approved = status === "approved";
  const submitted = status === "submitted";
  const revise = status === "revision_required";
  const hasReply = Boolean(schedule.hasAttachment);
  const currentStep = canReport || report ? 4 : approved ? 3 : submitted ? 2 : 1;
  const download = `${route}?id=${id}`;
  const isError = result === "stale" || Boolean(result?.startsWith("invalid-"));
  const isInvalid = Boolean(result?.startsWith("invalid-"));
  const applied = (result === "submitted" && submitted) || (result === "revised" && revise) ||
    (result === "approved" && approved) || (result === "reply-saved" && hasReply) || (result === "reported" && report);
  const alert = result && (isError || applied) && Object.hasOwn(feedback, result) ? feedback[result as keyof typeof feedback] : null;
  const back = isPic ? `/pengajuan?review=${id}#jadwal-kegiatan` : `/pengajuan?jadwal=${id}#jadwal-kegiatan`;
  const fields = <>
    <input type="hidden" name="id" value={id} />
    <input type="hidden" name="revision" value={permit?.revision ?? 0} />
  </>;
  const replyForm = !isPic && <PendingForm className="permit-upload" action={`${route}?id=${id}&flow=reply`} encType="multipart/form-data">
    <input type="hidden" name="id" value={id} />
    <input type="hidden" name="action" value="reply" />
    <PermitUpload kind="reply" />
    <SubmitButton className="secondary" pendingLabel="Menyimpan…">Simpan surat balasan</SubmitButton>
  </PendingForm>;
  const schoolReply = <div className="permit-school-reply">
    <h3>{isPic ? "Surat balasan sekolah" : "Cetak surat balasan sekolah"}</h3>
    {hasReply ? <>
      {!isPic && !approved && <p>Cetak juga surat balasan dari sekolah mitra dan simpan bersama surat izin.</p>}
      <a className="secondary" href={`/pengajuan/jadwal/aksi?id=${id}`}>
        <Printer size={17} aria-hidden="true" /> {isPic ? "Unduh surat balasan sekolah" : "Unduh surat balasan untuk dicetak"}
      </a>
      {!isPic && !submitted && !approved && <details>
        <summary>Ganti surat balasan</summary>
        {replyForm}
      </details>}
    </> : <>
      <p>{isPic ? "Siswa perlu mengunggah surat balasan dari sekolah mitra."
        : "Unggah file surat balasan dari sekolah mitra, lalu unduh untuk dicetak."}</p>
      {replyForm}
    </>}
  </div>;
  return <section className="permit-panel" aria-labelledby="permit-title">
    <a className="task-back" href={back}><ArrowLeft size={17} aria-hidden="true" /> Kembali ke jadwal</a>
    <div className="permit-heading">
      <div>
        <h1 id="permit-title">Surat izin mengajar</h1>
        <p>{letter.data.institution}</p>
        <p className="permit-date"><CalendarDays size={17} aria-hidden="true" />{dateRange(schedule)}</p>
      </div>
      {Boolean(schedule.isDemo) && <span className="permit-demo">Simulasi</span>}
    </div>
    {isPic && (
      <dl className="group-summary permit-context-summary">
        <div><dt>Kelompok</dt><dd>{letter.data.applicantName}</dd></div>
        {letter.data.program && Object.hasOwn(programs, letter.data.program) && (
          <div><dt>Program</dt><dd>{programs[letter.data.program as keyof typeof programs]}</dd></div>
        )}
        {letter.data.location && <div><dt>Lokasi</dt><dd>{letter.data.location}</dd></div>}
        {schedule.schoolReply && <div><dt>Balasan mitra</dt><dd className="activity">{schedule.schoolReply}</dd></div>}
        {schedule.studentNote && <div><dt>Catatan jadwal siswa</dt><dd className="activity">{schedule.studentNote}</dd></div>}
        {schedule.picNote && <div><dt>Catatan konfirmasi PIC</dt><dd className="activity">{schedule.picNote}</dd></div>}
      </dl>
    )}
    <ol className="permit-steps" aria-label="Tahapan surat izin">
      {["Cetak & unggah", "Pemeriksaan PIC", "Siap mengajar", "Materi & dokumentasi"].map((label, index) => {
        const done = currentStep > index + 1 || (approved && index === 2) || Boolean(report);
        return <li key={label} aria-current={currentStep === index + 1 ? "step" : undefined} data-complete={done ? "" : undefined}>
          <span aria-hidden="true">{done ? <Check size={15} /> : index + 1}</span>{label}
        </li>;
      })}
    </ol>
    <div className="permit-grid">
      <section className="permit-action" id="tindakan-izin" aria-labelledby="permit-action-title">
        {alert && <p className="permit-feedback" data-error={isError ? "" : undefined} role={isError ? "alert" : "status"}>{alert}</p>}
        {!plan ? <>
          <FileText aria-hidden="true" size={24} />
          <h2 id="permit-action-title">{missing.length ? "Data guru belum lengkap" : "Data siswa belum lengkap"}</h2>
          <p>{missing.length ? `Daftar guru yang perlu dilengkapi PIC: ${missing.filter(Boolean).join(", ") || "kelas belum tersedia"}.`
            : "Data kelas anggota belum tersedia untuk pengajuan ini. Hubungi PIC untuk melengkapinya."}</p>
        </> : approved ? <>
          <CircleCheck className="permit-approved" size={26} aria-hidden="true" />
          <h2 id="permit-action-title">Siap mengajar</h2>
          <p>{schedule.isDemo ? "PIC telah memeriksa surat izin di simulasi ini." : "PIC telah memeriksa surat izin. Kelompok bisa mengajar sesuai jadwal."}</p>
          {permit?.note && <p className="permit-feedback"><strong>Catatan ACC dari PIC</strong> · {permit.note}</p>}
          <a className="primary" href={download + "&file=scan"}><Download size={17} aria-hidden="true" /> Unduh surat disetujui</a>
          {!!permit?.hasReplyPhoto && <a className="secondary" href={download + "&file=printed-reply"}>Unduh foto surat balasan</a>}
          {schoolReply}
          <section className="permit-report" id="laporan-mengajar" aria-labelledby="permit-report-title">
            <h3 id="permit-report-title">Materi dan dokumentasi</h3>
            {report ? <>
              <p><strong>{isPic ? "Laporan sudah diterima" : "Laporan sudah dikirim ke PIC"}</strong></p>
              <div className="permit-report-links">
                {report.hasMaterialPdf > 0 && <a className="secondary" href={download + "&file=material"}>Unduh materi PDF</a>}
                {report.materialUrl && <a className="secondary" href={report.materialUrl} target="_blank" rel="noreferrer">Buka link materi</a>}
                <a className="secondary" href={report.documentationUrl} target="_blank" rel="noreferrer">Buka dokumentasi</a>
              </div>
              {report.studentNote && <p className="case-note"><strong>Catatan untuk PIC</strong> · {report.studentNote}</p>}
            </> : isPic ? <p>Menunggu materi dan link dokumentasi dari siswa.</p>
              : canReport ? (
                <PermitReportForm id={id} route={route} restoreOnError={isInvalid} />
              ) : <p>Kirim materi dan link dokumentasi setelah selesai mengajar.</p>}
          </section>
        </> : submitted ? <>
          <Clock3 size={24} aria-hidden="true" />
          <h2 id="permit-action-title">{isPic ? "Periksa surat bertanda tangan" : "Menunggu pemeriksaan PIC"}</h2>
          <p>{isPic ? "Cocokkan surat izin dengan surat balasan sekolah. Periksa tanggal, nama siswa, dan kelengkapan tanda tangan basah."
            : "PIC sedang memeriksa tanda tangan dan kesesuaian tanggal. Hasilnya akan muncul di sini."}</p>
          {permit?.studentNote && <p className="permit-feedback"><strong>Catatan untuk PIC</strong> · {permit.studentNote}</p>}
          <a className={isPic ? "primary" : "secondary"} href={download + "&file=scan"}><Download size={17} aria-hidden="true" /> Unduh hasil unggahan</a>
          {!!permit?.hasReplyPhoto && <a className="secondary" href={download + "&file=printed-reply"}>Unduh foto surat balasan</a>}
          {schoolReply}
          {isPic && <div className="permit-review">
            {hasReply && !!permit?.hasReplyPhoto && <PendingForm action={`${route}?id=${id}&flow=pic`}>{fields}
              <label htmlFor="permit-approval-note">Catatan ACC untuk siswa (opsional)</label>
              <textarea id="permit-approval-note" name="note" rows={2} maxLength={500} />
              <SubmitButton className="primary" name="action" value="approve" pendingLabel="Menyetujui…"><Check size={17} aria-hidden="true" /> Setujui surat izin</SubmitButton>
            </PendingForm>}
            <details open={result === "invalid-note" || undefined}>
              <summary>Minta perbaikan</summary>
              <PendingForm action={`${route}?id=${id}&flow=pic`}>
                {fields}
                <label htmlFor="permit-note">Catatan untuk siswa</label>
                <textarea id="permit-note" name="note" rows={3} maxLength={500} required />
                <SubmitButton className="secondary" name="action" value="revise" pendingLabel="Mengirim catatan…">Kirim catatan</SubmitButton>
              </PendingForm>
            </details>
          </div>}
        </> : <>
          <Printer size={24} aria-hidden="true" />
          <h2 id="permit-action-title">{isPic ? "Menunggu unggahan siswa" : revise ? "Perbaiki surat izin" : "Cetak dan lengkapi tanda tangan"}</h2>
          {revise && <div className="permit-feedback" data-error=""><strong>Catatan PIC</strong><p>{permit?.note}</p></div>}
          <p>{isPic ? "Siswa akan mengirim foto surat izin dan balasan sekolah."
            : "Cetak seluruh halaman surat izin. Pada halaman 2, lengkapi 3 tanda tangan basah penanggung jawab (Kepala SMK IDN, Koordinator Asrama, dan Penanggung Jawab Program) serta tanda tangan guru terkait. Cetak juga surat balasan sekolah, lalu unggah foto/scan keduanya."}</p>
          <a className="secondary" href={download}><Download size={17} aria-hidden="true" /> Unduh surat siap cetak</a>
          {schoolReply}
          {revise && <a className="permit-text-link" href={download + "&file=scan"}>Unduh unggahan sebelumnya</a>}
          {!isPic && hasReply && (
            <PendingForm
              className="permit-upload"
              action={`${route}?id=${id}&flow=upload`}
              encType="multipart/form-data"
              retainKey={`idn-izin:${id}:upload`}
              restoreOnError={isInvalid}
            >
              {fields}<input type="hidden" name="action" value="upload" />
              <PermitDualUpload />
              <label htmlFor="permit-student-note">Catatan untuk PIC (opsional)</label>
              <textarea id="permit-student-note" name="note" rows={2} maxLength={500} defaultValue={permit?.studentNote ?? ""} />
              <SubmitButton className="primary" pendingLabel="Mengirim…">Kirim ke PIC</SubmitButton>
              {Boolean(schedule.isDemo) && <p className="permit-file-hint">Untuk simulasi, pakai PDF uji yang baru diunduh sebagai contoh unggahan.</p>}
            </PendingForm>
          )}
        </>}
      </section>
      <aside className="permit-signers" aria-labelledby="permit-signers-title">
        <div className="permit-signers-heading">
          <h2 id="permit-signers-title">Guru yang menandatangani</h2>
          {plan && <p>{`${plan.teachers.length} guru · ${plan.classes.length} kelas`}</p>}
        </div>
        {plan ? <>
          <table className="permit-table">
            <thead><tr><th scope="col">Guru</th><th scope="col">Kelas anggota</th></tr></thead>
            <tbody>{plan.teachers.map((teacher) => <tr key={teacher.id}>
              <th scope="row">{teacher.name}</th><td>{teacher.classes.join(", ")}</td>
            </tr>)}</tbody>
          </table>
          <details className="permit-members">
            <summary>Lihat anggota kelompok ({members.length})</summary>
            <ul>{members.map((member) => <li key={member.id}><strong>{member.name}</strong><span>{member.className}</span></li>)}</ul>
          </details>
        </> : <p>Daftar muncul setelah data anggota dan guru tiap kelas lengkap.</p>}
      </aside>
    </div>
  </section>;
}

export function PermitLink({ id, isPic, status, report = false }: {
  id: string; isPic: boolean; status?: PermitCase["schedule"]["permitStatus"]; report?: boolean;
}) {
  const label = report ? "Lihat laporan" : status === "approved" ? "Buka surat izin"
    : isPic ? status === "submitted" ? "Periksa surat izin" : "Lihat surat izin"
      : status === "submitted" ? "Pantau surat izin" : status === "revision_required" ? "Perbaiki surat izin" : "Urus surat izin";
  return <a className="primary" href={`/pengajuan?izin=${id}${report ? "#laporan-mengajar" : ""}`}>{label}<ArrowRight size={16} aria-hidden="true" /></a>;
}
