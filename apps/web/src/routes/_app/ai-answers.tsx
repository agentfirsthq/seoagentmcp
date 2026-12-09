import type { AiAnswers, AiPromptRuns } from '@seoagentmcp/contracts';
import { ShareTrend } from '@seoagentmcp/ui/charts';
import { day, num, plural } from '@seoagentmcp/ui/format';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { ArrowRight, Clock, X } from 'lucide-react';
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react';
import { Block, Kpi } from '~/components/blocks';
import { Head, SitePicker } from '~/components/page';
import { Badge, Button, Tabs, type Tone } from '~/components/ui/primitives';
import { listSearch, source } from '~/lib/data';

const LIST_CAP = 8;
const VISIBLE = new Set(['recommended', 'cited', 'mentioned']);
const TONES: Record<string, Tone> = {
  recommended: 'ok',
  cited: 'ok',
  mentioned: 'info',
  failed: 'warn',
  timeout: 'warn',
  signed_out: 'warn',
};
const ENGINE_NAMES: Record<string, string> = {
  chatgpt: 'ChatGPT',
  perplexity: 'Perplexity',
  gemini: 'Gemini',
  claude: 'Claude',
  copilot: 'Copilot',
  google_aio: 'Google AI Overview',
  google_ai_mode: 'Google AI Mode',
};
const OUTCOMES: Record<string, string> = {
  recommended: 'Recommended',
  cited: 'Cited',
  mentioned: 'Named, no link',
  absent: 'Absent',
  failed: 'Failed',
  timeout: 'Timed out',
  signed_out: 'Signed out',
};
const STEPS = [
  ['suggest_ai_prompts', 'drafts questions buyers ask, from your Search Console queries.'],
  ['get_ai_prompts_due', 'lists what your agent should ask each assistant today.'],
  ['record_ai_answers', 'stores the answers, with the sites each one links to.'],
] as const;
const RANGES = [
  { value: '28', label: '28d' },
  { value: '90', label: '90d' },
  { value: 'all', label: 'All' },
] as const;
type RangeKey = (typeof RANGES)[number]['value'];

export const Route = createFileRoute('/_app/ai-answers')({
  validateSearch: listSearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const ds = source(deps);
    const sites = (await ds.listSites()).map((s) => s.domain);
    const domain = deps.site ?? sites[0];
    return { sites, domain, data: domain ? await ds.getAiAnswers(domain) : null };
  },
  head: () => ({ meta: [{ title: 'AI answers · seoagentmcp' }] }),
  component: AiAnswersPage,
});

const isVisible = (p: AiAnswers['prompts'][number]) =>
  Object.values(p.result).some((r) => VISIBLE.has(r));
const byDemand = (a: { demand: number | null }, b: { demand: number | null }) =>
  (b.demand ?? -1) - (a.demand ?? -1);
const percent = (v: number | null) => (v == null ? '—' : `${Math.round(v * 100)}%`);
const shiftDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 864e5).toISOString().slice(0, 10);

function AiAnswersPage() {
  const { sites, domain, data } = Route.useLoaderData();
  const navigate = useNavigate();
  return (
    <>
      <Head title="AI answers" count={data ? plural(data.answers, 'answer') : undefined}>
        {sites.length > 1 && domain && (
          <SitePicker
            sites={sites}
            value={[domain]}
            single
            allLabel={null}
            align="end"
            onChange={(v) => v[0] && navigate({ to: '/ai-answers', search: { site: v[0] } })}
          />
        )}
      </Head>
      <div className="page site">{data?.answers ? <Loaded data={data} /> : <Setup />}</div>
    </>
  );
}

function Setup() {
  return (
    <Block title="Set up AI answers">
      <div className="muted">
        See whether ChatGPT, Perplexity, Gemini and Google AI mention and link to your site.
      </div>
      {STEPS.map(([tool, text], i) => (
        <div key={tool} className="mini">
          <span className="muted">{i + 1}</span>
          <span className="grow">
            <b className="mono">{tool}</b> <span className="muted">{text}</span>
          </span>
        </div>
      ))}
      <div className="muted">
        Ask your agent to run them. To have answers collected without your agent, add a treg.to key
        under{' '}
        <Link to="/connect/$source" params={{ source: 'market' }} className="underline">
          Settings → Connections → Market data
        </Link>
        .
      </div>
    </Block>
  );
}

