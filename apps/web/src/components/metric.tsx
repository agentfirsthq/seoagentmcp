import type { SharedTask, Summary, Widget } from '@seoagentmcp/contracts';
import { ctr, num, pct, pos, rel } from '@seoagentmcp/ui/format';
import type { ReactNode } from 'react';
import { moved } from '~/components/blocks';
import { Delta } from '~/components/page';
import { Badge } from '~/components/ui/primitives';
import { scopeTotals } from '~/lib/dashboards';

export type Measure = Extract<Widget, { type: 'metric' }>['measure'];

export const MEASURE_LABEL: Record<Measure, string> = {
  clicks: 'Clicks',
  impressions: 'Impressions',
  ctr: 'CTR',
  position: 'Avg position',
  tasks: 'Open tasks',
};

/** A measure's value and its change against the prior period, over every site in scope. */
export function metricFigure(
  measure: Measure,
  summaries: Summary[],
  tasks: Pick<SharedTask, 'status'>[],
): { value: string; delta: ReactNode } {
  if (measure === 'tasks') {
    const open = tasks.filter((t) => t.status !== 'done');
    const waiting = open.filter((t) => t.status === 'new').length;
    return {
      value: num(open.length),
      delta: waiting ? (
        <span className="warn-t">{waiting} wait for you</span>
      ) : (
        <span className="muted">nothing waits for you</span>
      ),
    };
  }
  const t = scopeTotals(summaries);
  const cur = t?.current;
  const prev = t?.previous;
  if (measure === 'position')
    return {
      value: pos(cur?.position ?? null),
      delta: (
        <Delta
          v={cur?.position != null && prev?.position != null ? cur.position - prev.position : null}
          invert
          fmt={moved}
        />
      ),
    };
  return {
    value: measure === 'ctr' ? (cur ? ctr(cur.ctr) : '—') : num(cur?.[measure]),
    delta:
      cur && prev && !prev[measure] && cur[measure] ? (
        <Badge>new</Badge>
      ) : (
        <Delta v={rel(cur?.[measure], prev?.[measure])} fmt={pct} />
      ),
  };
}
