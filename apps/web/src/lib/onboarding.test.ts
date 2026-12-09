import type { GscProperty } from '@seoagentmcp/contracts';
import { describe, expect, it } from 'vitest';
import { preselect } from './onboarding';

const prop = (property: string, clicks_28d: number, impressions_28d: number, added = false) =>
  ({ property, domain: property, clicks_28d, impressions_28d, added, merged: [] }) as GscProperty;

describe('preselect', () => {
  it('keeps added sites, picks sites search shows even without clicks, skips the dead ones', () => {
    const props = [
      prop('old', 0, 0, true),
      prop('big', 90, 4000),
      prop('new', 0, 40),
      prop('dead', 0, 0),
    ];
    expect([...preselect(props)].sort()).toEqual(['big', 'new', 'old']);
  });
});
