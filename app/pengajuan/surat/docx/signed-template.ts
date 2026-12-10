import { Buffer } from "node:buffer";
import { strFromU8, unzipSync } from "fflate";

const bundles = import.meta.glob<string>("./template-resmi-disahkan.docx", { eager: true, query: "?url&inline", import: "default" });

export function approvedWordTemplate() {
  const asset = bundles["./template-resmi-disahkan.docx"];
  if (!asset) return null;
  try {
    const source = Buffer.from(asset.slice(asset.indexOf(",") + 1), "base64");
    const files = unzipSync(source);
    const document = strFromU8(files["word/document.xml"]);
    const relations = strFromU8(files["word/_rels/document.xml.rels"]);
    const signatureId = relations.match(/<Relationship Id="([^"]+)"[^>]+Target="media\/signoff-approved\.png"/)?.[1];
    const signature = files["word/media/signoff-approved.png"];
    if (!signatureId || !document.includes(`r:embed="${signatureId}"`) || !signature || signature.length < 100 ||
        !["(tempat tanggal hari ini)", "(no surat otomatis)", "(jabatan) (sekolah)",
      "(nama siswa 1)", "(kelas siswa 1)", "(NIS siswa 1)", "(NISN siswa 1)", "Beny Fitriyanto, S.S."].every((field) =>
      document.includes(field))) return null;
    return source;
  } catch {
    return null;
  }
}
