import { programs } from "./pilot";

export function accountProgram(program: unknown) {
  return typeof program === "string" && Object.hasOwn(programs, program) ? program as keyof typeof programs : "";
}

export function accountPath(path: "/masuk" | "/atur-sandi" | "/pengajuan", selectedProgram: unknown, failed = false) {
  const program = accountProgram(selectedProgram);
  const query = new URLSearchParams();
  if (program) query.set("program", program);
  if (failed) query.set("gagal", "1");
  return path + (query.size ? "?" + query.toString() : "") + (path === "/pengajuan" && program ? "#formulir" : "");
}
