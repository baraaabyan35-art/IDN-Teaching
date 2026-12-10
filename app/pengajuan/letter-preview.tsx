import { ArrowLeft, ArrowRight, Download } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { GroupSnapshot } from "@/db/schema";
import { letterCopy } from "./surat/letter-copy";
import { formatLetterNumber } from "@/lib/letter-number";
import type { LetterIssuance } from "./surat/issuance-store";
import { PendingForm, SubmitButton } from "./submit-button";
import "./letter-print.css";

const dateFormat = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "long", timeZone: "Asia/Jakarta",
});

const deliveryMessages: Record<string, string> = {
  pending: "Penerbitan sedang berjalan. Tombol coba lagi dapat digunakan jika proses terhenti.",
  failed: "Surat gagal diterbitkan. Coba lagi untuk melanjutkan.",
  "signature-required": "Tanda tangan dan stempel resmi belum tersedia. Setelah aset pengesahan disiapkan, coba terbitkan lagi.",
  reconnect: "Hubungkan kembali akun Google PIC sebelum mencoba lagi.",
  sent: "PDF sudah tersedia di akun siswa yang mengajukan.",
  exists: "PDF sudah dikirim sebelumnya.",
  invalid: "Pilih PDF yang valid dengan ukuran maksimal 1 MB.",
  "no-number": "Surat perlu nomor sebelum PDF bisa dikirim.",
  legacy: "Pengajuan lama ini belum memiliki data anggota untuk penerbitan otomatis.",
  "draft-failed": "PDF draf gagal dibuat. Untuk pengajuan biasa, unduh Word dan simpan sebagai PDF.",
};

