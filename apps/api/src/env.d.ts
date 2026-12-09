/** Secrets live in `.dev.vars` locally and `wrangler secret put` in production, so `wrangler types` cannot see them. */
interface Env {
  GSC_SERVICE_ACCOUNT?: string;
  BETTER_AUTH_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  OWNER_EMAIL?: string;
  UMAMI_URL?: string;
  UMAMI_USERNAME?: string;
  UMAMI_PASSWORD?: string;
  UMAMI_API_KEY?: string;
  CF_ANALYTICS_TOKEN?: string;
  BING_WEBMASTER_API_KEY?: string;
  CRUX_API_KEY?: string;
  APP_URL?: string;
  TELEGRAM_BOT_TOKEN?: string;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  TREG_TOKEN?: string;
  GITHUB_APP_ID?: string;
  GITHUB_APP_PRIVATE_KEY?: string;
  GITHUB_WEBHOOK_SECRET?: string;
  TOOL_CALLS?: AnalyticsEngineDataset;
}

declare module '*.sql?raw' {
  const text: string;
  export default text;
}
