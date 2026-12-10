import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { parse } from "csv-parse/sync";

export function normalizeUsername(value: unknown) {
  const name = typeof value === "string" ? value.trim().toLowerCase() : "";
  return /^[a-z0-9][a-z0-9._-]{2,39}$/.test(name) ? name : null;
}

export function rosterRow(usernameValue: unknown, nameValue: unknown) {
  const username = normalizeUsername(usernameValue);
  const name = typeof nameValue === "string" ? nameValue.trim() : "";
  if (!username || !name || name.length > 100 || /[\x00-\x1f\x7f]/.test(name)) return null;
  return { username, name };
}

export function parseRoster(content: string) {
  try {
    const header = content.replace(/^\uFEFF/, "").split(/\r?\n/, 1)[0];
    const rows: string[][] = parse(content, {
      bom: true, trim: true, skip_empty_lines: true, max_record_size: 512,
      delimiter: header.includes(";") ? ";" : ",",
    });
    if (rows.length < 2 || rows.length > 101 ||
        rows[0][0]?.toLowerCase() !== "username" || rows[0][1]?.toLowerCase() !== "nama" ||
        rows[0].length !== 2) return null;
    const accounts = rows.slice(1).map(([username, name]) => rosterRow(username, name));
    if (accounts.some((account) => account === null)) return null;
    const valid = accounts.filter((account) => account !== null);
    return new Set(valid.map(({ username }) => username)).size === valid.length ? valid : null;
  } catch {
    return null;
  }
}

export function secretToken() {
  return randomBytes(24).toString("hex");
}

export function digest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function temporaryPassword() {
  const password = randomBytes(16).toString("hex");
  return { password, hash: "temp:" + digest(password) };
}

function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 48 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  return `scrypt:${salt}:${(await derive(password, salt)).toString("hex")}`;
}

export async function verifyPassword(password: string, hash: string) {
  const [type, salt, key] = hash.split(":");
  if (type === "temp" && /^[a-f0-9]{64}$/.test(salt ?? "")) {
    return timingSafeEqual(Buffer.from(digest(password), "hex"), Buffer.from(salt, "hex"));
  }
  if (type !== "scrypt" || !/^[a-f0-9]{32}$/.test(salt ?? "") || !/^[a-f0-9]{64}$/.test(key ?? "")) return false;
  return timingSafeEqual(await derive(password, salt), Buffer.from(key, "hex"));
}
