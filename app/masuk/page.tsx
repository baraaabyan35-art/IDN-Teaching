import Link from "next/link";
import Image from "next/image";
import { env } from "cloudflare:workers";
import { redirect } from "next/navigation";
import { chatGPTSignInPath } from "../chatgpt-auth";
import { picUser } from "../workspace-auth";
import { accountPath, accountProgram } from "@/lib/account-program";
import { currentStudent } from "@/lib/student-session";
import { programs } from "@/lib/pilot";
import { LoginForm } from "./login-form";
import "../pengajuan/workspace.css";

export const dynamic = "force-dynamic";

export default async function Masuk({ searchParams }: {
  searchParams: Promise<{ gagal?: string; aktivasi?: string; program?: string }>;
}) {
  const { gagal, aktivasi, program: rawProgram } = await searchParams;
  const program = accountProgram(rawProgram);
  const activation = aktivasi === "1";
  if (!activation) {
    const student = await currentStudent();
    if (await picUser(student)) redirect("/pengajuan");
    if (student) redirect(accountPath(student.temporaryUntil === null ? "/pengajuan" : "/atur-sandi", program));
  }
  const picLogin = env.PILOT_PIC_USER_ID ? chatGPTSignInPath("/pengajuan") : undefined;
  return (
    <div className="shell workspace">
      <main className="content account-shell">
        <Link href="/" className="account-brand"><Image src="/idn-logo.png" width={36} height={36} alt="" unoptimized /> IDN Teaching</Link>
        <section className="list" aria-labelledby="login-title">
          <div className="sectionhead">
            <h1 id="login-title">{activation ? "Aktifkan akun" : "Masuk ke IDN Teaching"}</h1>
            {program ? <p>Kegiatan yang dipilih · {programs[program]}</p>
              : <p>{activation ? "Gunakan username dari PIC, lalu buat sandimu." : "Gunakan username yang diberikan PIC."}</p>}
          </div>
          <LoginForm program={program} activation={activation} failed={Boolean(gagal)} picLogin={picLogin} />
        </section>
      </main>
    </div>
  );
}
