import { ArrowUpRight, Building2, ChevronDown, GraduationCap, Laptop, MessageCircle, School } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { programs } from "@/lib/pilot";
import "./home.css";

const choices = [
  { id: "visit", icon: Building2, limit: "Maks. 2 santri", text: "Kunjungi perusahaan atau institusi mitra bersama maksimal 2 santri." },
  { id: "mengajar-pertama", icon: School, limit: "Maks. 5 santri", text: "Kenalkan keterampilan digital dasar di sekolah mitra." },
  { id: "mengajar-lanjutan", icon: Laptop, limit: "Maks. 5 santri", text: "Lanjutkan materi dan praktik bersama sekolah mitra." },
] as const;

const steps = [
  ["Isi pengajuan", "Tentukan kegiatan, tulis tujuan, lalu pilih anggota kelompok."],
  ["Unduh surat pengantar", "Setelah PIC menyetujui dan surat terbit, unduh PDF untuk dikirim ke mitra."],
  ["Konfirmasi jadwal & izin", "Catat balasan mitra, ajukan tanggal ke PIC, lalu lengkapi surat izin & laporan."],
];

const faqs = [
  ["Bagaimana cara mendapat akun?", "PIC membuat akun santri dan mengirim tautan aktivasi lewat chat pribadi."],
  ["Berapa orang yang bisa ikut?", "Maksimal dua santri untuk Visit dan lima untuk kegiatan Mengajar, termasuk perwakilan."],
  ["Bagaimana jika pengajuan perlu diperbaiki?", "Buka pengajuan dan ikuti catatan PIC. Perbaiki draf, lalu kirim ulang."],
];

export default function Home() {
  return (
    <div className="home">
      <header className="home-header nav">
        <div className="wrap home-wrap home-nav">
          <a className="skip-link" href="#beranda">Lewati ke isi</a>
          <Link className="home-brand" href="/" aria-label="IDN Teaching, beranda">
            <Image src="/idn-logo.png" width={36} height={36} alt="" unoptimized />
            <strong>IDN Teaching</strong>
          </Link>
          <nav aria-label="Navigasi utama">
            <a href="#program">Program</a><a href="#panduan">Panduan</a><a href="#bantuan">Bantuan</a>
          </nav>
          <a className="home-button" href="/pengajuan">Ruang pengajuan</a>
        </div>
      </header>
      <main id="beranda">
        <section className="hero home-hero" data-enter="" aria-labelledby="judul-beranda">
          <div className="wrap home-wrap hero-grid">
            <div className="hero-text">
              <p className="home-school"><GraduationCap size={19} aria-hidden="true" /> SMK IDN Bogor</p>
              <h1 id="judul-beranda">Pengajuan kegiatan santri</h1>
              <p className="hero-summary">Ajukan Visit atau kegiatan Mengajar, urus surat pengantar, dan konfirmasi jadwal dengan PIC.</p>
              <div className="hero-cta-row">
                <a className="home-button hero-primary-cta" href="/pengajuan?baru=1">Ajukan kegiatan</a>
                <a className="home-text-link" href="#panduan">Lihat alur pengajuan <ArrowUpRight size={17} aria-hidden="true" /></a>
              </div>
            </div>
            <div className="app-frame" id="program">
              <h2>Pilih kegiatan</h2>
              <ul className="program-grid">
                {choices.map(({ id, icon: Icon, limit, text }) => (
                  <li key={id}>
                    <a className="program-card" href={`/pengajuan?program=${id}#formulir`}>
                      <span className="home-program-icon" aria-hidden="true"><Icon size={21} /></span>
                      <div className="home-program-copy">
                        <div className="home-program-title">
                          <h3>{programs[id]}</h3>
                          <span className="home-program-limit">{limit}</span>
                        </div>
                        <p>{text}</p>
                      </div>
                      <ArrowUpRight size={20} aria-hidden="true" />
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
        <section className="home-guide" id="panduan">
          <div className="wrap home-wrap guide-layout">
            <div><h2>Alur pengajuan</h2>
              <p>Perwakilan mengurus satu pengajuan untuk seluruh kelompok.</p>
            </div>
            <ol className="guide-list">
              {steps.map(([title, description], index) => (
                <li key={title}><span aria-hidden="true">0{index + 1}</span><div><h3>{title}</h3><p>{description}</p></div></li>
              ))}
            </ol>
          </div>
        </section>
        <section className="home-help" id="bantuan">
          <div className="wrap home-wrap help-layout">
            <div><h2>Bantuan akun</h2>
              <a className="home-text-link" href="https://wa.me/6281586735370">
                <MessageCircle size={19} aria-hidden="true" /> WhatsApp PIC · +62 815-8673-5370
              </a>
            </div>
            <div className="faq-list">
              {faqs.map(([question, answer]) => <details key={question}>
                <summary>{question}<ChevronDown size={19} aria-hidden="true" /></summary><p>{answer}</p>
              </details>)}
            </div>
          </div>
        </section>
      </main>
      <footer className="home-footer closing">
        <div className="wrap home-wrap"><strong>IDN Teaching</strong><span>SMK IDN Bogor</span></div>
      </footer>
    </div>
  );
}
