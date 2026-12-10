import { env } from "cloudflare:workers";
import { Buffer } from "node:buffer";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export const googleStateCookie = "__Host-idn_google";
const scopes = ["openid", "email", "https://www.googleapis.com/auth/drive.file", "https://www.googleapis.com/auth/gmail.send"];

export function googleOAuthConfig() {
  const {
    GOOGLE_OAUTH_CLIENT_ID: clientId, GOOGLE_OAUTH_CLIENT_SECRET: clientSecret,
    GOOGLE_OAUTH_REDIRECT_URI: redirectUri, GOOGLE_OAUTH_EMAIL: email, GOOGLE_OAUTH_ENCRYPTION_KEY: encryptionKey,
  } = env;
  if (!clientId || !clientSecret || !redirectUri || !email || !env.DATABASE_URL ||
      !encryptionKey || !/^[a-f0-9]{64}$/i.test(encryptionKey)) return null;
  return { clientId, clientSecret, redirectUri, email: email.toLowerCase(), key: Buffer.from(encryptionKey, "hex") };
}

export function sealGoogleValue(value: string, key: Buffer, purpose: "state" | "token") {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(purpose));
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64url");
}

export function unsealGoogleValue(value: string, key: Buffer, purpose: "state" | "token") {
  const data = Buffer.from(value, "base64url");
  const cipher = createDecipheriv("aes-256-gcm", key, data.subarray(0, 12));
  cipher.setAAD(Buffer.from(purpose));
  cipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString("utf8");
}

export function unsealGoogleState(value: string, key: Buffer) {
  try {
    const result = JSON.parse(unsealGoogleValue(value, key, "state"));
    if (typeof result.state === "string" && typeof result.verifier === "string" &&
        typeof result.sessionHash === "string" && Number.isSafeInteger(result.expiresAt) &&
        result.expiresAt > Date.now()) return result as {
      state: string; verifier: string; sessionHash: string; expiresAt: number;
    };
  } catch {
    return null;
  }
  return null;
}

type GoogleConfig = NonNullable<ReturnType<typeof googleOAuthConfig>>;

export async function refreshGoogleAccess(config: GoogleConfig, encryptedToken: string) {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      refresh_token: unsealGoogleValue(encryptedToken, config.key, "token"),
      client_id: config.clientId, client_secret: config.clientSecret, grant_type: "refresh_token",
    }),
  });
  const result = await response.json() as { access_token?: string; error?: string };
  if (!response.ok && result.error !== "invalid_grant") throw new Error("Google token refresh failed");
  return response.ok ? result.access_token ?? null : null;
}

export function googleAuthorizationUrl(config: GoogleConfig, state: string, challenge: string) {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: config.clientId, redirect_uri: config.redirectUri, response_type: "code",
    state, code_challenge: challenge, code_challenge_method: "S256",
    scope: scopes.join(" "), access_type: "offline", prompt: "consent select_account", login_hint: config.email,
  }).toString();
  return url.href;
}

export async function verifyGoogleGrant(config: GoogleConfig, code: string, verifier: string) {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      code, code_verifier: verifier, client_id: config.clientId, client_secret: config.clientSecret,
      redirect_uri: config.redirectUri, grant_type: "authorization_code",
    }),
  });
  if (!response.ok) return { status: "failed" } as const;
  const tokens = await response.json() as { access_token?: string; refresh_token?: string; scope?: string };
  const granted = new Set(tokens.scope?.split(" "));
  if (!tokens.access_token || !tokens.refresh_token ||
    !scopes.slice(2).every((scope) => granted.has(scope))) return { status: "scope" } as const;
  const identity = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
  if (!identity.ok) return { status: "failed" } as const;
  const profile = await identity.json() as { email?: string; email_verified?: boolean };
  if (!profile.email_verified || profile.email?.toLowerCase() !== config.email) return { status: "account" } as const;
  return { status: "connected", refreshToken: tokens.refresh_token } as const;
}

export function googleCookie(value: string, maxAge: number) {
  return `${googleStateCookie}=${value}; Max-Age=${maxAge}; Path=/; Secure; HttpOnly; SameSite=Lax`;
}
