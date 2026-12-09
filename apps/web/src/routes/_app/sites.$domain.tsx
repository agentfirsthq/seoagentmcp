import type { Change, PageRow, Site, SourceStatus, Task, Verdict } from '@seoagentmcp/contracts';
import { DotMatrix } from '@seoagentmcp/ui/charts';
import { ctr, day, num, pct, pos, range, rel, when } from '@seoagentmcp/ui/format';
import { createFileRoute, Link, useRouter } from '@tanstack/react-router';
import { ArrowRight } from 'lucide-react';
import { useState } from 'react';
import { Block, Kpi, moved } from '~/components/blocks';
import { Delta } from '~/components/page';
import { BingBlock, VitalsBlock } from '~/components/sources';
import { Empty } from '~/components/states';
import { Badge, Dot, Fav } from '~/components/ui/primitives';
import { VerdictBadge } from '~/components/ui/verdict-badge';
import { listSearch, source } from '~/lib/data';
import { setPaused } from '~/lib/sites';
import { SOURCE_TONE } from '~/lib/source-status';
import { changeOutcome } from '~/lib/views';

export const Route = createFileRoute('/_app/sites/$domain')({
  validateSearch: listSearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ params, deps }) => {
    const ds = source(deps);
    const [site, summary, series, changes, verdicts, tasks, pages] = await Promise.all([
      ds.getSite(params.domain),
      ds.getSummary(params.domain),
      ds.getSeries(params.domain, 'clicks'),
      ds.listChanges(params.domain),
      ds.listVerdicts(params.domain),
      ds.listTasks(params.domain),
      ds.listPages(params.domain),
    ]);
    return { site, summary, series, changes, verdicts, tasks, pages };
  },
  head: ({ params }) => ({ meta: [{ title: `${params.domain} · seoagentmcp` }] }),
  component: SitePage,
});

function SitePage() {
  const { site, ...rest } = Route.useLoaderData();
  if (!site) {
    return (
      <>
        <div className="head">
          <Link to="/sites" className="crumb">
            Sites
          </Link>
          <span className="slash">/</span>
          <h1>Not found</h1>
        </div>
        <div className="page">
          <Empty>
            Site not found. It may have been removed, or the domain is misspelled. Pick one from{' '}
            <Link to="/sites" className="underline">
              Sites
            </Link>
            .
          </Empty>
        </div>
      </>
    );
  }
  return <Loaded site={site} {...rest} />;
}

const LIST_CAP = 5;
function SourceRow({ s }: { s: SourceStatus }) {
  const tone = SOURCE_TONE[s.status];
  return (
    <div className="mini">
      <Dot tone={tone.dot} />
      <b>{s.kind.toUpperCase()}</b>
      <span className="muted grow" title={s.last_error ?? undefined}>
        {s.last_error ?? (s.last_success_at ? `synced ${when(s.last_success_at)}` : 'no sync yet')}
      </span>
      {s.status !== 'ok' && (
        <Badge tone={tone.badge}>
          {s.status === 'backfilling' && s.backfill
            ? `backfilling ${s.backfill.done}/${s.backfill.total}`
            : s.status}
        </Badge>
      )}
    </div>
  );
}

function Context({ site }: { site: Site }) {
  const [open, setOpen] = useState(false);
  if (!site.context.length)
    return (
      <div className="muted">No context yet. Agents and you can add facts about the site.</div>
    );
  return (
    <>
      <dl className={open ? 'ctx' : 'ctx clamp'}>
        {site.context.map((e) => (
          <div key={e.key}>
            <dt className="mono">
              {e.key}
              {e.locked && <Badge>locked</Badge>}
            </dt>
            <dd>{e.value}</dd>
          </div>
        ))}
      </dl>
      {site.context.some((e) => e.value.length > 180) && (
        <button type="button" className="link-btn" onClick={() => setOpen(!open)}>
          {open ? 'Show less' : 'Show all'}
        </button>
      )}
    </>
  );
}

type Summary = Awaited<ReturnType<ReturnType<typeof source>['getSummary']>>;
type Series = Awaited<ReturnType<ReturnType<typeof source>['getSeries']>>;

