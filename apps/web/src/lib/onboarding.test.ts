import type { GscProperty } from '@seoagentmcp/contracts';
import { describe, expect, it } from 'vitest';
import { preselect } from './onboarding';

const prop = (property: string, clicks_28d: number, added = false) =>
  ({ property, domain: property, clicks_28d, added, merged: [] }) as unknown as GscProperty;

describe('preselect', () => {
  it('keeps added sites, picks sites with clicks and skips the dead ones', () => {
    const props = [prop('old', 0, true), prop('big', 90), prop('dead', 0)];
    expect([...preselect(props)].sort()).toEqual(['big', 'old']);
  });
});
