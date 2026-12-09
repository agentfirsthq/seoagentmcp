import { readFileSync } from 'node:fs';
import { estimateCost, MARKET, type MarketTool } from '@seoagentmcp/core';
import { expect, it } from 'vitest';
import { z } from 'zod';
import { tools } from './tools.ts';

// The site renders /docs/tools from this file; `pnpm --filter @seoagentmcp/mcp test -u` rewrites it.
const target = '../../../apps/site/src/data/tools.json';
const skill = readFileSync(new URL('../../../apps/site/public/SKILL.md', import.meta.url), 'utf8');

const groups = [...skill.matchAll(/^### (.+)\n([\s\S]*?)(?=^#{2,3} )/gm)].flatMap(
  ([, group, body]) =>
    [...(body ?? '').matchAll(/^- `([a-z_]+)`/gm)].map(([, name]) => [name, group] as const),
);
const groupOf = new Map(groups);

const sample: Record<MarketTool, { body: object; label: string }> = {
  keyword_metrics: { body: { keywords: Array(10).fill('') }, label: '10 keywords' },
  serp_snapshot: { body: { depth: 10 }, label: 'top 10 results' },
};

it('tools.json for the docs matches the tool definitions', async () => {
  const docs = tools.map((t) => {
    const market = t.name in MARKET ? sample[t.name as MarketTool] : null;
    return {
      name: t.name,
      group: groupOf.get(t.name) ?? 'Other',
      description: t.description,
      write: Boolean(t.write),
      price: market
        ? `$${estimateCost(t.name as MarketTool, market.body).toFixed(3)} for ${market.label}`
        : null,
      input: z.toJSONSchema(t.input, { io: 'input' }),
    };
  });
  expect(docs.filter((d) => d.group === 'Other').map((d) => d.name)).toEqual([]);
  await expect(`${JSON.stringify(docs, null, 2)}\n`).toMatchFileSnapshot(target);
});
