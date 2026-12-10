import { env } from "cloudflare:workers";
import { redirect } from "next/navigation";
import { currentStudent } from "@/lib/student-session";
import { getChatGPTUser } from "./chatgpt-auth";
import { accountPath } from "@/lib/account-program";
import { canSubmit } from "./pengajuan/access";

export async function picUser(account?: Awaited<ReturnType<typeof currentStudent>>) {
  const session = account === undefined ? await currentStudent() : account;
  if (session && session.temporaryUntil === null && session.id === env.PILOT_PIC_ACCOUNT_ID) {
    return { userId: session.id, session: true as const };
  }
  const user = await getChatGPTUser();
  return user && user.userId === env.PILOT_PIC_USER_ID ? { userId: user.userId, session: false as const } : null;
}

export async function requireWorkspaceUser(program?: string) {
  const account = await currentStudent();
  const pic = await picUser(account);
  if (pic) return { ...pic, role: "pic" as const };
  if (account) {
    if (account.temporaryUntil !== null) redirect(accountPath("/atur-sandi", program));
    return { userId: account.id, role: "student" as const, session: true as const };
  }
  if (env.PILOT_LEGACY_EMAIL_LOGIN === "1") {
    const legacy = await getChatGPTUser();
    if (legacy) return { userId: legacy.userId, role: await canSubmit(legacy.email) ? "legacy" as const : "inactive" as const, session: false as const };
  }
  redirect(accountPath("/masuk", program));
}

