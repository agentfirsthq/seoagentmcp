import type { Period, Totals } from '@seoagentmcp/contracts';
import type { GroupRow } from './page-groups.ts';
import { type MetricSpike, spikeText } from './spike.ts';

// The weekly digest is plain text in the same order every week, so weeks compare at a glance.
// A site is loud when it has an item or its clicks moved by `loudRatio` on a base of `loudMin`.
export const DIGEST_LIMITS = {
  items: 3,
  sites: 3,
  waiting: 3,
  prs: 5,
  loudRatio: 0.1,
  loudMin: 20,
};

export type DigestSite = {
  site: string;
  current: Totals;
  previous: Totals;
  moves: { path: string; clicks: number; before: number }[];
  spike?: MetricSpike | null;
  groups?: GroupRow[];
};
export type DigestItem = { site: string; title: string; detail: string };
export type DigestWaiting = { site: string; id: string; title: string; gain: number | null };
export type DigestPr = { site: string; pr: number; title: string };
export type DigestAgent = {
  changes: number;
  helped: number;
  noEffect: number;
  hurt: number;
  prs: DigestPr[];
};
export type DigestInput = {
  period: Period;
  compare: Period;
  sites: DigestSite[];
  items: DigestItem[];
  waiting: DigestWaiting[];
  agent: DigestAgent;
  appUrl: string | null;
  unsubscribeUrl: string | null;
};

const num = (n: number) => Math.round(n).toLocaleString('en-US');
const signed = (n: number, digits = 0) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(digits)}`;
const change = (cur: number, prev: number) => (prev > 0 ? cur / prev - 1 : null);
const pct = (d: number | null) => (d === null ? 'new' : `${signed(d * 100)}%`);

const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const day = (d: string) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8))}`;
const range = (p: Period) =>
  p.from.slice(0, 7) === p.to.slice(0, 7)
    ? `${day(p.from)}–${Number(p.to.slice(8))}`
    : `${day(p.from)}–${day(p.to)}`;

export function whyMoved(cur: Totals, prev: Totals): string {
  const c = change(cur.clicks, prev.clicks);
  const i = change(cur.impressions, prev.impressions);
  if (c === null) return 'First week with clicks to compare.';
  if (Math.abs(c) < 0.05) return 'Clicks held steady.';
  const dir = c > 0 ? 'rose' : 'fell';
  if (i === null || Math.abs(i) < 0.05)
    return `Clicks ${dir} with flat impressions: position and CTR moved, not visibility.`;
  if (Math.sign(i) === Math.sign(c))
    return `Clicks ${dir} with impressions: visibility ${c > 0 ? 'grew' : 'shrank'}.`;
  return `Clicks ${dir} while impressions ${i > 0 ? 'rose' : 'fell'}: CTR moved against visibility.`;
}

export const agentPrompt = (i: DigestItem) =>
  `Use seoagentmcp on ${i.site}: ${i.title}. Find the cause with explain_change and get_evidence, fix it, then call log_change.`;

export const cursorLink = (prompt: string) =>
  `https://cursor.com/link/prompt?text=${encodeURIComponent(prompt)}`;

const totalsLine = (s: DigestSite) => {
  const { current: c, previous: p } = s;
  const position =
    c.position === null
      ? '—'
      : p.position === null
        ? c.position.toFixed(1)
        : `${c.position.toFixed(1)} (${signed(c.position - p.position, 1)})`;
  return `Clicks ${num(c.clicks)} (${pct(change(c.clicks, p.clicks))}) · Impressions ${num(c.impressions)} (${pct(change(c.impressions, p.impressions))}) · Position ${position}`;
};

const loudness = (s: DigestSite, items: DigestItem[]) => {
  const d = change(s.current.clicks, s.previous.clicks) ?? 0;
  const moved =
    s.previous.clicks >= DIGEST_LIMITS.loudMin && Math.abs(d) >= DIGEST_LIMITS.loudRatio;
  return { items: items.filter((i) => i.site === s.site).length, moved, d };
};

const siteSection = (s: DigestSite) => [
  s.site,
  totalsLine(s),
  s.spike ? `A ${spikeText(s.spike)}, not a new level.` : whyMoved(s.current, s.previous),
  ...(s.moves.length
    ? [
        `Biggest moves: ${s.moves.map((m) => `${m.path} ${signed(m.clicks - m.before)}`).join(' · ')} clicks`,
      ]
    : []),
  ...groupsLine(s.groups ?? []),
  '',
];

