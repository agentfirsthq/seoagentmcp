import type { Change, PageDetail, QueryRow } from '@seoagentmcp/contracts';
import { ctr, day, num, pct, pos, range } from '@seoagentmcp/ui/format';
import { createFileRoute, Link } from '@tanstack/react-router';
import { ArrowRight } from 'lucide-react';
import { Block, Kpi } from '~/components/blocks';
import { Delta } from '~/components/page';
import { BingBlock, VitalsBlock } from '~/components/sources';
import { Empty } from '~/components/states';
import { Fav } from '~/components/ui/primitives';
import { listSearch, source } from '~/lib/data';

const LIST_CAP = 5;
const CRAWL = [
  ['for_users', 'Answering users', 'Fetched live while an assistant answers someone'],
  ['for_search', 'AI search index', 'Kept for AI search results'],
  ['for_training', 'Model training', 'Collected for training data'],
] as const;

export const Route = createFileRoute('/_app/page')({
  validateSearch: (s: Record<string, unknown>) => ({
    ...listSearch(s),
    path: typeof s.path === 'string' && s.path.startsWith('/') ? s.path : '/',
  }),
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const ds = source(deps);
    const domain = deps.site ?? '';
    const [page, changes, queries] = await Promise.all([
      ds.getPage(domain, deps.path),
      ds.listChanges(domain),
      ds.listQueries(domain),
    ]);
    return {
      page,
      changes: changes
        .filter((c) => c.paths.includes(deps.path))
        .sort((a, b) => b.date.localeCompare(a.date)),
      queries: queries
        .filter((q) => q.top_path === deps.path)
        .sort((a, b) => b.clicks - a.clicks)
        .slice(0, LIST_CAP),
    };
  },
  head: ({ match }) => ({ meta: [{ title: `${match.search.path} · seoagentmcp` }] }),
  component: PagePage,
});

function PagePage() {
  const { page, changes, queries } = Route.useLoaderData();
  const { site, path } = Route.useSearch();
  return (
    <>
      <div className="head">
        <Link to="/pages" search={site ? { site } : {}} className="crumb">
          Pages
        </Link>
        <span className="slash">/</span>
        {site && <Fav domain={site} size={24} />}
        <h1 className="mono">{path}</h1>
        <span className="sp" />
        {page && <span className="muted small hide-sm">{range(page.period)}</span>}
        {site && (
          <Link to="/sites/$domain" params={{ domain: site }} className="btn sm">
            Open site
          </Link>
        )}
      </div>
      {page ? (
        <Loaded page={page} changes={changes} queries={queries} />
      ) : (
        <div className="page">
          <Empty>
            No Search Console data for this page in the last 28 days. Pick one from{' '}
            <Link to="/pages" search={site ? { site } : {}} className="underline">
              Pages
            </Link>
            .
          </Empty>
        </div>
      )}
    </>
  );
}

function Loaded({
  page,
  changes,
  queries,
}: {
  page: PageDetail;
  changes: Change[];
  queries: QueryRow[];
}) {
  const bySite = { site: page.site };
  return (
    <div className="page site">
      <div className="kpis">
        <Kpi
          label="Clicks"
          value={num(page.clicks)}
          delta={<Delta v={page.clicks_delta} fmt={pct} />}
        />
        <Kpi label="Impressions" value={num(page.impressions)} />
        <Kpi label="CTR" value={ctr(page.ctr)} />
        <Kpi label="Avg position" value={pos(page.position)} />
      </div>

      <div className="site-cols">
        <div className="stack">
          <VitalsBlock vitals={page.core_web_vitals} />
          <BingBlock bing={page.bing} />
          <GoogleAi page={page} />
          <Referrals page={page} />
          <Crawlers page={page} />
        </div>
        <div className="stack">
          <Block
            title="Queries"
            count={page.queries || undefined}
            more={
              <Link to="/queries" search={bySite}>
                All queries <ArrowRight />
              </Link>
            }
          >
            {queries.length ? (
              queries.map((q) => (
                <div key={q.query} className="mini">
                  <span className="grow ellipsis">{q.query}</span>
                  <span className="num">{num(q.clicks)}</span>
                  <span className="num muted">{pos(q.position)}</span>
                </div>
              ))
            ) : (
              <div className="muted">No query lands here first.</div>
            )}
          </Block>

          <Block
            title="Changes on this page"
            count={changes.length || undefined}
            more={
              changes.length > LIST_CAP && (
                <Link to="/changes" search={bySite}>
                  All changes <ArrowRight />
                </Link>
              )
            }
          >
            {changes.length ? (
              changes.slice(0, LIST_CAP).map((c) => (
                <Link key={c.id} to="/changes" search={bySite} className="mini link">
                  <span className="muted date">{day(c.date)}</span>
                  <span className="grow ellipsis">{c.title}</span>
                </Link>
              ))
            ) : (
              <div className="muted">No changes logged for this page.</div>
            )}
          </Block>
        </div>
      </div>
    </div>
  );
}