function Loaded({ data }: { data: AiAnswers }) {
  const { non_brand: nb, brand } = data.headline;
  const engines = data.engines.map((e) => e.engine);
  const asked = data.prompts.filter((p) => Object.keys(p.result).length).sort(byDemand);
  const seen = asked.filter(isVisible);
  const missing = asked.filter((p) => !isVisible(p));
  const unasked = data.prompts.length - asked.length;
  const unlinked = seen.filter(
    (p) => !Object.values(p.result).some((r) => r !== 'mentioned' && VISIBLE.has(r)),
  ).length;
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      <Runs site={data.site} promptId={open} onClose={() => setOpen(null)} />
      <div className="kpis">
        <Kpi
          label="Visible in answers"
          value={percent(nb.visible_share)}
          delta={`${seen.length} of ${asked.length} questions`}
        />
        <Kpi
          label="Linked to your site"
          value={percent(nb.cited_share)}
          delta={`${nb.cited} of ${nb.ok} answers`}
        />
        <Kpi
          label="Brand questions"
          value={percent(brand.mention_share)}
          delta="name you when asked by name"
        />
        <Kpi
          label="Visits from AI"
          value={data.ai_visits ? num(data.ai_visits.sessions) : '—'}
          delta={
            data.ai_visits
              ? data.ai_visits.sessions_delta == null
                ? 'last 28 days'
                : `${data.ai_visits.sessions_delta >= 0 ? '+' : ''}${percent(data.ai_visits.sessions_delta)} vs previous 28 days`
              : 'connect analytics to count'
          }
        />
      </div>
      {data.stale ? (
        <div className="callout warn">
          <Clock />
          <span>
            Last checked {day(data.checked_at ?? '')}, so this is how the answers looked then. Ask
            your agent to run <b className="mono">get_ai_prompts_due</b> to check again.
          </span>
        </div>
      ) : (
        <div className="muted small">
          Latest run per question and assistant, every pass counted, last checked{' '}
          {day(data.checked_at ?? '')}. Questions that don’t name your brand.
          {nb.coverage != null &&
            nb.coverage < 0.95 &&
            ` ${percent(1 - nb.coverage)} of runs failed.`}
        </div>
      )}

      <Trend data={data} />

      <div className="site-cols">
        <div className="stack">
          <Questions
            title="Not in the answer"
            rows={missing}
            engines={engines}
            onOpen={setOpen}
            more={unasked > 0 && <span>{unasked} not asked yet</span>}
            empty="Every question asked so far shows your site."
          />
          <Questions
            title="In the answer"
            rows={seen}
            engines={engines}
            onOpen={setOpen}
            more={unlinked > 0 && <span>{unlinked} named without a link</span>}
            empty="No assistant has shown your site yet."
          />
        </div>

        <div className="stack">
          <AiVisits data={data} />
          <SinceLastRun data={data} />
          <Brands data={data} />
          <GapSources data={data} />

          <Block title="Your pages they link to" count={data.cited_pages.length || undefined}>
            {data.cited_pages.length ? (
              data.cited_pages.slice(0, LIST_CAP).map((p) => (
                <Link
                  key={p.path}
                  to="/page"
                  search={{ site: data.site, path: p.path }}
                  className="mini link"
                >
                  <span className="mono grow ellipsis">{p.path}</span>
                  <span className="muted">{plural(p.cited_answers, 'answer')}</span>
                  <ArrowRight />
                </Link>
              ))
            ) : (
              <div className="muted">No answer has linked to your pages yet.</div>
            )}
          </Block>

          <Block title="Assistants" count={data.engines.length}>
            {data.engines.map((e) => (
              <div key={e.engine} className="mini">
                <b className="grow">{ENGINE_NAMES[e.engine] ?? e.engine}</b>
                <span className="muted">{day(e.latest.date)}</span>
                <span className="num" title="Questions where the site appears, last run">
                  {e.latest.hits}/{e.latest.prompts}
                </span>
                {e.previous && (
                  <span
                    className="muted"
                    title={`Previous run ${day(e.previous.date)}: ${e.previous.hits}/${e.previous.prompts}`}
                  >
                    {e.gained.length > 0 && `+${e.gained.length}`}
                    {e.gained.length > 0 && e.lost.length > 0 && ' '}
                    {e.lost.length > 0 && `−${e.lost.length}`}
                  </span>
                )}
              </div>
            ))}
          </Block>
        </div>
      </div>
    </>
  );
}

