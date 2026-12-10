import { createHash, randomBytes } from "node:crypto";
import { picUser } from "@/app/workspace-auth";
import { accountRedirect, readAccountForm } from "@/lib/account-request";
import { googleAuthorizationUrl, googleCookie, googleOAuthConfig, sealGoogleValue } from "@/lib/google-letter-oauth";
import { digest } from "@/lib/student-credentials";
import { studentToken } from "@/lib/student-session";

export async function POST(request: Request) {
  if (!(await picUser())?.session) return new Response(null, { status: 403 });
  if (!await readAccountForm(request)) return new Response(null, { status: 400 });
  const config = googleOAuthConfig();
  if (!config) return accountRedirect("/pengajuan?google=setup#google");
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const sessionHash = digest(await studentToken());
  const cookie = sealGoogleValue(JSON.stringify({ state, verifier, sessionHash, expiresAt: Date.now() + 600_000 }), config.key, "state");
  return accountRedirect(googleAuthorizationUrl(config, state, challenge), googleCookie(cookie, 600));
}
