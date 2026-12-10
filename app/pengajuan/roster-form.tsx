"use client";

import { useRef, useState } from "react";

export type AccountRosterRow = { username: string; name: string };

export function RosterForm({ pending, onImport }: {
  pending: boolean;
  onImport: (file: File) => Promise<void>;
}) {
  const [preview, setPreview] = useState<{ file: File; rows: AccountRosterRow[] } | null>(null);
  const [message, setMessage] = useState("");
  const reading = useRef(0);

  async function read(file: File | undefined) {
    const revision = ++reading.current;
    setPreview(null);
    if (!file) { setMessage(""); return; }
    setMessage("Membaca spreadsheet…");
    try {
      if (file.size > 1_048_576) throw new Error("Berkas terlalu besar.");
      const rows = /\.xlsx$/i.test(file.name)
        ? await (await import("read-excel-file/browser")).readSheet(file, 1)
        : await (async () => {
          const { parse } = await import("csv-parse/browser/esm/sync");
          const text = await file.text();
          return parse(text, { bom: true, trim: true, skip_empty_lines: true, max_record_size: 512,
            delimiter: text.split(/\r?\n/, 1)[0].includes(";") ? ";" : "," }) as string[][];
        })();
      if (rows.length < 2 || rows.length > 101 || rows.some((row) => row.length !== 2) ||
          String(rows[0][0]).trim().toLowerCase() !== "username" || String(rows[0][1]).trim().toLowerCase() !== "nama") {
        throw new Error("Gunakan kolom username dan nama, maksimal 100 baris akun.");
      }
      const seen = new Set<string>();
      const accounts = rows.slice(1).map(([rawUsername, rawName], index) => {
        const username = typeof rawUsername === "string" || typeof rawUsername === "number" ? String(rawUsername).trim().toLowerCase() : "";
        const name = typeof rawName === "string" || typeof rawName === "number" ? String(rawName).trim() : "";
        if (!/^[a-z0-9][a-z0-9._-]{2,39}$/.test(username) || !name || name.length > 100 ||
            Array.from(name).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127) || seen.has(username)) {
          throw new Error(`Periksa nama dan username unik pada baris ${index + 2}.`);
        }
        seen.add(username);
        return { username, name };
      });
      const csv = "username,nama\r\n" + accounts.map(({ username, name }) =>
        `"${username}","${name.replaceAll('"', '""')}"`).join("\r\n");
      if (revision !== reading.current) return;
      setPreview({ file: new File([csv], "roster.csv", { type: "text/csv" }), rows: accounts });
      setMessage(`${accounts.length} akun siap diimpor.`);
    } catch (error) {
      if (revision === reading.current) setMessage(error instanceof Error ? error.message : "Spreadsheet gagal dibaca.");
    }
  }

  return (
    <form onSubmit={async (event) => {
      event.preventDefault();
      if (preview && !pending) await onImport(preview.file);
    }} method="post" action="/pengajuan/akun/aksi" encType="multipart/form-data" className="submission-form account-import">
      <h3>Impor akun</h3>
      <label>Spreadsheet akun
        <input type="file" accept=".xlsx,.csv" required disabled={pending}
          onChange={(event) => { void read(event.target.files?.[0]); }} />
      </label>
      <p>Gunakan kolom <strong>username</strong> dan <strong>nama</strong> di lembar pertama, maksimal 100 akun.</p>
      <a href="/contoh-impor-akun.csv" download>Unduh contoh CSV</a>
      <p role="status">{message}</p>
      {preview && <div className="queue-table-wrap roster-preview" tabIndex={0} role="region" aria-label="Pratinjau akun yang akan diimpor">
        <table className="queue-table">
          <thead><tr><th scope="col">Username</th><th scope="col">Nama</th></tr></thead>
          <tbody>{preview.rows.map((row) => <tr key={row.username}><td>{row.username}</td><td>{row.name}</td></tr>)}</tbody>
        </table>
      </div>}
      <button className="primary" type="submit" disabled={pending || !preview}>Impor {preview?.rows.length ?? ""} akun</button>
    </form>
  );
}
