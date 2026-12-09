import { buildDigest, eventMessage, mondayOf } from '@seoagentmcp/core';
import * as q from '@seoagentmcp/core/queries';
import { createDb } from '@seoagentmcp/db';
import { type Context, Hono } from 'hono';
import { z } from 'zod';
import { wakeRunners } from './loop.ts';

// note: email goes through Resend when RESEND_API_KEY is set and to the log otherwise; Cloudflare
// Email Sending replaces Resend once it leaves beta. Telegram links by polling getUpdates on
// "Check", which works until a webhook is set; switch to setWebhook if the bot gets busy.
type App = { Bindings: Env };
const tenantOf = (env: Env) => q.tenant(createDb(env.DB));

async function sendEmail(env: Env, m: { to: string; subject: string; text: string }) {
  if (!env.RESEND_API_KEY) {
    console.log(`email to ${m.to}\nSubject: ${m.subject}\n\n${m.text}`);
    return;
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: m.to, subject: m.subject, text: m.text }),
  });
  if (!res.ok) throw new Error(`resend: ${res.status} ${await res.text()}`);
}

async function telegram<T>(env: Env, method: string, body?: object): Promise<T> {
  const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
  const json = (await res.json()) as { ok: boolean; result: T; description?: string };
  if (!json.ok) throw new Error(`telegram ${method}: ${json.description ?? res.status}`);
  return json.result;
}

const sendTelegram = (env: Env, chatId: string, text: string) =>
  telegram(env, 'sendMessage', {
    chat_id: chatId,
    text,
    link_preview_options: { is_disabled: true },
  });

const localTime = (tz: string, at: Date) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      weekday: 'short',
      hour: 'numeric',
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  return {
    weekday: parts.weekday,
    hour: Number(parts.hour),
    date: `${parts.year}-${parts.month}-${parts.day}`,
  };
};

/** Records the week's events and sends the new ones to Telegram, so the digest after it sees them. */
async function pushEvents(env: Env, t: q.Tenant) {
  const fresh = await q.recordEvents(t);
  const tg = (await q.getChannels(t)).telegram;
  if (env.TELEGRAM_BOT_TOKEN && tg?.verifiedAt && tg.target && !tg.settings.off)
    for (const item of fresh) await sendTelegram(env, tg.target, eventMessage(item));
  await wakeRunners(t, fresh);
}

async function sendDigest(env: Env, t: q.Tenant, channel: q.Channel) {
  await pushEvents(env, t);
  const app = env.APP_URL?.replace(/\/$/, '') ?? null;
  const token = channel.settings.unsubscribe;
  const data = await q.digestData(t, {
    appUrl: app,
    unsubscribeUrl: app && token ? `${app}/api/notifications/unsubscribe?token=${token}` : null,
  });
  const digest = buildDigest(data);
  await sendEmail(env, { to: channel.target ?? '', ...digest });
  return digest;
}

/** Runs every hour from the cron; the digest goes out on the owner's day and hour in their time zone. */
export async function notify(env: Env, at: Date) {
  const t = tenantOf(env);
  const email = await q.ensureChannel(t, 'email');
  if (!email?.target || email.settings.off) return pushEvents(env, t);
  const local = localTime(email.settings.tz ?? 'UTC', at);
  const week = mondayOf(local.date);
  const { digest } = await q.readTuning(t);
  if (
    local.weekday !== digest.day ||
    local.hour !== digest.hour ||
    email.settings.lastDigest === week
  )
    return pushEvents(env, t);
  await sendDigest(env, t, email);
  await q.updateChannel(t, email.id, { settings: { ...email.settings, lastDigest: week } });
}

const read = <T>(c: Context<App>, run: (t: q.Tenant) => Promise<T>) => run(tenantOf(c.env));

export const notifications = new Hono<App>().basePath('/api/notifications');

