import { Buffer } from "node:buffer";
import { activityFileLimit } from "./activity-file-limit";
export { activityFileLimit } from "./activity-file-limit";

export type ActivityAttachment = { base64: string; type: string };

export async function readActivityFile(file: File): Promise<ActivityAttachment | null> {
  if (file.size === 0 || file.size > activityFileLimit) return null;
  const bytes = Buffer.from(await file.arrayBuffer());
  let type: string;
  if (bytes.subarray(0, 5).toString("ascii") === "%PDF-" &&
      bytes.subarray(-1024).toString("latin1").trimEnd().endsWith("%%EOF")) type = "application/pdf";
  else if (bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a") type = "image/png";
  else if (bytes.subarray(0, 3).toString("hex") === "ffd8ff" && bytes.subarray(-2).toString("hex") === "ffd9") type = "image/jpeg";
  else return null;
  return { type, base64: bytes.toString("base64") };
}

export function activityDownload(bytes: Uint8Array<ArrayBuffer>, type: string, name: string) {
  const extension = type === "application/pdf" ? "pdf" : type === "image/png" ? "png" : "jpg";
  return new Response(bytes, {
    headers: {
      "Content-Type": type,
      "Content-Disposition": `attachment; filename="${name}.${extension}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
