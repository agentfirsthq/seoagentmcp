const en = new Intl.NumberFormat('en');
export const num = (n: number | null | undefined) => (n == null ? '—' : en.format(Math.round(n)));
export const ctr = (x: number) => `${(x * 100).toFixed(1)}%`;
export const pos = (x: number | null) => (x == null ? '—' : x.toFixed(1));
export const pct = (x: number, metric?: string) => {
  // Sign comes from the rounded value, so −0.4% reads "0%" and not "−0%".
  const r = Math.round(x * 100);
  return `${r < 0 ? '−' : r > 0 ? '+' : ''}${Math.abs(r)}${metric === 'ai_share' ? ' pp' : '%'}`;
};
export const rel = (a: number | null | undefined, b: number | null | undefined) =>
  a != null && b ? (a - b) / b : null;
export const usd = (n: number) => `$${n.toFixed(2)}`;
export const short = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const mon = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const full = new Intl.DateTimeFormat('en', {
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: 'UTC',
});
export const day = (iso: string) =>
  mon.format(new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso));
/** ISO timestamp → "Nov 3, 14:02" (UTC; screenshots stay stable). */
export const when = (iso: string) => full.format(new Date(iso));
export const range = (p: { from: string; to: string }) => `${day(p.from)} – ${day(p.to)}`;

export const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
export const mean = (a: number[]) => (a.length ? sum(a) / a.length : 0);