notifications.get('/', async (c) =>
  c.json(
    await read(c, async (t) => {
      const email = await q.ensureChannel(t, 'email');
      const tg = (await q.getChannels(t)).telegram;
      return {
        email: email && {
          to: email.target,
          on: !email.settings.off,
          tz: email.settings.tz ?? 'UTC',
        },
        telegram: { bot: Boolean(c.env.TELEGRAM_BOT_TOKEN), connected: Boolean(tg?.verifiedAt) },
        resend: Boolean(c.env.RESEND_API_KEY),
      };
    }),
  ),
);

const EmailPatch = z.object({
  to: z.email().max(254).optional(),
  on: z.boolean().optional(),
  tz: z.string().min(1).max(64).optional(),
});
notifications.patch('/email', async (c) => {
  const patch = EmailPatch.parse(await c.req.json());
  if (patch.tz) new Intl.DateTimeFormat('en-US', { timeZone: patch.tz });
  return read(c, async (t) => {
    const email = await q.ensureChannel(t, 'email');
    if (!email) return c.json({ error: 'no_owner' }, 409);
    const settings = { ...email.settings, ...(patch.tz && { tz: patch.tz }) };
    if (patch.on !== undefined) settings.off = !patch.on;
    await q.updateChannel(t, email.id, { settings, ...(patch.to && { target: patch.to }) });
    return c.body(null, 204);
  });
});

notifications.post('/digest', (c) =>
  read(c, async (t) => {
    const email = await q.ensureChannel(t, 'email');
    if (!email?.target) return c.json({ error: 'no_owner' }, 409);
    return c.json({ to: email.target, ...(await sendDigest(c.env, t, email)) });
  }),
);

notifications.post('/telegram', (c) =>
  read(c, async (t) => {
    if (!c.env.TELEGRAM_BOT_TOKEN) return c.json({ error: 'no_bot' }, 409);
    const tg = await q.ensureChannel(t, 'telegram');
    if (!tg) return c.json({ error: 'no_owner' }, 409);
    const me = await telegram<{ username: string }>(c.env, 'getMe');
    const linkToken = q.randomToken();
    await q.updateChannel(t, tg.id, { settings: { ...tg.settings, linkToken } });
    return c.json({ link: `https://t.me/${me.username}?start=${linkToken}` });
  }),
);

type Update = { message?: { text?: string; chat: { id: number } } };
notifications.post('/telegram/check', (c) =>
  read(c, async (t) => {
    const tg = (await q.getChannels(t)).telegram;
    const token = tg?.settings.linkToken;
    if (!c.env.TELEGRAM_BOT_TOKEN || !tg || !token)
      return c.json({ connected: Boolean(tg?.verifiedAt) });
    const updates = await telegram<Update[]>(c.env, 'getUpdates', { allowed_updates: ['message'] });
    const chat = updates.find((u) => u.message?.text === `/start ${token}`)?.message?.chat;
    if (!chat) return c.json({ connected: Boolean(tg.verifiedAt) });
    const { linkToken: _, ...settings } = tg.settings;
    await q.updateChannel(t, tg.id, {
      target: String(chat.id),
      settings,
      verifiedAt: new Date().toISOString(),
    });
    await sendTelegram(
      c.env,
      String(chat.id),
      'seoagentmcp is connected. Drops, index problems, broken sources and changes that hurt arrive here.',
    );
    return c.json({ connected: true });
  }),
);

notifications.delete('/telegram', (c) =>
  read(c, async (t) => {
    const tg = (await q.getChannels(t)).telegram;
    if (tg) await q.updateChannel(t, tg.id, { target: null, verifiedAt: null, settings: {} });
    return c.body(null, 204);
  }),
);

export const unsubscribe = new Hono<App>().get('/api/notifications/unsubscribe', async (c) => {
  const ok = await read(c, (t) => q.unsubscribe(t, c.req.query('token') ?? ''));
  return c.text(
    ok ? 'Unsubscribed from the seoagentmcp weekly digest.' : 'This link is not valid.',
    ok ? 200 : 404,
  );
});