function Questions({
  title,
  rows,
  engines,
  more,
  empty,
  onOpen,
}: {
  title: string;
  rows: AiAnswers['prompts'];
  engines: string[];
  onOpen: (id: string) => void;
  more?: ReactNode;
  empty: string;
}) {
  const [all, setAll] = useState(false);
  const cols = { '--n': engines.length } as CSSProperties;
  return (
    <Block title={title} count={rows.length} more={more}>
      {rows.length ? (
        <>
          <div className="qrow head" style={cols}>
            <span>Question</span>
            <span className="d" title="Search impressions for the nearest query">
              Demand
            </span>
            {engines.map((e) => (
              <span key={e} className="c ellipsis">
                {ENGINE_NAMES[e] ?? e}
              </span>
            ))}
          </div>
          {(all ? rows : rows.slice(0, LIST_CAP)).map((p) => (
            <button
              key={p.id}
              type="button"
              className="qrow open"
              style={cols}
              onClick={() => onOpen(p.id)}
            >
              <span className="qtext" title={p.text}>
                {p.text}
              </span>
              <span className="d num muted">{p.demand == null ? '' : num(p.demand)}</span>
              {engines.map((e) => (
                <span key={e} className="c">
                  <Outcome value={p.result[e]} rate={p.rate[e]} />
                </span>
              ))}
            </button>
          ))}
          {rows.length > LIST_CAP && (
            <button type="button" className="link-btn" onClick={() => setAll(!all)}>
              {all ? 'Show less' : `Show all ${rows.length}`}
            </button>
          )}
        </>
      ) : (
        <div className="muted">{empty}</div>
      )}
    </Block>
  );
}

function Outcome({
  value,
  rate,
}: {
  value: string | undefined;
  rate?: { hits: number; passes: number } | undefined;
}) {
  if (!value) return <span className="muted">not asked</span>;
  const times =
    rate && rate.passes > 1 ? (
      <span className="muted small">
        {' '}
        {rate.hits}/{rate.passes}
      </span>
    ) : null;
  if (value === 'absent') return <span className="muted">—{times}</span>;
  return (
    <>
      <Badge tone={TONES[value]}>{OUTCOMES[value] ?? value}</Badge>
      {times}
    </>
  );
}

function AiVisits({ data }: { data: AiAnswers }) {
  const v = data.ai_visits;
  if (!v)
    return (
      <Block title="Visits from AI">
        <div className="muted">
          Answers only matter when people click through. Connect Umami or GA4 under{' '}
          <Link to="/settings/connections" className="underline">
            Settings → Connections
          </Link>{' '}
          to see which pages ChatGPT, Perplexity and Gemini send visitors to.
        </div>
      </Block>
    );
  const top = v.pages[0]?.sessions ?? 1;
  return (
    <Block title="Visits from AI" count={v.sessions}>
      {v.pages.length ? (
        v.pages.slice(0, LIST_CAP).map((p) => (
          <Link
            key={p.path}
            to="/page"
            search={{ site: data.site, path: p.path }}
            className="mini link"
          >
            <span className="mono grow ellipsis">{p.path}</span>
            <Bar value={p.sessions} max={top} />
            <span className="num">{num(p.sessions)}</span>
          </Link>
        ))
      ) : (
        <div className="muted">No visits from an AI assistant in the last 28 days.</div>
      )}
      {v.by_assistant.length > 0 && (
        <div className="muted small">
          {v.by_assistant
            .map((a) => `${ENGINE_NAMES[a.assistant] ?? a.assistant} ${num(a.sessions)}`)
            .join(' · ')}
        </div>
      )}
    </Block>
  );
}

