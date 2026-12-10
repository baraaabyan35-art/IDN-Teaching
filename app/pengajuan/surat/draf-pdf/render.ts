import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont } from "pdf-lib";
import type { GroupSnapshot } from "@/db/schema";
import { formatLetterNumber } from "@/lib/letter-number";
import { letterCopy } from "../letter-copy";
import kop from "./assets/kop-idn.jpg?url&inline";
import regularFont from "./assets/Tinos-Regular.ttf?url&inline";
import boldFont from "./assets/Tinos-Bold.ttf?url&inline";
import italicFont from "./assets/Tinos-Italic.ttf?url&inline";

const approvalDate = new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeZone: "Asia/Jakarta" });
const size = 12;
const lineHeight = 15;
const left = 72;
const right = 568;

type Run = { text: string; font: PDFFont };
type Letter = {
  data: GroupSnapshot;
  approvedAt: string | null;
  letterSequence: number | null;
};

export async function renderDraftPdf({ data, approvedAt, letterSequence }: Letter, demo: boolean) {
  const document = await PDFDocument.create();
  document.setTitle("Surat Pengantar IDN Teaching");
  document.registerFontkit(fontkit);
  const [regular, bold, italic, header] = await Promise.all([
    document.embedFont(regularFont, { subset: true }),
    document.embedFont(boldFont, { subset: true }),
    document.embedFont(italicFont, { subset: true }),
    document.embedJpg(kop),
  ]);
  const page = document.addPage([612, 936]);
  const headerWidth = 450;
  const headerHeight = headerWidth * header.height / header.width;
  page.drawImage(header, { x: left, y: 936 - 18 - headerHeight, width: headerWidth, height: headerHeight });

  const ink = rgb(0.08, 0.08, 0.08);
  const copy = letterCopy(data);
  const charset = new Set(regular.getCharacterSet());
  for (const field of [copy.recipient, data.institution, ...copy.rows.flat()]) {
    for (const char of field.normalize("NFC")) {
      if (!/\s/u.test(char) && !charset.has(char.codePointAt(0)!)) {
        throw new Error("Unsupported letter character");
      }
    }
  }
  const width = (text: string, font: PDFFont) => font.widthOfTextAtSize(text, size);
  const draw = (text: string, x: number, y: number, font = regular) => {
    if (text) page.drawText(text, { x, y, font, size, color: ink });
  };
  let y = 774;
  const paragraph = (runs: Run[], start = left) => {
    let x = start;
    for (const run of runs) {
      for (const token of run.text.normalize("NFC").match(/\s+|\S+/gu) ?? []) {
        if (/^\s+$/u.test(token)) {
          if (x > start) x += width(" ", run.font);
          continue;
        }
        const tokenWidth = width(token, run.font);
        if (x + tokenWidth > right && x > start) { y -= lineHeight; x = start; }
        if (tokenWidth > right - start) {
          for (const char of token) {
            const charWidth = width(char, run.font);
            if (x + charWidth > right) { y -= lineHeight; x = start; }
            draw(char, x, y, run.font);
            x += charWidth;
          }
        } else {
          draw(token, x, y, run.font);
          x += tokenWidth;
        }
      }
    }
    y -= lineHeight;
  };
  const text = (value: string, font = regular) => paragraph([{ text: value, font }]);
  const { program } = copy;
  const date = approvedAt ? Date.parse(approvedAt) : NaN;
  const dateLabel = Number.isFinite(date) ? `Bogor, ${approvalDate.format(date)}` : "Bogor";
  const number = demo ? "UJI" : formatLetterNumber(letterSequence, approvedAt) ?? "Belum diberi nomor";
  draw(dateLabel, right - width(dateLabel, regular), y + 16);
  for (const [label, value] of [
    ["Nomor", number], ["Lampiran", `Pengajuan Kegiatan ${program}`],
    ["Perihal", `Permohonan Melaksanakan Kegiatan ${program}`],
  ]) {
    draw(label, left, y);
    paragraph([{ text: `: ${value}`, font: regular }], left + 74);
  }
  text(demo ? "SIMULASI UJI · BELUM DISAHKAN" : "DRAF · BELUM DISAHKAN", bold);
  y -= 10;
  text("Kepada Yth.");
  text(copy.recipient);
  y -= 10;
  text("Assalamualaikum warahmatullahi wabarakatuh.", italic);
  y -= 7;
  paragraph(copy.opening.map((text, index) => ({ text, font: index ? italic : regular })));
  y -= 7;
  paragraph(copy.introduction.map((text, index) => ({ text, font: index === 1 || index === 3 ? italic : regular })));
  y -= 7;
  text(copy.participants);

  const columns = [27, 214, 83, 85, 87];
  const rows = [["No", "Nama", "Kelas", "NIS", "NISN"], ...copy.rows.map((values, index) =>
    [`${index + 1}.`, ...values.map((value) => value.normalize("NFC").replace(/\s+/gu, " "))])];
  let top = y + 4;
  for (const row of rows) {
    const cells = row.map((value, index) => {
      const lines: string[] = [];
      let line = "";
      for (const char of value) {
        if (line && width(line + char, regular) > columns[index] - 12) {
          lines.push(line.trim());
          line = "";
        }
        line += char;
      }
      lines.push(line.trim());
      return lines;
    });
    const height = 8 + lineHeight * Math.max(...cells.map((lines) => lines.length));
    let x = left;
    cells.forEach((lines, index) => {
      const cellWidth = columns[index];
      page.drawRectangle({ x, y: top - height, width: cellWidth, height, borderColor: ink, borderWidth: 0.6 });
      lines.forEach((value, rowIndex) => {
        const inset = index === 1 ? 6 : (cellWidth - width(value, regular)) / 2;
        draw(value, x + inset, top - 15 - lineHeight * rowIndex);
      });
      x += cellWidth;
    });
    top -= height;
  }
  y = top - 22;
  paragraph(copy.closing.map((text, index) => ({ text, font: index === 1 ? bold : regular })));
  y -= 6;
  text("Wassalamualaikum warahmatullahi wabarakatuh.", italic);
  const signoff = 392;
  draw("Hormat kami,", signoff, y - 5);
  draw("Kepala SMK IDN BOGOR,", signoff, y - 20);
  draw("Beny Fitriyanto, S.S.", signoff, y - 72);
  draw("Belum disahkan", signoff, y - 88);
  if (y < 112) throw new Error("Draft letter exceeds the page");
  return new Uint8Array(await document.save());
}

