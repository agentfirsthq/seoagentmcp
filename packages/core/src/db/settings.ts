import { Tuning } from '@seoagentmcp/contracts';
import { schema } from '@seoagentmcp/db';
import { eq, sql } from 'drizzle-orm';
import type { Tenant } from './tenant.ts';

/** What the owner may set in the app; `true` marks a secret the api never sends back. */
export const SETTINGS = {
  GOOGLE_CLIENT_ID: false,
  GOOGLE_CLIENT_SECRET: true,
  GSC_SERVICE_ACCOUNT: true,
  UMAMI_URL: false,
  UMAMI_USERNAME: false,
  UMAMI_PASSWORD: true,
  UMAMI_API_KEY: true,
  CF_ANALYTICS_TOKEN: true,
  BING_WEBMASTER_API_KEY: true,
  CRUX_API_KEY: true,
  TELEGRAM_BOT_TOKEN: true,
  RESEND_API_KEY: true,
  EMAIL_FROM: false,
  APP_URL: false,
  TREG_TOKEN: true,
  GITHUB_APP_ID: false,
  GITHUB_APP_PRIVATE_KEY: true,
  GITHUB_WEBHOOK_SECRET: true,
} as const;
export type SettingName = keyof typeof SETTINGS;
export const isSetting = (name: string): name is SettingName => Object.hasOwn(SETTINGS, name);

export async function readSettings(t: Tenant): Promise<Record<string, string>> {
  const rows = await t.db.select().from(schema.settings);
  return Object.fromEntries(rows.filter((r) => isSetting(r.name)).map((r) => [r.name, r.value]));
}

/** An empty or null value removes the setting. */
export async function saveSettings(t: Tenant, values: Partial<Record<SettingName, string | null>>) {
  const s = schema.settings;
  for (const [name, raw] of Object.entries(values)) {
    const value = raw?.trim();
    if (!value) await t.db.delete(s).where(eq(s.name, name));
    else
      await t.db
        .insert(s)
        .values({ name, value })
        .onConflictDoUpdate({
          target: s.name,
          set: { value, updatedAt: sql`excluded.updated_at` },
        });
  }
}

/** Look and theme of the app, kept on the owner so every browser opens the same. */
export async function readAppearance(t: Tenant) {
  const [user] = await t.db
    .select({ appearance: schema.users.appearance })
    .from(schema.users)
    .orderBy(schema.users.createdAt)
    .limit(1);
  return user?.appearance ?? {};
}

export async function saveAppearance(t: Tenant, appearance: Record<string, string>) {
  const [user] = await t.db
    .select({ id: schema.users.id })
    .from(schema.users)
    .orderBy(schema.users.createdAt)
    .limit(1);
  if (!user) return false;
  await t.db.update(schema.users).set({ appearance }).where(eq(schema.users.id, user.id));
  return true;
}

/** The owner's tuning: one JSON row beside the env-like settings; a broken row falls back to defaults. */
export async function readTuning(t: Tenant): Promise<Tuning> {
  const [row] = await t.db
    .select({ value: schema.settings.value })
    .from(schema.settings)
    .where(eq(schema.settings.name, 'tuning'));
  let raw: unknown = {};
  try {
    raw = row ? JSON.parse(row.value) : {};
  } catch {}
  const parsed = Tuning.safeParse(raw);
  return parsed.success ? parsed.data : Tuning.parse({});
}

export async function saveTuning(t: Tenant, tuning: Tuning): Promise<void> {
  const value = JSON.stringify(tuning);
  await t.db
    .insert(schema.settings)
    .values({ name: 'tuning', value })
    .onConflictDoUpdate({
      target: schema.settings.name,
      set: { value, updatedAt: sql`excluded.updated_at` },
    });
}