function Brands({ data }: { data: AiAnswers }) {
  const fresh = new Set(data.new_competitors.map((c) => c.name.toLowerCase()));
  if (!data.share_of_voice.length) {
    const hosts = topCompetitors(data);
    return (
      <Block title="Linked instead of you">
        {hosts.length ? (
          hosts.map(([host, n]) => (
            <div key={host} className="mini">
              <span className="mono grow ellipsis">{host}</span>
              <Bar value={n} max={hosts[0]?.[1] ?? n} />
              <span className="num">{n}</span>
            </div>
          ))
        ) : (
          <div className="muted">No other site shows up in the answers.</div>
        )}
      </Block>
    );
  }
  return (
    <Block title="You vs rivals" more={<span>share of answers</span>}>
      {data.share_of_voice.map((b) => (
        <div key={b.name} className="mini" title={plural(b.answers, 'answer')}>
          <span className="grow ellipsis">
            {b.own ? <b>{b.name}</b> : b.name}
            {fresh.has(b.name.toLowerCase()) && (
              <>
                {' '}
                <Badge tone="warn">new</Badge>
              </>
            )}
          </span>
          <Bar value={b.share} max={1} />
          <span className="num">{percent(b.share)}</span>
        </div>
      ))}
    </Block>
  );
}

function GapSources({ data }: { data: AiAnswers }) {
  const gaps = data.sources.filter(
    (s) => s.competitors > 0 && s.site === 0 && s.type !== 'competitor',
  );
  if (!data.sources.length) return null;
  return (
    <Block title="Where rivals get named, not you" count={gaps.length || undefined}>
      {gaps.length ? (
        gaps.slice(0, LIST_CAP).map((s) => (
          <a
            key={s.domain}
            href={`https://${s.domain}`}
            target="_blank"
            rel="noreferrer"
            className="mini link"
          >
            <span className="mono grow ellipsis">{s.domain}</span>
            <span className="muted">{s.type === 'other' ? '' : s.type}</span>
            <span className="num" title="Questions where this source is cited next to rivals">
              {s.competitors}
            </span>
          </a>
        ))
      ) : (
        <div className="muted">Every source cited next to rivals also cites you.</div>
      )}
    </Block>
  );
}

function Bar({ value, max }: { value: number; max: number }) {
  return (
    <span className="share">
      <span style={{ width: `${max ? (value / max) * 100 : 0}%` }} />
    </span>
  );
}

function topCompetitors(data: AiAnswers) {
  const total = new Map<string, number>();
  for (const e of data.engines)
    for (const c of e.competitors) total.set(c.host, (total.get(c.host) ?? 0) + c.answers);
  return [...total].sort((a, b) => b[1] - a[1]).slice(0, LIST_CAP);
}

function Trend({ data }: { data: AiAnswers }) {
  const [range, setRange] = useState<RangeKey>('90');
  const last = data.trend.at(-1)?.date;
  if (!last) return null;
  const from = range === 'all' ? '' : shiftDays(last, -Number(range));
  const points = data.trend.filter((p) => p.date >= from);
  const dates = [...new Set(points.map((p) => p.date))];
  const at = (d: string) => points.filter((p) => p.date === d);
  const share = (d: string, k: 'visible' | 'cited') => {
    const run = at(d);
    const asked = run.reduce((n, p) => n + p.prompts, 0);
    return asked ? run.reduce((n, p) => n + p[k], 0) / asked : 0;
  };
  return (
    <Block
      title="Visibility by run"
      more={<Tabs value={range} items={RANGES} onChange={setRange} />}
    >
      {dates.length > 1 ? (
        <ShareTrend
          dates={dates}
          a={{ label: 'Visible', values: dates.map((d) => share(d, 'visible')) }}
          c={{ label: 'Linked', values: dates.map((d) => share(d, 'cited')) }}
          markers={data.changes}
          detail={(i) =>
            at(dates[i] ?? '').map((p) => (
              <div key={p.engine} className="r">
                <span>{ENGINE_NAMES[p.engine] ?? p.engine}</span>
                <b>
                  {p.visible}/{p.prompts}
                </b>
              </div>
            ))
          }
        />
      ) : (
        <div className="muted">One run so far; the trend starts with the next one.</div>
      )}
      <div className="muted small">
        Share of non-brand answers where the site appears, all assistants together. Dashed lines are
        changes you shipped.
      </div>
    </Block>
  );
}

