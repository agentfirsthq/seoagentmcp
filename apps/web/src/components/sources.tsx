import type {
  BingPage,
  BingSite,
  FormFactorVitals,
  Vital,
  WebVitals,
} from '@seoagentmcp/contracts';
import { day, num, pct, pos } from '@seoagentmcp/ui/format';
import { Block } from '~/components/blocks';
import { Delta } from '~/components/page';
import { Badge } from '~/components/ui/primitives';

const VITALS = [
  ['lcp', 'LCP', (v: number) => `${(v / 1000).toFixed(1)} s`],
  ['inp', 'INP', (v: number) => `${Math.round(v)} ms`],
  ['cls', 'CLS', (v: number) => v.toFixed(2)],
] as const;
const TONE = { good: 'ok', needs_improvement: 'warn', poor: 'bad' } as const;

export function BingBlock({ bing }: { bing: BingSite | BingPage | null }) {
  if (!bing) return null;
  return (
    <Block title="Bing">
      <div className="mini">
        <span className="grow">Clicks</span>
        <Delta v={bing.clicks_delta} fmt={pct} />
        <span className="num">{num(bing.clicks)}</span>
      </div>
      <div className="mini">
        <span className="grow">Impressions</span>
        {'impressions_delta' in bing && <Delta v={bing.impressions_delta} fmt={pct} />}
        <span className="num">{num(bing.impressions)}</span>
      </div>
      {'position' in bing && (
        <div className="mini">
          <span className="grow">Avg position</span>
          <span className="num">{pos(bing.position)}</span>
        </div>
      )}
      {'crawl' in bing && bing.crawl && (
        <>
          <div className="mini">
            <span className="grow">Pages crawled</span>
            <span className="num">{num(bing.crawl.crawled_pages)}</span>
          </div>
          <div className="mini">
            <span className="grow">Crawl errors</span>
            <span className="num">{num(bing.crawl.errors)}</span>
          </div>
          <div className="mini">
            <span className="grow">Blocked by robots.txt</span>
            <span className="num">{num(bing.crawl.blocked_by_robots)}</span>
          </div>
        </>
      )}
    </Block>
  );
}

function Cell({ v, fmt }: { v: Vital | null | undefined; fmt: (n: number) => string }) {
  return (
    <span className="num vital">
      {v ? <Badge tone={TONE[v.rating]}>{fmt(v.p75)}</Badge> : <span className="muted">—</span>}
    </span>
  );
}

export function VitalsBlock({ vitals }: { vitals: WebVitals | null }) {
  if (!vitals) return null;
  const cols: [string, FormFactorVitals | null][] = [
    ['Phone', vitals.phone],
    ['Desktop', vitals.desktop],
  ];
  return (
    <Block title="Core Web Vitals" more={`Chrome visits, ${day(vitals.collected)}`}>
      <div className="mini muted">
        <span className="grow">75th percentile</span>
        {cols.map(([label]) => (
          <span key={label} className="num vital">
            {label}
          </span>
        ))}
      </div>
      {VITALS.map(([key, label, fmt]) => (
        <div key={key} className="mini">
          <b className="grow">{label}</b>
          {cols.map(([name, v]) => (
            <Cell key={name} v={v?.[key]} fmt={fmt} />
          ))}
        </div>
      ))}
    </Block>
  );
}
