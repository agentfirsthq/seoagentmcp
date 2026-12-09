import type { CSSProperties } from 'react';
import { day, num } from '../format';
import { dayTicks, nice, Tip, TipRow, tickAnchor, useHoverTip, useWidth } from './base';

type Point = { date: string; value: number };

/**
 * Daily columns of dots; days from `partialFrom` on are hollow (Search Console still collecting).
 * `mark` draws a labelled line before that day. Each dot carries --o (its opacity) and --d (a stagger
 * delay) so a static render can fade the columns in with CSS.
 */
export function DotMatrix({
  points,
  partialFrom,
  label = 'Clicks',
  mark,
  width,
  className = 'ch',
}: {
  points: Point[];
  partialFrom?: string | null;
  label?: string;
  mark?: { date: string; label: string };
  width?: number;
  className?: string;
}) {
  const [ref, W] = useWidth<HTMLDivElement>(width);
  const { hover, tip, show, hide } = useHoverTip();
  const H = 170;
  const B = 22;
  const PW = W - 40;
  const n = points.length;
  const slot = PW / Math.max(n, 1);
  const step = 7;
  const rows = Math.floor((H - B - 6) / step);
  const top = Math.max(1, ...points.map((p) => p.value));
  const st = nice(top);
  const max = Math.ceil(top / st) * st;
  const dx = Math.min(3.6, slot / 4.5);
  const r0 = Math.min(2.6, dx * 0.8);
  const grid = [];
  for (let v = st; v <= max; v += st) grid.push(v);
  const mi = mark ? points.findIndex((p) => p.date === mark.date) : -1;
  return (
    <div ref={ref}>
      <svg
        className={className}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`${label} by day`}
      >
        {grid.map((v) => {
          const y = H - B - (v / max) * rows * step;
          return (
            <g key={v}>
              <line x1="0" x2={PW} y1={y} y2={y} style={{ stroke: 'var(--border)' }} />
              <text x={W} y={y + 3} textAnchor="end">
                {num(v)}
              </text>
            </g>
          );
        })}
        {points.map((p, i) => {
          const k = Math.round((p.value / max) * rows);
          const cx = i * slot + slot / 2;
          const hollow = partialFrom != null && p.date >= partialFrom;
          const dots = [];
          for (let r = 0; r < k; r++) {
            const o = 0.18 + 0.82 * ((r + 1) / k) ** 1.6;
            const cy = H - B - 4 - r * step;
            const style = { '--o': o.toFixed(2), '--d': `${(i * 0.03 + r * 0.012).toFixed(3)}s` };
            for (const d of [-dx, dx])
              dots.push(
                hollow ? (
                  <circle
                    key={`${r}${d}`}
                    cx={cx + d}
                    cy={cy}
                    r={r0 - 0.3}
                    style={{ ...style, fill: 'none', stroke: 'var(--muted)' } as CSSProperties}
                    strokeWidth="1"
                    opacity={o}
                  />
                ) : (
                  <circle
                    key={`${r}${d}`}
                    cx={cx + d}
                    cy={cy}
                    r={r0}
                    opacity={o}
                    style={style as CSSProperties}
                  />
                ),
              );
          }
          return (
            // biome-ignore lint/a11y/noStaticElementInteractions: hover-only tooltip; values are also in the tables
            <g
              key={p.date}
              className={hover === i ? 'dcol on' : 'dcol'}
              onMouseMove={(e) => {
                show(
                  i,
                  e,
                  <>
                    <div className="d">
                      {day(p.date)}
                      {hollow ? ' · still collecting' : ''}
                    </div>
                    <TipRow k={label} v={num(p.value)} />
                  </>,
                );
              }}
              onMouseLeave={hide}
            >
              {dots}
              <rect x={i * slot} y="0" width={slot} height={H - B} fill="transparent" />
            </g>
          );
        })}
        {mi >= 0 && mark && (
          <>
            <line
              x1={mi * slot}
              x2={mi * slot}
              y1="4"
              y2={H - B}
              style={{ stroke: 'var(--foreground)' }}
              strokeWidth="1"
            />
            <text x={mi * slot + 6} y="12" style={{ fill: 'var(--foreground)' }}>
              {mark.label} · {day(mark.date)}
            </text>
          </>
        )}
        {dayTicks(n, PW).map((i) => (
          <text
            key={`t${i}`}
            x={i === 0 ? 0 : i === n - 1 ? (i + 1) * slot : i * slot + slot / 2}
            y={H - 6}
            textAnchor={tickAnchor(i, n)}
          >
            {day(points[i]?.date ?? '')}
          </text>
        ))}
      </svg>
      <Tip tip={tip} />
    </div>
  );
}