function SinceLastRun({ data }: { data: AiAnswers }) {
  const rows = data.engines.filter((e) => e.previous);
  const moves = rows.flatMap((e) => [
    ...e.gained.map((text) => ({ e, text, tone: 'ok' as const, sign: '+' })),
    ...e.lost.map((text) => ({ e, text, tone: 'bad' as const, sign: '−' })),
  ]);
  const hosts = [...new Set(rows.flatMap((e) => e.new_hosts))];
  if (!rows.length) return null;
  return (
    <Block title="Since the last run">
      {moves.length ? (
        moves.slice(0, LIST_CAP).map((m) => (
          <div key={`${m.e.engine}${m.sign}${m.text}`} className="mini">
            <Badge tone={m.tone}>{m.sign}</Badge>
            <span className="grow ellipsis" title={m.text}>
              {m.text}
            </span>
            <span className="muted">{ENGINE_NAMES[m.e.engine] ?? m.e.engine}</span>
          </div>
        ))
      ) : (
        <div className="muted">Same questions show the site as in the run before.</div>
      )}
      {hosts.length > 0 && (
        <div className="muted small">
          Newly linked: <span className="mono">{hosts.slice(0, 6).join(', ')}</span>
        </div>
      )}
    </Block>
  );
}

function Runs({
  site,
  promptId,
  onClose,
}: {
  site: string;
  promptId: string | null;
  onClose: () => void;
}) {
  const search = Route.useSearch();
  const dialog = useRef<HTMLDialogElement>(null);
  const [runs, setRuns] = useState<AiPromptRuns | null | 'loading'>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: refetch only when the question changes
  useEffect(() => {
    if (!promptId) return;
    setRuns('loading');
    dialog.current?.showModal();
    let live = true;
    source(search)
      .getAiPromptRuns(site, promptId)
      .then(
        (r) => live && setRuns(r),
        () => live && setRuns(null),
      );
    return () => {
      live = false;
    };
  }, [site, promptId]);
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape closes the native dialog; the click is the backdrop
    <dialog
      ref={dialog}
      className="cmdk keydlg"
      aria-label="Answers to this question"
      onClose={onClose}
      onClick={(e) => e.target === dialog.current && dialog.current.close()}
    >
      <div className="keydlg-body">
        <div className="mini">
          <b className="grow">{runs && runs !== 'loading' ? runs.prompt.text : 'Answers'}</b>
          <Button size="sm" aria-label="Close" onClick={() => dialog.current?.close()}>
            <X />
          </Button>
        </div>
        {runs === 'loading' ? (
          <div className="muted">Loading…</div>
        ) : runs?.runs.length ? (
          <div className="runs">
            {runs.runs.map((r, i) => (
              <details key={`${r.engine}${r.at}`} className="run" open={i === 0}>
                <summary className="mini">
                  <span className="muted num">{day(r.at.slice(0, 10))}</span>
                  <b className="grow">{ENGINE_NAMES[r.engine] ?? r.engine}</b>
                  {r.outcome === 'absent' ? (
                    <span className="muted small">Site not named</span>
                  ) : (
                    <Outcome value={r.outcome} />
                  )}
                </summary>
                {r.competitors.length > 0 && (
                  <div className="muted small">Also named: {r.competitors.join(', ')}</div>
                )}
                {r.links.length > 0 && (
                  <div className="muted small mono">Links: {r.links.join(', ')}</div>
                )}
                <p className="run-text">{r.text || 'No answer text stored.'}</p>
              </details>
            ))}
          </div>
        ) : (
          <div className="muted">No answers stored for this question.</div>
        )}
      </div>
    </dialog>
  );
}
