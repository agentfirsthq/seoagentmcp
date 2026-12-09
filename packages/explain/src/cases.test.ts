import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { analyze, runRules } from './engine.ts';
import type { Data } from './types.ts';

type Label = { site: string; path: string | null; date: string; cause: string | null };
const read = <T>(name: string): T =>
  JSON.parse(readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8'));

const labels = read<Label[]>('labels.json');
const data = read<Data[]>('data.json');
const ranked = labels.flatMap((l, i) => {
  const d = data[i];
  return l.cause && d ? [{ l, ids: runRules(analyze(d)).causes.map((c) => c.id) }] : [];
});

it('puts the labeled cause first in 70% of cases and in the top 3 in 90%', () => {
  const misses = ranked
    .filter((r) => r.ids[0] !== r.l.cause)
    .map((r) => `${r.l.site}${r.l.path ?? ''} ${r.l.date}: want ${r.l.cause}, got ${r.ids}`);
  const top1 = ranked.filter((r) => r.ids[0] === r.l.cause).length / ranked.length;
  const top3 = ranked.filter((r) => r.ids.includes(r.l.cause ?? '')).length / ranked.length;
  expect({ top1, top3, misses }).toMatchObject({
    top1: expect.toSatisfy((x: number) => x >= 0.7),
    top3: expect.toSatisfy((x: number) => x >= 0.9),
  });
});
