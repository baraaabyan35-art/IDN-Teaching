import { neonDb } from "@/db/neon";
import { googleOAuthConfig } from "@/lib/google-letter-oauth";

const messages: Record<string, string> = {
  setup: "Kredensial Google Cloud belum dipasang.",
  expired: "Sesi penyambungan berakhir. Mulai lagi dari tombol Hubungkan Google.",
  cancelled: "Penyambungan Google dibatalkan.",
  failed: "Koneksi belum tersimpan. Coba sambungkan kembali.",
  scope: "Pilih seluruh izin yang ditampilkan untuk uji surat.",
  account: "Pilih akun Google uji yang tertera di panel ini.",
  reconnect: "Izin Google perlu diperbarui. Klik Hubungkan ulang Google.",
  "pdf-failed": "Google belum berhasil menyiapkan salinan surat uji. Coba lagi dari panel ini.",
  "export-failed": "Google Docs belum menghasilkan PDF. PDF acuan tetap tersedia di panel ini.",
};

export async function GoogleConnection({ accountId, result }: { accountId: string; result?: string }) {
  const config = googleOAuthConfig();
  const db = config && neonDb();
  const [connection] = db ? await db`SELECT email FROM public.google_letter_connection
    WHERE id = 1 AND account_id = ${accountId} AND email = ${config.email}` : [];
  const message = typeof result === "string" && Object.hasOwn(messages, result) ? messages[result] : null;
  return (
    <section className="list" id="google" aria-labelledby="google-title">
      <div className="sectionhead">
        <h2 id="google-title">Koneksi Google untuk surat</h2>
        {connection ? <p>Akun terhubung <strong>{connection.email}</strong></p>
          : <p>{config ? `Akun uji ${config.email}` : "Menunggu kredensial Google Cloud."}</p>}
        {message && <p role="status">{message}</p>}
      </div>
      {config && <form method="post" action="/pengajuan/google" className="submission-form">
        <button type="submit" className="primary">{connection ? "Hubungkan ulang Google" : "Hubungkan Google"}</button>
      </form>}
      {connection && <form method="post" action="/pengajuan/google/uji-pdf" className="submission-form account-reset">
        <p>Bandingkan PDF acuan dari Word dengan ekspor Google Docs. Keduanya memakai data fiktif.</p>
        <button type="submit" name="format" value="reference" className="secondary">Unduh PDF acuan</button>
        <button type="submit" name="format" value="google" className="primary">Uji ekspor PDF Google Docs</button>
      </form>}
    </section>
  );
}
