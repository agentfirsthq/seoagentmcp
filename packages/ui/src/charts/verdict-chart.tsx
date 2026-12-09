import { day, num } from '../format';
import { verdictStats } from '../stats';
import { line, nice, px, Tip, TipRow, tickAnchor, useHoverTip, useSvgId, useWidth } from './base';

/**
 * Before/after around a change: muted baseline, accent line after the cut, hatched expected band.
 * `date` is the change day (the first `post` point); `span` is the planned window (14 days).
 * `expected` is the server verdict's control-adjusted expectation per post day; when given, the
 * tooltip quotes it so the chart agrees with the verdict badge.
 * `width` fixes the drawing width for static renders (the landing); the vc-* classes are its animation hooks.
 */
export function VerdictChart({
  pre,
  post,
  date,
  label,
  metric = 'Clicks',
  span = 14,
  expected,
  alert,
  width,
  className = 'ch',
}: {
  pre: number[];
  post: number[];
  date: string;
  label: string;
  metric?: string;
  span?: number;
  expected?: number[];
  alert?: boolean;
  width?: number;
  className?: string;
}) {
  const [ref, W] = useWidth<HTMLDivElement>(width);
  const hid = useSvgId();
  const { hover, tip, show, hide } = useHoverTip();
  const H = 180;
  const T = 26;
  const B = 22;
  const R = 30;
  const iw = W - R;
  const s0 = [...pre, ...post];
  const cut = pre.length;
  const n = cut + Math.max(span, post.length);
  // note: the drawn band is always the pre-change mean ±2σ, even with a server verdict; the verdict's
  // own expectation is only quoted in the tooltip. Draw the control-adjusted band once the API ships its σ.
  const { lo: blo, hi: bhi } = verdictStats(pre, post);
  const vals = [...s0, blo, bhi];
  const st = nice(Math.max(...vals) - Math.min(...vals) || 1);
  const lo = Math.floor(Math.min(...vals) / st) * st;
  const hi = Math.max(lo + st, Math.ceil(Math.max(...vals) / st) * st);
  const x = (i: number) => (i / Math.max(n - 1, 1)) * iw;
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const path = (a: number, b: number) => line(s0.slice(a, b).map((v, k) => [x(a + k), y(v)]));
  const at = (i: number) => {
    const d = new Date(`${date}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - cut + i);
    return d.toISOString().slice(0, 10);
  };
  const cx = x(cut - 0.5);
  const last = s0.length - 1;
  const out = alert ? post.findIndex((v) => v < blo || v > bhi) : -1;
  const ox = x(cut + out);
  const oy = y(post[out] ?? 0);
  const ticks = [];
  for (let v = lo + st; v < hi; v += st) ticks.push(v);
  return (
    <div ref={ref}>
      <svg
        className={className}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`${metric} before and after ${label}`}
      >
        <defs>
          <pattern
            id={hid}
            width="6"
            height="6"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(135)"
          >
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="6"
              style={{ stroke: 'var(--muted)' }}
              strokeWidth="1"
              opacity=".45"
            />
          </pattern>
        </defs>
        {ticks.map((v) => (
          <g key={v}>
            <line x1="0" x2={iw} y1={y(v)} y2={y(v)} style={{ stroke: 'var(--border)' }} />
            <text x={W} y={y(v) + 3} textAnchor="end">
              {num(v)}
            </text>
          </g>
        ))}
        <rect
          x="0"
          y={y(bhi)}
          width={cx}
          height={y(blo) - y(bhi)}
          style={{ fill: 'var(--subtle)' }}
        />
        <rect x={cx} y={y(bhi)} width={iw - cx} height={y(blo) - y(bhi)} fill={`url(#${hid})`} />
        <line
          x1={cx}
          x2={cx}
          y1={T - 12}
          y2={H - B}
          style={{ stroke: 'var(--foreground)' }}
          strokeWidth="1"
        />
        <text x={cx + 6} y={T - 4} style={{ fill: 'var(--foreground)' }}>
          {label} · {day(at(cut))}
        </text>
        <path
          className="vc-line"
          pathLength={1}
          d={path(0, cut)}
          fill="none"
          style={{ stroke: 'var(--muted)' }}
          strokeWidth="2"
          strokeLinejoin="round"
        />
        {post.length > 0 && (
          <>
            <path
              className="vc-line vc-after"
              pathLength={1}
              d={`M${x(cut - 1)},${y(pre[cut - 1] ?? 0)}${path(cut, s0.length).replace('M', 'L')}`}
              fill="none"
              style={{ stroke: 'var(--c1)' }}
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <circle
              className="vc-mark"
              cx={x(last)}
              cy={y(s0[last] ?? 0)}
              r="4.5"
              style={{ fill: 'var(--c1)', stroke: 'var(--card)' }}
              strokeWidth="2"
            />
          </>
        )}
        {out >= 0 && (
          <g className="vc-mark">
            <circle
              cx={ox}
              cy={oy}
              r="8"
              style={{ fill: 'none', stroke: 'var(--danger)' }}
              strokeWidth="1.5"
            />
            <line
              x1={ox}
              x2={ox}
              y1={oy + 8}
              y2={H - B - 4}
              strokeDasharray="2 2"
              style={{ stroke: 'var(--danger)' }}
            />
            <text
              x={ox - 6}
              y={H - B - 4}
              textAnchor="end"
              paintOrder="stroke"
              strokeWidth="5"
              strokeLinejoin="round"
              style={{ fill: 'var(--danger)', stroke: 'var(--card)' }}
            >
              left range · {day(at(cut + out))}
            </text>
          </g>
        )}
        {[0, cut, n - 1].map((i) => (
          <text key={i} x={x(i)} y={H - 6} textAnchor={tickAnchor(i, n)}>
            {day(at(i))}
          </text>
        ))}
        {hover >= 0 && (
          <g>
            <line
              x1={x(hover)}
              x2={x(hover)}
              y1={T}
              y2={H - B}
              style={{ stroke: 'var(--faint)' }}
            />
            <circle
              cx={x(hover)}
              cy={y(s0[hover] ?? 0)}
              r="4"
              strokeWidth="2"
              style={{ stroke: 'var(--card)', fill: hover >= cut ? 'var(--c1)' : 'var(--muted)' }}
            />
          </g>
        )}
        {/* biome-ignore lint/a11y/noStaticElementInteractions: hover-only crosshair */}
        <rect
          x="0"
          y="0"
          width={x(last) + 4}
          height={H - B}
          fill="transparent"
          onMouseMove={(e) => {
            const i = Math.max(0, Math.min(last, Math.round((px(e) / iw) * (n - 1))));
            const after = i >= cut;
            show(
              i,
              e,
              <>
                <div className="d">
                  {day(at(i))} · {after ? `day ${i - cut + 1} of ${span}` : 'baseline'}
                </div>
                <TipRow k={metric} v={num(s0[i] ?? 0)} sw={after ? 'var(--c1)' : 'var(--muted)'} />
                <TipRow
                  k="Expected"
                  v={
                    after && expected?.[i - cut] != null
                      ? num(expected[i - cut])
                      : `${num(blo)}–${num(bhi)}`
                  }
                />
              </>,
            );
          }}
          onMouseLeave={hide}
        />
      </svg>
      <Tip tip={tip} />
    </div>
  );
}
