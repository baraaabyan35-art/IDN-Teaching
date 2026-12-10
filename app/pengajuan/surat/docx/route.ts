import { Buffer } from "node:buffer";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { requireWorkspaceUser } from "@/app/workspace-auth";
import { demoStudentId } from "@/lib/demo-student";
import { formatLetterNumber } from "@/lib/letter-number";
import { programs } from "@/lib/pilot";
import { readApprovedLetter } from "../approved-letter";
import { readIssuedDocx } from "../issuance-store";
import { wordMime } from "./official";
import template from "./surat-simulasi.docx?url&inline";

const dateFormat = new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeZone: "Asia/Jakarta" });
const xmlEntities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;" };

function xmlText(value: string) {
  return Array.from(value).filter((symbol) => {
    const point = symbol.codePointAt(0)!;
    return point >= 0x20 && !(point >= 0xd800 && point <= 0xdfff) && point !== 0xfffe && point !== 0xffff;
  }).join("").replace(/[&<>]/g, (symbol) => xmlEntities[symbol]);
}

export async function GET(request: Request) {
  const user = await requireWorkspaceUser();
  if (user.role !== "pic") return new Response(null, { status: 404 });
  const id = new URL(request.url).searchParams.get("id") ?? "";
  const approved = await readApprovedLetter(id, user);
  if (!approved) return new Response(null, { status: 404 });

  const docx = await readIssuedDocx(id, approved.version);
  if (approved.ownerId !== demoStudentId && docx) {
    return new Response(Uint8Array.from(Buffer.from(docx, "base64")), {
      headers: {
        "Content-Type": wordMime,
        "Content-Disposition": 'attachment; filename="surat-pengantar-idn.docx"',
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  const { data, approvedAt, letterSequence } = approved;
  const program = data.program && Object.hasOwn(programs, data.program)
    ? programs[data.program as keyof typeof programs]
    : "IDN Mengajar";
  const time = approvedAt ? Date.parse(approvedAt) : NaN;
  const fields: Record<string, string> = {
    DATE: Number.isFinite(time) ? `Bogor, ${dateFormat.format(time)}` : "Bogor, tanggal belum tercatat",
    NUMBER: approved.ownerId === demoStudentId ? "UJI" : (formatLetterNumber(letterSequence, approvedAt) ?? "Belum diberi nomor"),
    PROGRAM: program,
    RECIPIENT: `Pimpinan ${data.institution}`,
    INSTITUTION: data.institution,
    INTRO: `Dalam rangka pelaksanaan kegiatan ${program}, SMK IDN Bogor mengajukan permohonan izin untuk berkegiatan di ${data.institution}.`,
  };
  const files = unzipSync(Buffer.from(template.slice(template.indexOf(",") + 1), "base64"));
  const document = strFromU8(files["word/document.xml"])
    .replace(/<w:tr(?:\s[^>]*)?>[\s\S]*?<\/w:tr>/g, (row) => {
      const member = row.match(/\[\[IDN_MEMBER_([1-5])\]\]/);
      return member && !data.members[Number(member[1]) - 1] ? "" : row;
    })
    .replace(/\[\[IDN_([A-Z]+|MEMBER_([1-5]))\]\]/g, (_, field: string, member?: string) =>
      xmlText(member ? data.members[Number(member) - 1] ?? "" : fields[field]));
  files["word/document.xml"] = strToU8(document);

  return new Response(new Uint8Array(zipSync(files)), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": 'attachment; filename="simulasi-surat-pengantar-idn.docx"',
      "Cache-Control": "private, no-store",
    },
  });
}


