import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { tools } from './tools.ts';

const skill = readFileSync(new URL('../../../apps/site/public/SKILL.md', import.meta.url), 'utf8');

describe('SKILL.md', () => {
  it('documents every registered tool by name', () => {
    const missing = tools.map((t) => t.name).filter((name) => !skill.includes(`\`${name}\``));
    expect(missing).toEqual([]);
  });

  it('ends with the completeness marker', () => {
    const last = skill
      .split('\n')
      .filter((line) => line.trim() !== '')
      .at(-1);
    expect(last).toBe('END SKILL v1');
  });
});
