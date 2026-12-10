"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { importStudents, previewStudents } from "./data/actions";

type StudentPreview = Awaited<ReturnType<typeof previewStudents>>;

export function StudentImportForm() {
  const router = useRouter();
  const [preview, setPreview] = useState<StudentPreview | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");

  return (
    <div className="student-import">
      <form className="submission-form" method="post" onSubmit={async (event) => {
        event.preventDefault();
        if (pending) return;
        const fields = new FormData(event.currentTarget);
        const file = fields.get("file");
        if (!(file instanceof File) || !file.size) return;
        setPending(true);
        setMessage("");
        setPreview(null);
        try {
          const value = await previewStudents(fields);
          setPreview(value);
          if (value.errors.length === 0) setMessage(`${value.rows.length} baris siap disimpan.`);
        } catch (error) {
          setMessage(error instanceof Error ? error.message : "Spreadsheet gagal dibaca.");
        } finally {
          setPending(false);
        }
      }}>
        <label>Spreadsheet siswa
          <input name="file" type="file" required accept=".csv,.xlsx" disabled={pending}
            onChange={() => { setPreview(null); setMessage(""); }} />
        </label>
        <p>Gunakan kolom <strong>nama, kelas, NIS, NISN</strong> pada berkas maksimal 512 KB. Format NIS dan NISN sebagai teks. Tambahkan <strong>username</strong> untuk mengaitkan akun yang sudah dibuat.</p>
        <a href="/contoh-impor-siswa.csv" download>Unduh contoh CSV</a>
        <button type="submit" className="secondary" disabled={pending}>Periksa spreadsheet</button>
      </form>
      <div className="import-results" aria-live="polite">
        {message && <p>{message}</p>}
        {Boolean(preview?.errors.length) && <ul className="import-errors">
          {preview?.errors.map((error, index) => <li key={index}>{error}</li>)}
        </ul>}
      </div>
      {preview && preview.rows.length > 0 && (
        <div className="import-results">
          <div className="queue-table-wrap roster-preview" role="region" aria-label="Pratinjau data siswa" tabIndex={0}>
            <table className="queue-table">
              <thead><tr><th scope="col">Nama</th><th scope="col">Kelas</th><th scope="col">NIS</th><th scope="col">NISN</th><th scope="col">Username</th></tr></thead>
              <tbody>{preview.rows.map((row, index) => <tr key={index}>
                <th scope="row">{row.name}</th><td>{row.className}</td><td>{row.nis}</td><td>{row.nisn}</td><td>{row.username || "—"}</td>
              </tr>)}</tbody>
            </table>
          </div>
          <button type="button" className="primary" disabled={pending || preview.errors.length > 0} onClick={async () => {
            setPending(true);
            setMessage("");
            try {
              const next = await importStudents(preview.rows);
              if (next.errors.length) setPreview({ ...preview, errors: next.errors });
              else {
                setPreview(null);
                setMessage("Data siswa tersimpan.");
                router.refresh();
              }
            } catch {
              setMessage("Data siswa gagal disimpan. Muat ulang daftar sebelum mencoba kembali.");
            } finally {
              setPending(false);
            }
          }}>Simpan {preview.rows.length} siswa</button>
        </div>
      )}
    </div>
  );
}
