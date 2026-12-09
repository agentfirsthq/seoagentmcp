import type { ReactNode } from 'react';
import { day } from '../format';
import { line, px, Tip, TipRow, tickAnchor, useHoverTip, useSvgId, useWidth } from './base';

type Series = { label: string; values: number[] };
type Marker = { date: string; title: string };

const dayOf = (d: string) => Date.parse(`${d}T00:00:00Z`) / 864e5;
const pct = (v: number | undefined) => `${Math.round((v ?? 0) * 100)}%`;

/** Two shares (0–1) on a 0–100% axis at irregular run dates, x scaled by calendar time; markers flag changes. */
export function ShareTrend({
  dates,
  a,
  c,
  markers = [],
  detail,
}: {
  dates: string[];
  a: Series;
  c: Series;
  markers?: Marker[];
  detail?: (i: number) => ReactNode;
}) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const id = useSvgId();
  const { hover, tip, show, hide } = useHoverTip();
  const H = 190;
  const T = 12;
  const B = 22;
  const R = 44;
  const n = dates.length;
  const iw = W - R;
  const first = dayOf(dates[0] ?? '');
  const span = Math.max(dayOf(dates[n - 1] ?? '') - first, 1);
  const xd = (d: string) => (n < 2 ? iw : ((dayOf(d) - first) / span) * iw);
  const x = (i: number) => xd(dates[i] ?? '');
  const y = (v: number) => T + (1 - v) * (H - T - B);
  const path = (s: number[]) => line(s.map((v, i) => [x(i), y(v)]));
  const ex = x(n - 1);
  const ea = y(a.values[n - 1] ?? 0);
  const ec = y(c.values[n - 1] ?? 0);
  const ticks = [...new Set([0, Math.round((n - 1) / 2), n - 1])].filter(
    (i, k, all) => k === 0 || x(i) - x(all[k - 1] ?? 0) > 70,
  );
  const shown = markers.filter((m) => dayOf(m.date) >= first && dayOf(m.date) <= first + span);
  const nearest = (cx: number) =>
    dates.reduce((best, _, i) => (Math.abs(x(i) - cx) < Math.abs(x(best) - cx) ? i : best), 0);
  return (
    <div ref={ref}>
      <svg
        className="ch"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`${a.label} and ${c.label} by run`}
      >
        <defs>
          <pattern id={`${id}d`} width="16" height="16" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r="1" style={{ fill: 'var(--faint)' }} />
          </pattern>
          <linearGradient id={`${id}f`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" style={{ stopColor: 'var(--c1)', stopOpacity: 0.22 }} />
            <stop offset="1" style={{ stopColor: 'var(--c1)', stopOpacity: 0 }} />
          </linearGradient>
          <filter id={`${id}g`} x="-20%" y="-50%" width="140%" height="200%">
            <feGaussianBlur stdDeviation="5" />
          </filter>
        </defs>
        <rect x="0" y={T} width={iw} height={H - T - B} fill={`url(#${id}d)`} />
        {[0.5, 1].map((v) => (
          <g key={v}>
            <line x1="0" x2={iw} y1={y(v)} y2={y(v)} style={{ stroke: 'var(--faint)' }} />
            <text x={iw + 10} y={y(v) + 4}>
              {pct(v)}
            </text>
          </g>
        ))}
        {shown.map((m) => (
          <g key={`${m.date}${m.title}`}>
            <title>{`${day(m.date)}: ${m.title}`}</title>
            <line
              x1={xd(m.date)}
              x2={xd(m.date)}
              y1={T}
              y2={H - B}
              style={{ stroke: 'var(--c5)' }}
              strokeDasharray="2 4"
              opacity=".6"
            />
            <circle cx={xd(m.date)} cy={H - B} r="3.5" style={{ fill: 'var(--c5)' }} />
          </g>
        ))}
        {n > 1 && <path d={`${path(a.values)}L${ex},${H - B}L0,${H - B}Z`} fill={`url(#${id}f)`} />}
        <path
          d={path(c.values)}
          fill="none"
          style={{ stroke: 'var(--muted)' }}
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d={path(a.values)}
          fill="none"
          style={{ stroke: 'var(--c1)' }}
          strokeWidth="6"
          opacity=".35"
          filter={`url(#${id}g)`}
        />
        <path
          d={path(a.values)}
          fill="none"
          style={{ stroke: 'var(--c1)' }}
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <circle
          cx={ex}
          cy={ec}
          r="4"
          style={{ fill: 'var(--muted)', stroke: 'var(--card)' }}
          strokeWidth="2"
        />
        <circle
          cx={ex}
          cy={ea}
          r="4.5"
          style={{ fill: 'var(--c1)', stroke: 'var(--card)' }}
          strokeWidth="2"
        />
        {ticks.map((i) => (
          <text key={i} x={x(i)} y={H - 6} textAnchor={tickAnchor(i, n)}>
            {day(dates[i] ?? '')}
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
              cy={y(a.values[hover] ?? 0)}
              r="4"
              style={{ fill: 'var(--c1)', stroke: 'var(--card)' }}
              strokeWidth="2"
            />
          </g>
        )}
        {/* biome-ignore lint/a11y/noStaticElementInteractions: hover-only crosshair */}
        <rect
          x="0"
          y="0"
          width={iw}
          height={H - B}
          fill="transparent"
          onMouseMove={(e) => {
            const i = nearest(px(e));
            show(
              i,
              e,
              <>
                <div className="d">{day(dates[i] ?? '')}</div>
                <TipRow k={a.label} v={pct(a.values[i])} sw="var(--c1)" />
                <TipRow k={c.label} v={pct(c.values[i])} sw="var(--muted)" />
                {detail?.(i)}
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
