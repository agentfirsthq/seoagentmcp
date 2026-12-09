import { mean, sum } from './format';

export type VerdictStats = {
  pct: number;
  z: number;
  lo: number;
  hi: number;
};

/** Baseline stats: the "expected if nothing changed" band is pre mean ± 2σ. */
export function verdictStats(pre: number[], post: number[]): VerdictStats {
  const m = mean(pre);
  const sd = Math.sqrt(sum(pre.map((v) => (v - m) ** 2)) / Math.max(pre.length - 1, 1));
  const pm = mean(post);
  return {
    pct: m ? (pm - m) / m : 0,
    z: sd ? (pm - m) / sd : 0,
    lo: m - 2 * sd,
    hi: m + 2 * sd,
  };
}

/** Index a series so its first non-zero value is 100. An all-zero series stays as it is. */
export function indexTo100(values: number[]): number[] {
  const base = values.find((v) => v !== 0);
  return base ? values.map((v) => (v / base) * 100) : [...values];
}

export function firstActive(...series: number[][]): number {
  const n = Math.min(...series.map((s) => s.length));
  for (let i = 0; i < n; i++) if (series.every((s) => (s[i] ?? 0) > 0)) return i;
  return 0;
}
