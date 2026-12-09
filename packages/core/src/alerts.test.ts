import { describe, expect, it } from 'vitest';
import { domainAlert, queryAlerts, weeklyDrop } from './alerts.ts';

describe('alerts', () => {
  it('domain clicks halved fires, a small domain stays quiet', () => {
    expect(domainAlert(100, 50)).toMatchObject({ metric: 'clicks' });
    expect(domainAlert(100, 60)).toBeNull();
    expect(domainAlert(10, 0)).toBeNull();
  });

  it('a tracked query fires on a position drop and on halved clicks, each once', () => {
    const fired = queryAlerts(
      { clicks: 20, impressions: 100, position: 3 },
      { clicks: 8, impressions: 90, position: 7 },
    );
    expect(fired.map((f) => f.metric)).toEqual(['position', 'clicks']);
    expect(
      queryAlerts(
        { clicks: 5, impressions: 10, position: 3 },
        { clicks: 0, impressions: 10, position: 9 },
      ),
    ).toEqual([]);
  });

  it('weeklyDrop fires on a week well below the 28-day normal only', () => {
    const normal = Array.from({ length: 28 }, (_, i) => 20 + (i % 3));
    expect(weeklyDrop([...normal, ...Array(7).fill(10)])).toMatchObject({ week: 10 });
    expect(weeklyDrop([...normal, ...Array(7).fill(21)])).toBeNull();
    expect(weeklyDrop([...Array(28).fill(2), ...Array(7).fill(0)])).toBeNull();
  });
});
