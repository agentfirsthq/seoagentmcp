import type { Outcome, SharedVerdict } from '@seoagentmcp/contracts';
import { pct } from '@seoagentmcp/ui/format';
import { Badge, type Tone } from './primitives';

const TONE: Record<Outcome, Tone> = {
  helped: 'ok',
  hurt: 'bad',
  no_effect: undefined,
  inconclusive: undefined,
  measuring: 'info',
};

const LABEL: Record<Outcome, string> = {
  helped: 'helped',
  hurt: 'hurt',
  no_effect: 'no effect',
  inconclusive: 'inconclusive',
  measuring: 'measuring',
};

/**
 * The one way to show a change's outcome: "helped +6%", "hurt −8%", "no effect", "day 3 of 14".
 * `outcome` may come from the verdict or, for a change without one, from the change itself.
 */
export function VerdictBadge({
  outcome,
  verdict,
  withPct = true,
  className,
}: {
  outcome: Outcome | null | undefined;
  verdict?: SharedVerdict | undefined;
  /** Append the measured change to helped / hurt. */
  withPct?: boolean;
  className?: string;
}) {
  if (!outcome) return <span className="muted">—</span>;
  const text =
    outcome === 'measuring' && verdict
      ? `day ${verdict.day} of ${verdict.window_days}`
      : verdict && withPct && (outcome === 'helped' || outcome === 'hurt')
        ? `${LABEL[outcome]} ${pct(verdict.pct, verdict.metric)}`
        : LABEL[outcome];
  return (
    <Badge tone={TONE[outcome]} className={className}>
      {text}
    </Badge>
  );
}
