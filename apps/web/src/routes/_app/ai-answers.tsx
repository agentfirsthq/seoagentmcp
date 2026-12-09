import type { AiAnswers } from '@seoagentmcp/contracts';
import { day, num, plural } from '@seoagentmcp/ui/format';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { ArrowRight } from 'lucide-react';
import { Block, Kpi } from '~/components/blocks';
import { Head, SitePicker } from '~/components/page';
import { listSearch, source } from '~/lib/data';

const LIST_CAP = 8;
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
  mentioned: 'Mentioned',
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

const percent = (v: number | null) => (v == null ? '—' : `${Math.round(v * 100)}%`);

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
  const unanswered = data.prompts.filter((p) => !Object.keys(p.result).length).length;
  return (
    <>
      <div className="kpis">
        <Kpi label="Mentioned" value={percent(nb.mention_share)} />
        <Kpi label="Cited" value={percent(nb.cited_share)} />
        <Kpi label="Recommended" value={percent(nb.recommended_share)} />
        <Kpi label="Answered" value={percent(nb.coverage)} />
      </div>
      <div className="muted small">
        Questions that don’t name your brand, last {data.window_days} days. Brand questions:{' '}
        {percent(brand.mention_share)} mentioned, {percent(brand.cited_share)} cited.
      </div>

      <div className="site-cols">
        <div className="stack">
          <Block title="Assistants" count={data.engines.length}>
            {data.engines.map((e) => (
              <div key={e.engine} className="mini">
                <b className="grow">{ENGINE_NAMES[e.engine] ?? e.engine}</b>
                <span className="muted hide-sm">{e.collectors.join(' + ')}</span>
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

          <Block title="Pages assistants link to" count={data.cited_pages.length || undefined}>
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
        </div>

        <div className="stack">
          <Block
            title="Questions"
            count={data.prompts.length}
            more={unanswered > 0 && <span>{unanswered} not asked yet</span>}
          >
            {data.prompts.slice(0, LIST_CAP).map((p) => (
              <div key={p.id} className="mini">
                <span className="grow ellipsis" title={p.text}>
                  {p.text}
                </span>
                {p.demand != null && (
                  <span className="num muted" title="Search impressions for the nearest query">
                    {num(p.demand)}
                  </span>
                )}
                <span className="muted hide-sm">
                  {Object.entries(p.result)
                    .map(([e, r]) => `${ENGINE_NAMES[e] ?? e}: ${OUTCOMES[r] ?? r}`)
                    .join(' · ')}
                </span>
              </div>
            ))}
          </Block>

          <Block title="Who assistants link to instead">
            {topCompetitors(data).length ? (
              topCompetitors(data).map(([host, n]) => (
                <div key={host} className="mini">
                  <span className="mono grow ellipsis">{host}</span>
                  <span className="num">{n}</span>
                </div>
              ))
            ) : (
              <div className="muted">No other site shows up in the answers.</div>
            )}
          </Block>
        </div>
      </div>
    </>
  );
}

function topCompetitors(data: AiAnswers) {
  const total = new Map<string, number>();
  for (const e of data.engines)
    for (const c of e.competitors) total.set(c.host, (total.get(c.host) ?? 0) + c.answers);
  return [...total].sort((a, b) => b[1] - a[1]).slice(0, LIST_CAP);
}