export function LetterPreview({ id, group, approvedAt, approvalNote, letterSequence, isPic, released, demo, delivery, issuance }: {
  id: string;
  group: GroupSnapshot;
  approvedAt: string | null;
  approvalNote: string | null;
  letterSequence: number | null;
  isPic: boolean;
  released: boolean;
  demo: boolean;
  delivery?: string;
  issuance?: LetterIssuance | null;
}) {
  const copy = letterCopy(group);
  const approvedTime = approvedAt ? Date.parse(approvedAt) : Number.NaN;
  const deliveryMessage = isPic && typeof delivery === "string" && Object.hasOwn(deliveryMessages, delivery) ? deliveryMessages[delivery] : null;
  const number = demo ? "Uji coba" : formatLetterNumber(letterSequence, approvedAt) ?? "Belum diberi nomor";
  const status = released ? demo ? "PDF uji tersedia" : "Surat resmi tersedia"
    : demo ? "Menyiapkan PDF uji" : "Menunggu penerbitan";

  return (
    <div className="shell workspace">
      <header className="topbar">
        <a className="skip-link" href="#content">Lewati ke isi</a>
        <Link className="brand" href="/" prefetch={false}>
          <Image src="/idn-logo.png" width={40} height={40} alt="IDN" unoptimized /> Teaching
        </Link>
        <a className="logout" href="/pengajuan#daftar">Daftar pengajuan</a>
      </header>
      <main className="content letter-preview" id="content">
        <div className="letter-toolbar">
          <a className="task-back" href={isPic ? `/pengajuan?review=${id}#review-title` : "/pengajuan#daftar"}>
            <ArrowLeft size={17} aria-hidden="true" /> {isPic ? "Kembali ke ruang review" : "Kembali ke pengajuan"}
          </a>
        </div>
        <header className="letter-overview">
          <p className="eyebrow">{isPic ? "Ruang PIC" : "Ruang santri"}</p>
          <h1>Surat pengantar</h1>
          <p>{group.institution}</p>
          <dl>
            <div><dt>Nomor surat</dt><dd>{number}</dd></div>
            <div><dt>Disetujui PIC</dt><dd>{Number.isFinite(approvedTime) ? dateFormat.format(approvedTime) : "Tanggal belum tercatat"}</dd></div>
          </dl>
        </header>
        {isPic && released && !demo && issuance?.state === "issued" && (
          <section className="letter-delivery" aria-labelledby="preparation-title">
            <h2 id="preparation-title">Berkas untuk PIC</h2>
            <div className="letter-actions">
              <a className="secondary" href={`/pengajuan/surat/docx?id=${id}`}>Unduh Word (.docx)</a>
              {issuance.googleDocId && <a className="secondary" href={`https://docs.google.com/document/d/${encodeURIComponent(issuance.googleDocId)}/edit`} target="_blank" rel="noreferrer">Buka Google Docs</a>}
            </div>
          </section>
        )}
        <section id="pengiriman" className="letter-delivery" aria-labelledby="delivery-title">
          <h2 id="delivery-title">{status}</h2>
          {approvalNote && <p><strong>Catatan ACC dari PIC</strong> · {approvalNote}</p>}
          {deliveryMessage && <p className="feedback" role="status">{deliveryMessage}</p>}
          {released ? (
            <>
              <p className="letter-step-note">
                {isPic
                  ? "Surat pengantar sudah diterbitkan. Pantau balasan mitra dan konfirmasi jadwal pada halaman review."
                  : "Langkah berikutnya: kirim surat pengantar ke mitra, lalu catat balasan mitra di halaman jadwal."}
              </p>
              <div className="letter-actions">
                <a className="primary" href={`/pengajuan/surat/pdf?id=${id}`}>
                  <Download size={17} aria-hidden="true" /> {demo ? "Unduh PDF uji" : "Unduh PDF resmi"}
                </a>
                <a className="secondary" href={isPic ? `/pengajuan?review=${id}#jadwal-kegiatan` : `/pengajuan?jadwal=${id}#jadwal-kegiatan`}>
                  {isPic ? "Lihat jadwal" : "Catat balasan mitra"} <ArrowRight size={16} aria-hidden="true" />
                </a>
              </div>
            </>
          ) : isPic && (demo || (letterSequence !== null && Boolean(group.memberDetails?.length))) ? (
            <PendingForm action="/pengajuan/surat/terbit" method="post">
              <input type="hidden" name="id" value={id} />
              {!deliveryMessage && issuance?.state === "signature-required" && <p className="feedback" role="status">{deliveryMessages["signature-required"]}</p>}
              {!deliveryMessage && issuance?.state === "failed" && <p className="feedback" role="status">{deliveryMessages.failed}</p>}
              {!deliveryMessage && issuance?.state === "reconnect" && <p className="feedback" role="status">{deliveryMessages.reconnect}</p>}
              <div className="letter-actions">
                {issuance?.state === "reconnect" && <a className="secondary" href="/pengajuan#google">Koneksi Google</a>}
                <SubmitButton className="primary" pendingLabel="Menerbitkan…">{issuance ? "Coba terbitkan lagi" : "Terbitkan surat"}</SubmitButton>
              </div>
            </PendingForm>
          ) : (
            <p>{isPic ? letterSequence === null ? "Pengajuan ini belum memiliki nomor surat." : deliveryMessages.legacy
              : "PIC sudah menyetujui pengajuanmu. PDF akan tersedia setelah surat terbit."}</p>
          )}
        </section>
        {isPic && demo && <article className="letter-paper" aria-labelledby="letter-title">
          <p className="letter-simulation">SIMULASI · BELUM DISAHKAN</p>
          <h2 id="letter-title">Surat Pengantar Kegiatan</h2>
          <p className="letter-date">
            {Number.isFinite(approvedTime) ? `Tanggal persetujuan PIC: ${dateFormat.format(approvedTime)}` : "Tanggal persetujuan PIC belum tercatat"}
          </p>
          <dl className="letter-metadata">
            <dt>Nomor</dt><dd>{number}</dd>
            <dt>Lampiran</dt><dd>Pengajuan Kegiatan {copy.program}</dd>
            <dt>Perihal</dt><dd>Permohonan Melaksanakan Kegiatan {copy.program}</dd>
          </dl>
          <p><strong>Kepada Yth.</strong><br />{copy.recipient}</p>
          <p>Assalamualaikum warahmatullahi wabarakatuh.</p>
          <p>{copy.opening[0]}<em>{copy.opening[1]}</em></p>
          <p>{copy.introduction[0]}<em>{copy.introduction[1]}</em>{copy.introduction[2]}<em>{copy.introduction[3]}</em>{copy.introduction[4]}</p>
          <p>{copy.participants}</p>
          <div className="letter-table-wrap">
            <table aria-label="Daftar anggota kelompok">
              <thead><tr><th scope="col">No</th><th scope="col">Nama</th><th scope="col">Kelas</th><th scope="col">NIS</th><th scope="col">NISN</th></tr></thead>
              <tbody>
                {copy.rows.map((row, index) => (
                  <tr key={index}><td>{index + 1}</td><td>{row[0]}</td><td>{row[1]}</td><td>{row[2]}</td><td>{row[3]}</td></tr>
                ))}
                {group.members.length === 0 && <tr><td colSpan={5}>Daftar anggota belum tercatat.</td></tr>}
              </tbody>
            </table>
          </div>
          <p>{copy.closing[0]}<strong>{copy.closing[1]}</strong>{copy.closing[2]}</p>
          <p>Wassalamualaikum warahmatullahi wabarakatuh.</p>
          <p className="letter-signoff">Hormat kami,<br />Kepala SMK IDN BOGOR,<br />Beny Fitriyanto, S.S.<br /><strong>Belum disahkan</strong></p>
        </article>}
      </main>
    </div>
  );
}
