import { describe, expect, it } from 'vitest';
import { agentRules } from './site-context.ts';

describe('agentRules', () => {
  it('a never line wins over alone and ask', () => {
    const r = agentRules([
      { key: 'rules_alone', value: 'publish posts\nspend money' },
      { key: 'rules_ask', value: 'SPEND MONEY\nedit titles' },
      { key: 'rules_never', value: 'spend money' },
    ]);
    expect(r).toEqual({ alone: ['publish posts'], ask: ['edit titles'], never: ['spend money'] });
  });

  it('a line in both alone and ask stays only in ask', () => {
    const r = agentRules([
      { key: 'rules_alone', value: 'fix 404s\npublish posts' },
      { key: 'rules_ask', value: 'Publish Posts' },
    ]);
    expect(r).toEqual({ alone: ['fix 404s'], ask: ['Publish Posts'], never: [] });
  });

  it('trims lines and drops blank ones', () => {
    const r = agentRules([{ key: 'rules_ask', value: '\n  edit titles  \n\n' }]);
    expect(r).toEqual({ alone: [], ask: ['edit titles'], never: [] });
  });

  it('missing rules keys give empty arrays', () => {
    const r = agentRules([{ key: 'product', value: 'MileTrack' }]);
    expect(r).toEqual({ alone: [], ask: [], never: [] });
  });
});
