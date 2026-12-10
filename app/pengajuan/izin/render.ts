import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont } from "pdf-lib";
import { formatLetterNumber } from "@/lib/letter-number";
import kop from "../surat/draf-pdf/assets/kop-idn.jpg?url&inline";
import regularFont from "../surat/draf-pdf/assets/Tinos-Regular.ttf?url&inline";
import boldFont from "../surat/draf-pdf/assets/Tinos-Bold.ttf?url&inline";
import type { PermitCase } from "./permit-case";

const dateLabel = new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeZone: "Asia/Jakarta" });
const ink = rgb(0.09, 0.12, 0.16);
const rule = rgb(0.45, 0.5, 0.56);
const tint = rgb(0.94, 0.96, 0.98);
const left = 49;
const width = 497;
const fontSize = 11;
const lineHeight = 14;

export function permitDateRange(schedule: PermitCase["schedule"]) {
  if (!schedule.startDate) return "";
  const first = dateLabel.format(new Date(`${schedule.startDate}T00:00:00+07:00`));
  if (!schedule.endDate || schedule.startDate === schedule.endDate) return first;
  return `${first} – ${dateLabel.format(new Date(`${schedule.endDate}T00:00:00+07:00`))}`;
}

export async function renderTeachingPermit(context: PermitCase, plan: NonNullable<PermitCase["plan"]>) {
  const { schedule, letter, members } = context;
  const pdf = await PDFDocument.create();
  pdf.setTitle("Permohonan Izin Keasramaan — IDN Mengajar");
  pdf.registerFontkit(fontkit);
  const [regular, bold, header] = await Promise.all([
    pdf.embedFont(regularFont, { subset: true }),
    pdf.embedFont(boldFont, { subset: true }),
    pdf.embedJpg(kop),
  ]);
  const supported = new Set(regular.getCharacterSet());
  let page = pdf.addPage([595, 842]);
  let y = 0;
  function clean(text: string) {
    return Array.from(text.normalize("NFC").replace(/\s+/gu, " "), (character) =>
      supported.has(character.codePointAt(0)!) ? character : "□").join("");
  }
  function lines(text: string, span: number, font: PDFFont) {
    const output: string[] = [];
    let line = "";
    for (const word of clean(text).split(" ")) {
      const next = line ? line + " " + word : word;
      if (font.widthOfTextAtSize(next, fontSize) <= span) {
        line = next;
        continue;
      }
      if (line) output.push(line);
      if (font.widthOfTextAtSize(word, fontSize) <= span) {
        line = word;
        continue;
      }
      line = "";
      for (const character of word) {
        if (font.widthOfTextAtSize(line + character, fontSize) > span) {
          output.push(line);
          line = "";
        }
        line += character;
      }
    }
    return [...output, line];
  }
  function draw(text: string, x: number, baseline: number, font = regular) {
    if (text) page.drawText(text, { x, y: baseline, font, size: fontSize, color: ink });
  }
  function paragraph(text: string, font = regular) {
    for (const line of lines(text, width, font)) {
      draw(line, left, y, font);
      y -= lineHeight;
    }
  }
  function letterhead() {
    const w = 420;
    const h = w * header.height / header.width;
    page.drawImage(header, { x: (595 - w) / 2, y: 823 - h, width: w, height: h });
    y = 805 - h;
    if (schedule.isDemo) paragraph("SIMULASI · DATA FIKTIF", bold);
  }
  function tableRow(cells: string[], columns: number[], options: {
    heading?: boolean; minHeight?: number; center?: number[]; bottom?: boolean;
  } = {}) {
    const font = options.heading ? bold : regular;
    const wrapped = cells.map((cell, index) => lines(cell, columns[index] - 12, font));
    const height = Math.max(options.minHeight ?? 24, Math.max(...wrapped.map((cell) => cell.length)) * lineHeight + 8);
    let x = left;
    for (const [index, span] of columns.entries()) {
      page.drawRectangle({ x, y: y - height, width: span, height, borderColor: rule, borderWidth: 0.6,
        color: options.heading ? tint : undefined });
      for (const [line, value] of (wrapped[index] ?? []).entries()) {
        const offset = options.center?.includes(index) ? (span - font.widthOfTextAtSize(value, fontSize)) / 2 : 6;
        const baseline = options.bottom
          ? y - height + 9 + ((wrapped[index]?.length ?? 1) - 1 - line) * lineHeight
          : y - 15 - line * lineHeight;
        draw(value, x + offset, baseline, font);
      }
      x += span;
    }
    y -= height;
  }

  letterhead();
  const confirmedAt = schedule.confirmedAt;
  const dated = confirmedAt ? dateLabel.format(new Date(confirmedAt)) : "";
  const number = schedule.isDemo ? formatLetterNumber(0, confirmedAt)?.replace(/^000\//, "UJI/") : null;
  const cityDate = `Bogor, ${dated}`;
  draw(cityDate, left + width - regular.widthOfTextAtSize(cityDate, fontSize), y);
  y -= 23;
  for (const [label, value] of [
    ["Nomor", number ?? "____________________________"],
    ["Lampiran", "Persetujuan Wali Kelas & Guru Produktif"],
    ["Perihal", "PERMOHONAN IZIN KEASRAMAAN"],
  ]) {
    draw(label, left, y);
    draw(": " + value, left + 61, y, label === "Perihal" ? bold : regular);
    y -= lineHeight;
  }
  y -= 8;
  paragraph("Yth.");
  paragraph("Kepala Asrama IDN Boarding School Jonggol");
  paragraph("di tempat");
  y -= 8;
  paragraph("Bismillah");
  paragraph("Assalamualaikum warahmatullahi wabarakatuh");
  paragraph("Puji serta syukur kita panjatkan kehadirat Allah Subhanahu wa ta’ala. Shalawat serta salam semoga tetap tercurah kepada baginda Rasulullah shallallahu ‘alaihi wasallam.");
  paragraph("Dalam rangka mewujudkan program IDN Mengajar untuk siswa-siswa SMK IDN, maka dengan ini kami memohon kepada keasramaan untuk mengizinkan siswa-siswa di bawah ini:");
  y -= 4;
  const studentColumns = [28, 199, 84, 85, 101];
  const studentCenter = [0, 2, 3, 4];
  tableRow(["No", "Nama", "Kelas", "NIS", "NISN"], studentColumns, { heading: true, center: studentCenter });
  members.forEach((member, index) => tableRow(
    [String(index + 1), member.name, member.className, member.nis, member.nisn], studentColumns, { center: studentCenter }));
  y -= 16;
  paragraph("Untuk Melaksanakan IDN Mengajar yang InsyaAllah akan dilaksanakan pada:");
  paragraph(`Tanggal Pelaksanaan : ${permitDateRange(schedule)}`);
  paragraph(`Alamat Sekolah          : ${letter.data.institution}`);
  y -= 4;
  paragraph("Demikian surat ini kami sampaikan. Atas perhatian dan kerja sama yang diberikan, kami ucapkan terima kasih.");
  paragraph("Wassalamualaikum warahmatullahi wabarakatuh");
  if (y < 49) {
    // Keep the signature annex on page two even when the student names wrap.
    const { width: pageWidth, height: pageHeight } = page.getSize();
    const scale = (pageHeight - 49) / (pageHeight - y);
    page.scaleContent(scale, scale);
    page.translateContent(pageWidth * (1 - scale) / 2, pageHeight * (1 - scale));
  }

  const teacherColumns = [203, 137, 157];
  function teacherPage(first: boolean) {
    page = pdf.addPage([595, 842]);
    letterhead();
    if (first) {
      const signatureColumns = [161, 161, 175];
      const signatureCenter = [0, 1, 2];
      y -= 5;
      tableRow(["Kepala SMK IDN", "Koordinator Asrama", "Penanggung Jawab Program"],
        signatureColumns, { center: signatureCenter });
      tableRow(["Beny Fitriyanto, S.S.", "Hendra Rauzal S.pd", "Moh Alfani Syahri"],
        signatureColumns, { minHeight: 55, center: signatureCenter, bottom: true });
      y -= 19;
    }
    paragraph("Persetujuan Wali Kelas & Guru Produktif", bold);
    paragraph(letter.data.institution);
    paragraph(permitDateRange(schedule));
    y -= 9;
    tableRow(["Nama", "Jabatan", "Tanda Tangan"], teacherColumns, { heading: true, center: [2] });
  }
  teacherPage(true);
  for (const teacher of plan.teachers) {
    const height = Math.max(43, Math.max(lines(teacher.name, 191, regular).length,
      lines(teacher.position, 125, regular).length) * lineHeight + 8);
    if (y - height < 49) teacherPage(false);
    tableRow([teacher.name, teacher.position, ""], teacherColumns, { minHeight: 43 });
  }
  return pdf.save();
}
