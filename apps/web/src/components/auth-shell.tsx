import type { ReactNode } from 'react';
import { Wordmark } from '~/components/brand';

// The backdrop is the landing's ClickField: daily clicks as dot columns with weekend dips,
// hollow days not in yet and a coral dot on the latest full day. Demo data only.
const STEP = 14;
const DAYS = 90;
const HOLLOW = 3;
const H = 560;
const LAST = DAYS - HOLLOW - 1;
const COLS = Array.from({ length: DAYS }, (_, i) => {
  const t = i / (DAYS - 1);
  const weekend = i % 7 === 5 || i % 7 === 6 ? -2.5 : 0;
  return Math.max(2, Math.round(4 + 26 * t ** 2.2 + weekend + Math.sin(i * 12.9898) * 1.6));
});

function ClickField() {
  return (
    <svg
      className="signin-field"
      viewBox={`0 0 ${DAYS * STEP} ${H}`}
      preserveAspectRatio="xMaxYMax slice"
      aria-hidden="true"
    >
      <defs>
        <pattern id="sf-dot" width={STEP} height={STEP} patternUnits="userSpaceOnUse">
          <circle cx={STEP / 2} cy={STEP / 2} r="2" className="sf-dot" />
        </pattern>
        <pattern id="sf-ring" width={STEP} height={STEP} patternUnits="userSpaceOnUse">
          <circle cx={STEP / 2} cy={STEP / 2} r="1.6" className="sf-ring" />
        </pattern>
      </defs>
      {COLS.map((n, i) => (
        <rect
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed series, the day index is the identity
          key={i}
          x={i * STEP}
          y={H - n * STEP}
          width={STEP}
          height={n * STEP}
          fill={i > LAST ? 'url(#sf-ring)' : 'url(#sf-dot)'}
        />
      ))}
      {COLS.slice(0, LAST + 1).map((n, i) => (
        <circle
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed series, the day index is the identity
          key={i}
          cx={i * STEP + STEP / 2}
          cy={H - n * STEP + STEP / 2}
          r="2.4"
          className={i === LAST ? 'sf-last' : 'sf-top'}
        />
      ))}
    </svg>
  );
}

function Preview() {
  return (
    <div className="signin-card" aria-hidden="true">
      <div className="sc-head">
        <span>trailgear.example</span>
        <span>last 28 days</span>
      </div>
      <div className="sc-kpis">
        <div>
          <span>Clicks</span>
          <b>4,210</b>
          <i className="up">▲ 12%</i>
        </div>
        <div>
          <span>Impressions</span>
          <b>182,904</b>
          <i className="up">▲ 9%</i>
        </div>
      </div>
      <div className="sc-change">
        <div>
          <span>Agent shipped</span>
          <b>New title on /boots/winter</b>
        </div>
        <em>Helped · +18%</em>
      </div>
    </div>
  );
}

export function AuthShell({ top, children }: { top?: ReactNode; children: ReactNode }) {
  return (
    <div className="signin">
      <main className="signin-main">
        <Wordmark className="signin-logo" />
        <div className="signin-body">
          {top}
          {children}
        </div>
        <div className="signin-foot">Runs on your Cloudflare account. Your data stays there.</div>
      </main>
      <aside className="signin-art">
        <div className="signin-pitch">
          <b>Your search data, for your agent.</b>
          <span>
            Search Console, Bing and analytics in one place your agent can read and act on.
          </span>
        </div>
        <Preview />
        <ClickField />
      </aside>
    </div>
  );
}
