import type { GroupSnapshot } from "@/db/schema";

export function letterCopy(data: GroupSnapshot) {
  const visit = data.program === "visit";
  const program = visit ? "Visit Industri / Institusi" : "IDN Mengajar";
  const purpose = visit
    ? ", melalui kegiatan kunjungan ke instansi tujuan."
    : ", yang diawali dengan kegiatan survei dan observasi sekolah sebagai tahap persiapan pelaksanaan.";
  const rows = data.memberDetails?.map(({ name, className, nis, nisn }) => [name, className, nis, nisn])
    ?? data.members.map((name) => [name, "", "", ""]);
  return {
    program,
    opening: [
      "Puji dan syukur kita panjatkan ke hadirat Allah Subhanahu wa Ta’ala. Shalawat serta salam semoga senantiasa tercurah kepada junjungan kita, Nabi Muhammad ",
      "shallallahu ‘alaihi wasallam.",
    ],
    introduction: [
      "Dalam rangka pengenalan kurikulum di SMK IDN BOGOR serta untuk meningkatkan ",
      "technical skill",
      " peserta di bidang teknologi dan informasi yang dapat menunjang kesiapan mereka di dunia kerja, sekaligus sebagai sarana membangun relasi dengan IDN ",
      "Talents",
      `, maka SMK IDN bermaksud mengadakan program bertajuk "${program}"${purpose}`,
    ],
    participants: "Adapun peserta yang mengajukan izin untuk kegiatan tersebut adalah sebagai berikut :",
    closing: [
      `Sehubungan dengan hal tersebut, kami memohon kepada Bapak/Ibu untuk berkenan memberikan izin serta mendukung pelaksanaan program "${program}" di `,
      data.institution,
      ". Demikian surat ini kami sampaikan. Atas perhatian dan kerja sama Bapak/Ibu, kami ucapkan terima kasih.",
    ],
    recipient: `Pimpinan ${data.institution}`,
    rows,
  };
}
