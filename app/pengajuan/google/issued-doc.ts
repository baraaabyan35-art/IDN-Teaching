import { Buffer } from "node:buffer";

const docsMime = "application/vnd.google-apps.document";
const wordMime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const driveApi = "https://www.googleapis.com/drive/v3/files";

export class GoogleLetterReconnect extends Error {}
export class GoogleLetterUploadRejected extends Error {}

async function driveRequest(accessToken: string, url: string | URL, options?: RequestInit) {
  const headers = new Headers(options?.headers);
  headers.set("Authorization", `Bearer ${accessToken}`);
  const result = await fetch(url, { ...options, headers, redirect: "error", signal: AbortSignal.timeout(8000) });
  if (result.status === 401) {
    await result.body?.cancel();
    throw new GoogleLetterReconnect();
  }
  return result;
}

export async function findLetterDocument(accessToken: string, key: string) {
  const lookup = new URL(driveApi);
  lookup.searchParams.set("q", `trashed = false and appProperties has { key='idnIssuance' and value='${key}' }`);
  lookup.searchParams.set("fields", "nextPageToken,files(id,mimeType)");
  const found = await driveRequest(accessToken, lookup);
  if (!found.ok) throw new Error("Letter document lookup failed");
  const { files, nextPageToken } = await found.json() as { files: { id: string; mimeType: string }[]; nextPageToken?: string };
  if (nextPageToken || files.length > 1) throw new Error("Duplicate letter documents");
  if (files[0]?.mimeType === docsMime && files[0].id) return files[0].id;
  if (files.length) throw new Error("Unexpected letter document");

  return null;
}

export async function createLetterDocument(accessToken: string, key: string, title: string, source: Uint8Array<ArrayBuffer>) {
  const boundary = "idn-" + crypto.randomUUID();
  const metadata = JSON.stringify({ name: title, mimeType: docsMime, appProperties: { idnIssuance: key } });
  const result = await driveRequest(accessToken, "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,mimeType", {
    method: "POST",
    headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
    body: new Blob([
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`,
      `--${boundary}\r\nContent-Type: ${wordMime}\r\n\r\n`,
      source, `\r\n--${boundary}--\r\n`,
    ]),
  });
  if ([400, 403, 404, 413, 429].includes(result.status)) {
    await result.body?.cancel();
    throw new GoogleLetterUploadRejected();
  }
  if (!result.ok) throw new Error("Letter document upload failed");
  const doc = await result.json() as { id?: string; mimeType?: string };
  if (!doc.id || doc.mimeType !== docsMime) throw new Error("Unexpected letter document");
  return doc.id;
}

export async function exportLetterPdf(accessToken: string, docId: string) {
  const url = new URL(`${driveApi}/${encodeURIComponent(docId)}/export`);
  url.searchParams.set("mimeType", "application/pdf");
  for (const delay of [0, 800, 2000]) {
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    const result = await driveRequest(accessToken, url);
    if (result.ok) {
      const pdf = Buffer.from(await result.arrayBuffer());
      if (pdf.length <= 1024 * 1024 && pdf.subarray(0, 5).toString() === "%PDF-" &&
          pdf.subarray(-1024).toString().trimEnd().endsWith("%%EOF")) return pdf;
    } else {
      await result.body?.cancel();
      if (![403, 404, 409, 429, 500, 502, 503, 504].includes(result.status)) break;
    }
  }
  throw new Error("Letter PDF export failed");
}

