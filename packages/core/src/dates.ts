// Dates are YYYY-MM-DD strings, always UTC.
export type IsoDate = string & { readonly __brand: 'IsoDate' };

export function toIsoDate(d: Date): IsoDate {
  return d.toISOString().slice(0, 10) as IsoDate;
}

export function addDays(date: string, days: number): IsoDate {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return toIsoDate(d);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 864e5);
}

export function eachDay(from: string, to: string): IsoDate[] {
  const out: IsoDate[] = [];
  for (let d = from as IsoDate; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export function isIsoDate(s: string): s is IsoDate {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && toIsoDate(d) === s;
}

export function parseIsoDate(s: string, what = 'date'): IsoDate {
  if (!isIsoDate(s)) throw new Error(`${what}: expected YYYY-MM-DD, got "${s}"`);
  return s;
}

export function mondayOf(date: string): IsoDate {
  return addDays(date, -((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7));
}