function GoogleAi({ page }: { page: PageDetail }) {
  const g = page.google_ai;
  if (!g) return null;
  return (
    <Block
      title="Google AI Overviews and AI Mode"
      count={g.clicks || undefined}
      more={g.clicks > 0 && <Delta v={g.clicks_delta} fmt={pct} />}
    >
      {g.impressions ? (
        <>
          <div className="mini">
            <span className="grow">Clicks</span>
            <Share part={g.clicks} total={Math.max(page.clicks, g.clicks)} />
            <span className="num">{num(g.clicks)}</span>
          </div>
          <div className="mini">
            <span className="grow">Impressions</span>
            <Share part={g.impressions} total={Math.max(page.impressions, g.impressions)} />
            <span className="num">{num(g.impressions)}</span>
          </div>
        </>
      ) : (
        <div className="muted">Google showed this page in no AI answer in this period.</div>
      )}
    </Block>
  );
}

function Referrals({ page }: { page: PageDetail }) {
  const r = page.ai_referrals;
  return (
    <Block
      title="Visits from AI assistants"
      count={r?.sessions || undefined}
      more={r && r.sessions > 0 && <Delta v={r.sessions_delta} fmt={pct} />}
    >
      {!r ? (
        <div className="muted">
          Connect Umami or GA4 to see visits from ChatGPT, Perplexity, Gemini and Claude.
        </div>
      ) : r.sessions ? (
        r.by_assistant.map((a) => (
          <div key={a.assistant} className="mini">
            <b className="grow">{a.assistant}</b>
            <Share part={a.sessions} total={r.sessions} />
            <span className="num">{num(a.sessions)}</span>
          </div>
        ))
      ) : (
        <div className="muted">No visits from AI assistants in this period.</div>
      )}
    </Block>
  );
}

function Crawlers({ page }: { page: PageDetail }) {
  const c = page.ai_crawlers;
  return (
    <Block title="AI crawler fetches" count={c?.requests || undefined}>
      {!c ? (
        <div className="muted">Connect Cloudflare to see which AI bots fetch this page.</div>
      ) : c.requests ? (
        <>
          {CRAWL.map(([key, label, hint]) => (
            <div key={key} className="mini" title={hint}>
              <span className="grow">{label}</span>
              <Share part={c[key]} total={c.requests} />
              <span className="num">{num(c[key])}</span>
            </div>
          ))}
          {c.by_bot.map((b) => (
            <div key={b.bot} className="mini">
              <span className="mono grow ellipsis">{b.bot}</span>
              <span className="muted">{b.category}</span>
              <span className="num">{num(b.requests)}</span>
            </div>
          ))}
        </>
      ) : (
        <div className="muted">No AI crawler fetched this page in this period.</div>
      )}
    </Block>
  );
}

function Share({ part, total }: { part: number; total: number }) {
  return (
    <span className="share" title={`${Math.round((part / total) * 100)}% of the total`}>
      <span style={{ width: `${(part / total) * 100}%` }} />
    </span>
  );
}
