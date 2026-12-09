import { type MetricSpike, spikeAgainst } from '@seoagentmcp/core';
import type { EvidenceRecord, Tenant } from '@seoagentmcp/core/queries';
import { controls } from './control.ts';
import { change, decompose, position, positionMix, shares } from './decompose.ts';
import { loadContext } from './load.ts';
import { RULES } from './rules/index.ts';
import type { Cause, Ctx, Data, Rule, Signal } from './types.ts';

const TOP = 3;
const MIN_DROP = -0.1;

export function analyze(data: Data): Ctx {
  const { before, after } = data.target;
  const clicks = change(before.clicks, after.clicks);
  const impressions = change(before.impressions, after.impressions);
  const parts = decompose(data.target);
  return {
    ...data,
    d: {
      clicks,
      impressions,
      loss: -(clicks ?? impressions ?? 0),
      parts,
      shares: shares(parts),
      mix: positionMix(data.target, data.queries),
      posBefore: position(before),
      posAfter: position(after),
      controls: controls(data.pages, data.signal.path),
    },
  };
}

export const isDrop = (ctx: Ctx) =>
  (ctx.d.clicks ?? 0) <= MIN_DROP || (ctx.d.impressions ?? 0) <= MIN_DROP;

// A drop that two days of the before window explain is the level coming back after a one-off spike.
export function priorSpike(ctx: Ctx): MetricSpike | null {
  if (!ctx.days?.length || !isDrop(ctx)) return null;
  const metric = (ctx.d.clicks ?? 0) <= MIN_DROP ? 'clicks' : 'impressions';
  const side = (from: string, to: string) =>
    ctx.days
      ?.filter((d) => d.date >= from && d.date <= to)
      .map((d) => ({ date: d.date, value: d[metric] })) ?? [];
  const { before, after } = ctx.signal;
  return spikeAgainst(metric, side(before.from, before.to), side(after.from, after.to));
}

/** Causes ranked by confidence × impact share: top 3, plus the rules that checked and failed. */
export function runRules(ctx: Ctx, rules: Rule[] = RULES) {
  const hits = [];
  const ruled_out: string[] = [];
  const spike = priorSpike(ctx);
  for (const rule of rules) {
    if (!rule.applies(ctx)) continue;
    const hit = isDrop(ctx) && !spike ? rule.check(ctx) : null;
    if (hit) hits.push({ id: rule.id, ...hit });
    else ruled_out.push(rule.id);
  }
  hits.sort((a, b) => b.confidence * b.impact_share - a.confidence * a.impact_share);
  const top = hits.slice(0, TOP);
  const evidence = new Map<string, EvidenceRecord>();
  for (const h of top) for (const e of h.evidence) evidence.set(e.id, e);
  const causes: Cause[] = top.map(({ evidence: ev, ...h }) => ({
    ...h,
    confidence: Math.round(h.confidence * 100) / 100,
    impact_share: Math.round(h.impact_share * 100) / 100,
    evidence_ids: ev.map((e) => e.id),
  }));
  return { causes, ruled_out, evidence: [...evidence.values()], spike };
}

export async function explain(t: Tenant, signal: Signal) {
  const ctx = analyze(await loadContext(t, signal));
  return { ctx, ...runRules(ctx) };
}
