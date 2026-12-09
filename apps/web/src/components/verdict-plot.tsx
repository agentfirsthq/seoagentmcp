import type { Verdict } from '@seoagentmcp/contracts';
import { VerdictChart } from '@seoagentmcp/ui/charts';

export const metricLabel = (s: string) =>
  s === 'ai_share' ? 'Share of AI answers' : s.charAt(0).toUpperCase() + s.slice(1);

export const isMeasured = (v: Verdict | undefined | null): v is Verdict =>
  !!v && (v.metric === 'ai_share' || (v.before.length > 0 && v.after.length > 0));

// An AI verdict's series holds one 0 or 100 per answer, so the mean is the pooled share and the length the runs.
const side = (runs: number[]) => {
  const hits = runs.filter((v) => v > 0).length;
  return `${Math.round((hits / Math.max(runs.length, 1)) * 100)}% (${hits}/${runs.length})`;
};

export function VerdictPlot({
  verdict,
  date,
  legendClass = 'legend',
}: {
  verdict: Verdict;
  date: string;
  legendClass?: string;
}) {
  if (verdict.metric === 'ai_share')
    return verdict.before.length && verdict.after.length ? (
      <div className="hstack wrap">
        <span className="big">{side(verdict.before)}</span>
        <span className="muted">→</span>
        <span className="big">{side(verdict.after)}</span>
        <span className="muted">share of AI answers</span>
      </div>
    ) : (
      <div className="muted">
        No answers to compare: the collector, model or engine changed, or there are none yet.
      </div>
    );
  return (
    <>
      <div className={legendClass}>
        <span>
          <i className="c1" />
          After
        </span>
        <span>
          <i className="base" />
          Before
        </span>
        <span>
          <i className="hatch" />
          Expected if nothing changed
        </span>
      </div>
      <VerdictChart
        pre={verdict.before}
        post={verdict.after}
        date={date}
        label="Shipped"
        metric={metricLabel(verdict.metric)}
        span={verdict.window_days}
        expected={verdict.expected}
      />
    </>
  );
}
