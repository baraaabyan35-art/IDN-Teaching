const jakartaCalendar = new Intl.DateTimeFormat("en-GB", {
  year: "numeric", month: "numeric", timeZone: "Asia/Jakarta",
});
const romanMonths = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];

export function formatLetterNumber(sequence: number | null, approvedAt: string | null) {
  const time = approvedAt ? Date.parse(approvedAt) : NaN;
  if (sequence === null || !Number.isFinite(time)) return null;
  const parts = jakartaCalendar.formatToParts(time);
  const month = Number(parts.find((part) => part.type === "month")?.value);
  const year = parts.find((part) => part.type === "year")?.value;
  return `${String(sequence).padStart(3, "0")}/SMKIDN/${romanMonths[month - 1]}/${year}`;
}
