import { cookies } from "next/headers";
import { picUser } from "@/app/workspace-auth";
import { neonDb } from "@/db/neon";
import { accountRedirect } from "@/lib/account-request";
import { googleCookie, googleOAuthConfig, googleStateCookie, sealGoogleValue, unsealGoogleState, verifyGoogleGrant } from "@/lib/google-letter-oauth";
import { digest } from "@/lib/student-credentials";
import { studentToken } from "@/lib/student-session";

export async function GET(request: Request) {
  const reply = (status: string) => accountRedirect(`/pengajuan?google=${status}#google`, googleCookie("", 0));
  const pic = await picUser();
  if (!pic?.session) return accountRedirect("/masuk", googleCookie("", 0));
  const config = googleOAuthConfig();
  const db = neonDb();
  if (!config || !db) return reply("setup");
  const params = new URL(request.url).searchParams;
  const state = unsealGoogleState((await cookies()).get(googleStateCookie)?.value ?? "", config.key);
  const code = params.get("code");
  if (!state || state.state !== params.get("state") || state.sessionHash !== digest(await studentToken())) return reply("expired");
  if (!code || params.has("error")) return reply("cancelled");
  try {
    const grant = await verifyGoogleGrant(config, code, state.verifier);
    if (grant.status !== "connected") return reply(grant.status);
    const encrypted = sealGoogleValue(grant.refreshToken, config.key, "token");
    await db`INSERT INTO public.google_letter_connection (id, account_id, email, encrypted_refresh_token)
      VALUES (1, ${pic.userId}, ${config.email}, ${encrypted})
      ON CONFLICT (id) DO UPDATE SET account_id = EXCLUDED.account_id, email = EXCLUDED.email,
        encrypted_refresh_token = EXCLUDED.encrypted_refresh_token, connected_at = now()`;
    return reply("connected");
  } catch {
    return reply("failed");
  }
}
