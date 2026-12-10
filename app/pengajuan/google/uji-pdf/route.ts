import { picUser } from "@/app/workspace-auth";
import { neonDb } from "@/db/neon";
import { accountRedirect, readAccountForm } from "@/lib/account-request";
import { googleOAuthConfig, refreshGoogleAccess } from "@/lib/google-letter-oauth";

import { Buffer } from "node:buffer";
import wordTemplate from "./templates/surat-uji.docx?url&inline";
import layoutPdf from "./templates/surat-uji.pdf?url&inline";

const title = "SIMULASI Surat Pengantar IDN Teaching";
const wordMime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

function bundledFile(url: string) {
  return Uint8Array.from(Buffer.from(url.slice(url.indexOf(",") + 1), "base64"));
}

function downloadPdf(pdf: Uint8Array<ArrayBuffer>, filename: string) {
  return new Response(pdf, {
    headers: { "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "private, no-store" },
  });
}

export async function POST(request: Request) {
  const pic = await picUser();
  if (!pic?.session) return new Response(null, { status: 403 });
  const form = await readAccountForm(request);
  const format = form?.get("format") ?? "reference";
  if (!form || (format !== "reference" && format !== "google")) return new Response(null, { status: 400 });
  if (form.get("format") === "reference") return downloadPdf(bundledFile(layoutPdf), "simulasi-surat-idn.pdf");
  const reply = (status: string) => accountRedirect(`/pengajuan?google=${status}#google`);
  const failure = format === "google" ? "export-failed" : "pdf-failed";
  const config = googleOAuthConfig();
  const db = neonDb();
  if (!config || !db) return reply("setup");
  const [connection] = await db`SELECT encrypted_refresh_token FROM public.google_letter_connection
    WHERE id = 1 AND account_id = ${pic.userId} AND email = ${config.email}`;
  if (!connection) return reply("reconnect");

  let accessToken: string | null;
  try {
    accessToken = await refreshGoogleAccess(config, connection.encrypted_refresh_token);
  } catch {
    return reply(failure);
  }
  if (!accessToken) return reply("reconnect");
  const boundary = "idn-letter-template-" + crypto.randomUUID();
  const metadata = JSON.stringify({ name: title, mimeType: "application/vnd.google-apps.document" });
  const upload = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`,
    `--${boundary}\r\nContent-Type: ${wordMime}\r\n\r\n`,
    bundledFile(wordTemplate),
    `\r\n--${boundary}--\r\n`,
  ]);

  try {
    const created = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,mimeType", {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": `multipart/related; boundary=${boundary}` },
      body: upload,
    });
    if (created.status === 401) return reply("reconnect");
    if (!created.ok) return reply(failure);
    const doc = await created.json() as { id?: string; mimeType?: string };
    if (!doc.id || doc.mimeType !== "application/vnd.google-apps.document") return reply(failure);

    if (format === "reference") return downloadPdf(bundledFile(layoutPdf), "simulasi-surat-idn.pdf");
    const url = new URL(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(doc.id)}/export`);
    url.searchParams.set("mimeType", "application/pdf");
    // A new Drive document can be visible to the upload API before export is ready.
    for (const delay of [0, 800, 2000]) {
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
      const exported = await fetch(url, {
        headers: { Authorization: `Bearer ${accessToken}` },
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      });
      if (exported.status === 401) return reply("reconnect");
      if (exported.ok) {
        const pdf = new Uint8Array(await exported.arrayBuffer());
        if (new TextDecoder().decode(pdf.subarray(0, 5)) === "%PDF-") {
          return downloadPdf(pdf, "simulasi-surat-google-docs.pdf");
        }
      } else {
        await exported.body?.cancel();
        console.warn("Google Drive pilot PDF export", { httpStatus: exported.status });
        if (![403, 404, 409, 429, 500, 502, 503, 504].includes(exported.status)) break;
      }
    }
    return reply(failure);
  } catch {
    return reply(failure);
  }
}

