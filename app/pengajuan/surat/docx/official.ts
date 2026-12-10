import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { formatLetterNumber } from "@/lib/letter-number";
import type { readApprovedLetter } from "../approved-letter";
import { letterCopy } from "../letter-copy";

const dateFormat = new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeZone: "Asia/Jakarta" });
const xmlEntities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;" };
export const wordMime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

function xmlText(value: string) {
  return Array.from(value).filter((symbol) => {
    const point = symbol.codePointAt(0)!;
    return point >= 0x20 && !(point >= 0xd800 && point <= 0xdfff) && point !== 0xfffe && point !== 0xffff;
  }).join("").replace(/[&<>]/g, (symbol) => xmlEntities[symbol]);
}

export function renderOfficialDocx(approved: NonNullable<Awaited<ReturnType<typeof readApprovedLetter>>>, source: Uint8Array) {
  const { data, approvedAt, letterSequence } = approved;
  const number = formatLetterNumber(letterSequence, approvedAt);
  if (!number || !approvedAt) throw new Error("Official letter number unavailable");

  const files = unzipSync(source);
  const copy = letterCopy(data);
  let document = strFromU8(files["word/document.xml"]);
  if (data.program === "visit") {
    document = document.replaceAll("IDN Mengajar", "Visit Industri / Institusi")
      .replace("yang diawali dengan kegiatan survei dan observasi sekolah sebagai tahap persiapan pelaksanaan.",
        "melalui kegiatan kunjungan ke instansi tujuan.");
  }
  document = document
    .replace(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g, (paragraph) => paragraph.includes(">Kelas</w:t>")
      ? paragraph.replace("<w:rPr/></w:pPr>", '<w:jc w:val="center"/><w:rPr/></w:pPr>')
      : paragraph)
    .replace(/<w:tr(?:\s[^>]*)?>[\s\S]*?<\/w:tr>/g, (row) => {
      const member = row.match(/\(nama siswa ([1-5])\)/);
      return member && !copy.rows[Number(member[1]) - 1] ? "" : row;
    })
    .replace(/\(tempat tanggal hari ini\)|\(no surat otomatis\)|\(jabatan\) \(sekolah\)| di \(<\/w:t>|Sekolah\) |\((nama|kelas|NIS|NISN) siswa ([1-5])\)/g,
      (placeholder: string, field?: string, index?: string) => {
        switch (placeholder) {
          case "(tempat tanggal hari ini)": return `Bogor, ${dateFormat.format(new Date(approvedAt))}`;
          case "(no surat otomatis)": return xmlText(number);
          case "(jabatan) (sekolah)": return xmlText(copy.recipient);
          case " di (</w:t>": return " di </w:t>";
          case "Sekolah) ": return `${xmlText(data.institution)}. `;
          default: {
            const column = ["nama", "kelas", "NIS", "NISN"].indexOf(field ?? "");
            return xmlText(copy.rows[Number(index) - 1]?.[column] ?? "");
          }
        }
      });
  files["word/document.xml"] = strToU8(document);
  return new Uint8Array(zipSync(files));
}