const groupsLine = (groups: GroupRow[]) => {
  const shown = groups.filter((g) => g.clicks + g.previous_clicks > 0);
  return shown.length > 1
    ? [
        `By group: ${shown.map((g) => `${g.group} ${num(g.clicks)} (${pct(change(g.clicks, g.previous_clicks))})`).join(' · ')}`,
      ]
    : [];
};

function needsYouSection(items: DigestItem[]) {
  if (!items.length) return [];
  const shown = items.slice(0, DIGEST_LIMITS.items);
  return [
    shown.length < items.length ? `Needs you (${shown.length} of ${items.length})` : 'Needs you',
    ...shown.flatMap((i, n) => {
      const prompt = agentPrompt(i);
      return [
        `${n + 1}. ${i.site}: ${i.title}`,
        ...(i.detail && i.detail !== i.title ? [`   ${i.detail}`] : []),
        `   Prompt: ${prompt}`,
        `   Open in Cursor: ${cursorLink(prompt)}`,
      ];
    }),
    '',
  ];
}

const waitingSection = (waiting: DigestInput['waiting']) =>
  waiting.length
    ? [
        'Waiting for your yes',
        ...waiting
          .slice(0, DIGEST_LIMITS.waiting)
          .map(
            (w) =>
              `- ${w.site} ${w.id}: ${w.title}${w.gain ? ` (+${num(w.gain)} clicks/week)` : ''}`,
          ),
        '',
      ]
    : [];

const agentSection = (a: DigestInput['agent'], busy: boolean) => [
  busy
    ? `Agent: ${a.changes} changes logged · verdicts ${a.helped} helped, ${a.noEffect} no effect, ${a.hurt} hurt`
    : 'Agent: no changes logged this week',
  ...(a.prs.length
    ? [
        `Waiting for your merge (${a.prs.length})`,
        ...a.prs.slice(0, DIGEST_LIMITS.prs).map((p) => `- ${p.site} PR #${p.pr}: ${p.title}`),
        ...(a.prs.length > DIGEST_LIMITS.prs
          ? [`- and ${a.prs.length - DIGEST_LIMITS.prs} more`]
          : []),
      ]
    : []),
];

export function buildDigest(d: DigestInput): { subject: string; text: string } {
  const sum = (k: 'clicks' | 'impressions', side: 'current' | 'previous') =>
    d.sites.reduce((n, s) => n + s[side][k], 0);
  const total = `clicks ${num(sum('clicks', 'current'))} (${pct(change(sum('clicks', 'current'), sum('clicks', 'previous')))})`;
  const ranked = d.sites
    .map((s) => ({ s, ...loudness(s, d.items) }))
    .filter((x) => x.items || x.moved)
    .sort((a, b) => b.items - a.items || Math.abs(b.d) - Math.abs(a.d));
  const loud = ranked.slice(0, DIGEST_LIMITS.sites).map((x) => x.s);
  const quiet = d.sites.filter((s) => !loud.includes(s)).map((s) => s.site);
  const agentBusy =
    d.agent.changes + d.agent.helped + d.agent.noEffect + d.agent.hurt + d.agent.prs.length > 0;

  const rank = new Map(ranked.map((x, n) => [x.s.site, n]));
  const items = [...d.items].sort(
    (a, b) => (rank.get(a.site) ?? Infinity) - (rank.get(b.site) ?? Infinity),
  );
  const first = items[0];
  const top = ranked[0];
  const subject = first
    ? `${first.site}: ${first.title}`
    : top
      ? `${top.s.site}: clicks ${pct(top.d)} this week`
      : `Quiet week: ${total}`;

  const where = d.sites.length === 1 ? '' : ` across ${d.sites.length} sites`;
  if (!loud.length && !d.waiting.length && !agentBusy)
    return { subject, text: `Quiet week${where}: ${total}. Nothing needs you.\n` };

  const out = [
    `seoagentmcp · ${range(d.period)} vs ${range(d.compare)}`,
    '',
    ...loud.flatMap(siteSection),
    ...needsYouSection(items),
    ...waitingSection(d.waiting),
    ...agentSection(d.agent, agentBusy),
    '',
  ];
  if (quiet.length) out.push(`Quiet: ${quiet.join(', ')}`, '');
  if (d.appUrl) out.push(`Open seoagentmcp: ${d.appUrl}`);
  if (d.unsubscribeUrl) out.push(`Unsubscribe: ${d.unsubscribeUrl}`);
  return { subject, text: `${out.join('\n').trimEnd()}\n` };
}

export function eventMessage(i: DigestItem): string {
  const lines = [`${i.site}: ${i.title}`];
  if (i.detail && i.detail !== i.title) lines.push(i.detail);
  return [...lines, '', `Prompt for your agent: ${agentPrompt(i)}`].join('\n');
}