function SiteHead({ site, summary }: { site: Site; summary: Summary }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const toggleStatus = async () => {
    setBusy(true);
    try {
      await setPaused({ data: { domain: site.domain, paused: site.status !== 'paused' } });
      await router.invalidate();
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="head">
      <Link to="/sites" className="crumb">
        Sites
      </Link>
      <span className="slash">/</span>
      <Fav domain={site.domain} size={24} />
      <h1>{site.display_name}</h1>
      {site.status === 'paused' && <Badge tone="warn">paused</Badge>}
      <span className="sp" />
      <span className="muted small hide-sm">
        {summary ? `${range(summary.period)} vs prior 28 days` : 'Last 28 days'}
      </span>
      <button type="button" className="btn sm" disabled={busy} onClick={toggleStatus}>
        {site.status === 'paused' ? 'Resume collection' : 'Pause collection'}
      </button>
      <Link to="/data" search={{ site: site.domain }} className="btn sm">
        Open data
      </Link>
    </div>
  );
}

function Kpis({ summary }: { summary: Summary }) {
  const cur = summary?.current;
  const prev = summary?.previous;
  return (
    <div className="kpis">
      <Kpi
        label="Clicks"
        value={num(cur?.clicks)}
        delta={
          cur && prev && !prev.clicks ? (
            <Badge>new</Badge>
          ) : (
            <Delta v={rel(cur?.clicks, prev?.clicks)} fmt={pct} />
          )
        }
      />
      <Kpi
        label="Impressions"
        value={num(cur?.impressions)}
        delta={<Delta v={rel(cur?.impressions, prev?.impressions)} fmt={pct} />}
      />
      <Kpi
        label="CTR"
        value={cur ? ctr(cur.ctr) : '—'}
        delta={<Delta v={rel(cur?.ctr, prev?.ctr)} fmt={pct} />}
      />
      <Kpi
        label="Avg position"
        value={cur ? pos(cur.position) : '—'}
        delta={
          <Delta
            v={
              cur?.position != null && prev?.position != null ? cur.position - prev.position : null
            }
            invert
            fmt={moved}
          />
        }
      />
    </div>
  );
}

function DailyClicks({ site, summary, series }: { site: Site; summary: Summary; series: Series }) {
  return (
    <Block
      title="Clicks per day"
      more={
        summary && summary.partial_days > 0
          ? `last ${summary.partial_days} days still collecting`
          : undefined
      }
    >
      {series?.points.length ? (
        <DotMatrix points={series.points} partialFrom={series.partial_from} />
      ) : (
        <Empty>
          {site.data_from
            ? 'No daily series for this site yet.'
            : 'History loading. First numbers appear after the first Search Console sync.'}
        </Empty>
      )}
    </Block>
  );
}

function NeedsAttention({ tasks }: { tasks: Task[] }) {
  const open = tasks
    .filter((t) => t.status !== 'done')
    .sort((a, b) => Number(b.status === 'new') - Number(a.status === 'new'));
  return (
    <Block
      title="Needs attention"
      count={open.length || undefined}
      more={
        open.length > LIST_CAP && (
          <Link to="/tasks">
            All tasks <ArrowRight />
          </Link>
        )
      }
    >
      {open.length ? (
        open.slice(0, LIST_CAP).map((t) => (
          <Link key={t.id} to="/tasks/$id" params={{ id: t.id }} className="mini link">
            <span className="grow ellipsis">{t.title}</span>
            {t.status === 'new' ? (
              <Badge tone="warn">waits for you</Badge>
            ) : (
              <span className="muted">agent working</span>
            )}
          </Link>
        ))
      ) : (
        <div className="muted">Nothing waits for you on this site.</div>
      )}
    </Block>
  );
}

function RecentChanges({
  domain,
  changes,
  verdicts,
}: {
  domain: string;
  changes: Change[];
  verdicts: Verdict[];
}) {
  const bySite = { site: domain };
  const byChange = new Map(verdicts.map((v) => [v.change_id, v]));
  const recent = [...changes].sort((a, b) => b.date.localeCompare(a.date)).slice(0, LIST_CAP);
  return (
    <Block
      title="Recent changes"
      count={changes.length || undefined}
      more={
        changes.length > 0 && (
          <Link to="/changes" search={bySite}>
            All changes <ArrowRight />
          </Link>
        )
      }
    >
      {recent.length ? (
        recent.map((c) => {
          const verdict = byChange.get(c.id);
          return (
            <Link key={c.id} to="/changes" search={bySite} className="mini link">
              <span className="muted date">{day(c.date)}</span>
              <span className="grow ellipsis">{c.title}</span>
              <VerdictBadge outcome={changeOutcome({ change: c, verdict })} verdict={verdict} />
            </Link>
          );
        })
      ) : (
        <div className="muted">
          No changes logged yet. Agents record what they ship, and each change gets a verdict.
        </div>
      )}
    </Block>
  );
}

function TopPages({ domain, pages }: { domain: string; pages: PageRow[] }) {
  const top = [...pages].sort((a, b) => b.clicks - a.clicks).slice(0, LIST_CAP);
  return (
    <Block
      title="Top pages"
      more={
        pages.length > 0 && (
          <Link to="/pages" search={{ site: domain }}>
            All {pages.length} pages <ArrowRight />
          </Link>
        )
      }
    >
      {top.length ? (
        top.map((p) => (
          <Link
            key={p.path}
            to="/page"
            search={{ site: domain, path: p.path }}
            className="mini link"
          >
            <span className="mono grow ellipsis">{p.path}</span>
            <span className="num">{num(p.clicks)}</span>
            <span className="num delta">
              <Delta v={p.clicks_delta} fmt={pct} />
            </span>
          </Link>
        ))
      ) : (
        <div className="muted">Pages appear after the first Search Console sync.</div>
      )}
    </Block>
  );
}

function healthSummary(site: Site) {
  if (!site.sources.length) return undefined;
  const broken = site.sources.filter((s) => s.status !== 'ok').length;
  return broken ? <span className="down">{broken} need attention</span> : 'all sources ok';
}

function Health({ site }: { site: Site }) {
  return (
    <Block title="Health" more={healthSummary(site)}>
      {site.sources.length ? (
        site.sources.map((s) => <SourceRow key={s.kind} s={s} />)
      ) : (
        <div className="muted">No sources connected</div>
      )}
      {site.hosts.map((h) => (
        <div key={h.host} className="mini">
          <span className="muted">host</span>
          <span className="mono grow ellipsis">{h.host}</span>
          <Badge tone={h.role === 'seo' ? 'info' : undefined}>{h.role}</Badge>
        </div>
      ))}
    </Block>
  );
}

function Loaded({
  site,
  summary,
  series,
  changes,
  verdicts,
  tasks,
  pages,
}: {
  site: Site;
  summary: Summary;
  series: Series;
  changes: Change[];
  verdicts: Verdict[];
  tasks: Task[];
  pages: PageRow[];
}) {
  return (
    <>
      <SiteHead site={site} summary={summary} />
      <div className="page site">
        <Kpis summary={summary} />
        <DailyClicks site={site} summary={summary} series={series} />
        <div className="site-cols">
          <div className="stack">
            <NeedsAttention tasks={tasks} />
            <RecentChanges domain={site.domain} changes={changes} verdicts={verdicts} />
            <TopPages domain={site.domain} pages={pages} />
          </div>
          <div className="stack">
            <VitalsBlock vitals={summary?.core_web_vitals ?? null} />
            <BingBlock bing={summary?.bing ?? null} />
            <Health site={site} />
            <Block title="About this site" count={site.context.length || undefined}>
              <Context site={site} />
            </Block>
            <Block title="What the agent sees">
              <details>
                <summary className="muted small">get_summary, as an agent receives it</summary>
                <pre className="small">{JSON.stringify(summary, null, 2)}</pre>
              </details>
            </Block>
          </div>
        </div>
      </div>
    </>
  );
}
