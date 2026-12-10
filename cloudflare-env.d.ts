declare namespace Cloudflare {
  interface Env {
    PILOT_PIC_USER_ID?: string;
    PILOT_PIC_ACCOUNT_ID?: string;
    DATABASE_URL?: string;
    GOOGLE_OAUTH_CLIENT_ID?: string;
    GOOGLE_OAUTH_CLIENT_SECRET?: string;
    GOOGLE_OAUTH_REDIRECT_URI?: string;
    GOOGLE_OAUTH_EMAIL?: string;
    GOOGLE_OAUTH_ENCRYPTION_KEY?: string;
    PILOT_LEGACY_EMAIL_LOGIN?: string;
    DB?: D1Database;
    BUCKET?: R2Bucket;
  }
}

