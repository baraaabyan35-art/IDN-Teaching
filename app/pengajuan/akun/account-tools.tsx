"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { RosterForm } from "../roster-form";

type Account = { username: string; name: string; status: string };
type Issued = { username: string; password: string; activationUrl: string };

const messages: Record<string, string> = {
  invalid: "Periksa isian akun dan format spreadsheet.",
  duplicate: "Username sudah dipakai. Perbaiki isian atau spreadsheet.",
  missing: "Akun tidak ditemukan atau sudah nonaktif.",
  disabled: "Akun dinonaktifkan dan sesi sebelumnya berakhir.",
};

export function AccountTools({ accounts, result }: { accounts: Account[]; result?: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const [feedback, setFeedback] = useState(result ? messages[result] ?? "" : "");
  const [selected, setSelected] = useState("");
  const [issued, setIssued] = useState<Issued[]>([]);
  const [copied, setCopied] = useState("");
  const credentialsHeading = useRef<HTMLHeadingElement>(null);
  const managed = accounts.find((account) => account.username === selected);
  useEffect(() => {
    if (issued.length > 0) credentialsHeading.current?.focus();
  }, [issued]);

  async function submit(fields: FormData) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setFeedback("");
    setCopied("");
    setIssued([]);
    fields.set("delivery", "private-chat");
    try {
      const response = await fetch("/pengajuan/akun/aksi", { method: "POST", body: fields, cache: "no-store" });
      if (response.redirected) {
        const key = new URL(response.url).searchParams.get("akun") ?? "";
        setFeedback(messages[key] ?? "Periksa kembali sesi dan isian akun.");
        router.refresh();
        return;
      }
      if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) {
        setFeedback("Aksi akun belum selesai. Muat ulang daftar sebelum mencoba kembali.");
        return;
      }
      const data = await response.json() as { accounts?: Issued[]; result?: string };
      setIssued(data.accounts ?? []);
      setFeedback(data.accounts?.length
        ? "Akses sementara siap dibagikan."
        : messages[data.result ?? ""] ?? "Daftar akun diperbarui.");
      router.refresh();
    } catch {
      setFeedback("Aksi akun gagal. Muat ulang daftar sebelum mencoba kembali.");
    } finally {
      setPending(false);
      busy.current = false;
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const action = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
    if (!action) return;
    const fields = new FormData(event.currentTarget);
    fields.set("action", action);
    void submit(fields);
  }

  return (
    <>
      <section className="list" id="akses">
        <div className="sectionhead">
          <h2>Kelola akses santri</h2>
          <p>Sandi dan tautan sementara berlaku 7 hari. Bagikan kepada pemilik akun melalui chat pribadi.</p>
          <p role="status">{feedback}</p>
          {issued.length > 0 && <a className="secondary" href="#akses-sementara-baru">Lihat akses sementara</a>}
        </div>
        {accounts.length > 0 ? (
          <>
            <p className="table-scroll-hint">Geser tabel ke samping jika perlu.</p>
            <div className="queue-table-wrap" tabIndex={0} role="region" aria-label="Daftar akun santri">
              <table className="queue-table">
                <thead><tr><th scope="col">Username</th><th scope="col">Nama</th><th scope="col">Status</th><th scope="col">Aksi</th></tr></thead>
                <tbody>{accounts.map((account) => <tr key={account.username}>
                  <th scope="row">{account.username}</th><td>{account.name}</td>
                  <td><span className={`status ${account.status === "Aktif" ? "approved_pending_google" : account.status === "Nonaktif" ? "revision_requested" : "submitted"}`}>{account.status}</span></td>
                  <td><a href="#kelola-akun" className="secondary" onClick={() => setSelected(account.username)}
                    aria-label={`Kelola akun ${account.username}`}>Kelola akun</a></td>
                </tr>)}</tbody>
              </table>
            </div>
          </>
        ) : <p className="empty">Belum ada akun santri.</p>}
      </section>
      <section className="list" id="kelola-akun">
        <div className="sectionhead"><h2>Akses sementara</h2></div>
        <form className="submission-form account-reset" method="post" action="/pengajuan/akun/aksi" onSubmit={onSubmit}>
          <label>Username
            <select required name="username" value={selected} onChange={(event) => setSelected(event.target.value)}>
              <option value="">Pilih akun</option>
              {accounts.map((account) => <option key={account.username} value={account.username}>{account.username} · {account.name}</option>)}
            </select>
          </label>
          <label>Sandi sementara baru (opsional)
            <input name="password" type="password" autoComplete="new-password" minLength={6} maxLength={128} />
          </label>
          <p>Reset sandi mengakhiri sesi lama dan mengaktifkan kembali akun yang nonaktif.</p>
          <div className="actions">
            <button name="action" value="reset" className="primary" disabled={pending || !managed}>Reset sandi</button>
            <button name="action" value="disable" className="secondary" formNoValidate
              disabled={pending || !managed || managed.status === "Nonaktif"}>Nonaktifkan</button>
          </div>
        </form>
        {issued.length > 0 && <div className="submission-form account-credentials" id="akses-sementara-baru">
          <h3 ref={credentialsHeading} tabIndex={-1}>Akses yang baru dibuat</h3>
          <p>Salin pesan dan kirim ke chat WhatsApp pribadi siswa.</p>
          <ul>{issued.map(({ username, password, activationUrl }) => <li key={username}>
            <details>
              <summary>{username}</summary>
              <p>Sandi sementara <code>{password}</code></p>
              <button type="button" className="secondary" onClick={async () => {
                try {
                  const url = new URL(activationUrl, window.location.origin);
                  if (url.origin !== window.location.origin) throw new Error("Unexpected origin");
                  await navigator.clipboard.writeText(`Halo, username IDN Teaching kamu ${username}. Buka tautan ini untuk membuat sandi sendiri: ${url.href}`);
                  setCopied(`Pesan untuk ${username} disalin.`);
                } catch {
                  setCopied("Pesan belum tersalin. Salin tautan aktivasi secara manual.");
                }
              }}>Salin pesan WhatsApp</button>
              <label>Tautan aktivasi<input readOnly value={activationUrl} onFocus={(event) => event.target.select()} /></label>
            </details>
          </li>)}</ul>
          <p role="status">{copied}</p>
          <button type="button" className="secondary" onClick={() => { setIssued([]); setCopied(""); }}>Sembunyikan akses sementara</button>
        </div>}
      </section>
      <section className="list account-grid" aria-label="Buat atau impor akun">
        <form className="submission-form" method="post" action="/pengajuan/akun/aksi" onSubmit={onSubmit}>
          <h3>Buat akun santri</h3>
          <label>Username<input name="username" autoComplete="off" minLength={3} maxLength={40} required /></label>
          <label>Nama santri<input name="name" maxLength={100} required /></label>
          <button name="action" value="create" className="primary" disabled={pending}>Buat akun</button>
        </form>
        <RosterForm pending={pending} onImport={async (file) => {
          const fields = new FormData();
          fields.set("action", "import");
          fields.set("roster", file);
          await submit(fields);
        }} />
      </section>
    </>
  );
}
