import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentStudent } from "@/lib/student-session";
import { accountPath, accountProgram } from "@/lib/account-program";
import { minPasswordLength } from "@/lib/password-policy";
import { PasswordField } from "../password-field";
import { PendingForm, SubmitButton } from "../pengajuan/submit-button";
import "../pengajuan/workspace.css";

export const dynamic = "force-dynamic";

export default async function AturSandi({ searchParams }: { searchParams: Promise<{ gagal?: string; program?: string }> }) {
  const { gagal, program } = await searchParams;
  const account = await currentStudent();
  if (!account) redirect(accountPath("/masuk", program));
  if (account.temporaryUntil === null) redirect(accountPath("/pengajuan", program));

  return (
    <div className="shell workspace">
      <main className="content account-shell">
        <Link href="/" className="account-brand"><Image src="/idn-logo.png" width={36} height={36} alt="" unoptimized /> IDN Teaching</Link>
        <section className="list" aria-labelledby="password-title">
          <div className="sectionhead">
            <h1 id="password-title">Buat sandi baru</h1>
            <p>Hai, {account.name}. Buat sandi minimal {minPasswordLength} karakter untuk login berikutnya.</p>
          </div>
          <PendingForm method="post" action="/atur-sandi/aksi" className="submission-form">
            <input type="hidden" name="program" value={accountProgram(program)} />
            {gagal && (
              <p className="form-alert" role="alert">
                Gunakan minimal {minPasswordLength} karakter, pilih sandi yang berbeda dari sandi sementara, dan pastikan kedua isian sama.
              </p>
            )}
            <PasswordField label="Sandi baru" name="password" autoComplete="new-password" minLength={minPasswordLength} />
            <PasswordField label="Ulangi sandi baru" name="confirmation" autoComplete="new-password" minLength={minPasswordLength} />
            <SubmitButton className="primary account-submit" pendingLabel="Menyimpan…">Simpan dan masuk</SubmitButton>
          </PendingForm>
          <form method="post" action="/keluar" className="account-logout"><button className="logout">Keluar</button></form>
        </section>
      </main>
    </div>
  );
}
