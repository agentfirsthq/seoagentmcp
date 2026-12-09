/**
 * Read-only data API for run_query. The code is the body of an async function: use `seo`, `await`
 * and `return` a JSON value. Nothing else exists: no fetch, no network, no storage.
 * Dates are YYYY-MM-DD, ctr is a fraction (0.034 = 3.4%), position is the impression-weighted average.
 * Without `site` a call uses the tool's `site`, or the only site the key reads.
 * Limits per run: 5 s, 200 seo calls, result of 4000 tokens or less. Over a limit the run fails.
 */
declare const seo: Seo;

interface SeoRange {
  site?: string;
  from: string;
  to: string;
}

interface SeoCut extends SeoRange {
  /** Case-insensitive substring of the path or query. */
  contains?: string;
  /** Best rows by clicks, default 1000, at most 5000. */
  limit?: number;
}

interface SeoMetrics {
  clicks: number;
  impressions: number;
  ctr: number;
  position: number | null;
}

interface Seo {
  /** Sites this key reads, with the span of Search Console data and its freshness. */
  sites(): Promise<
    {
      site: string;
      data_from: string | null;
      data_to: string | null;
      data_status: 'ok' | 'partial' | 'stale' | 'backfilling' | 'no_data';
    }[]
  >;

  /** Site totals per day, as Search Console shows them. Days without data are absent. */
  siteDaily(a: SeoRange): Promise<({ date: string } & SeoMetrics)[]>;

  /** Pages over the period, summed, best by clicks first. */
  pages(a: SeoCut): Promise<({ path: string } & SeoMetrics)[]>;

  /** One row per page and day; the way to group pages by month or by a path pattern. At most 20000 rows. */
  pageDaily(a: Omit<SeoCut, 'limit'>): Promise<({ date: string; path: string } & SeoMetrics)[]>;

  /** Queries over the period, summed, best by clicks first. */
  queries(a: SeoCut): Promise<({ query: string } & SeoMetrics)[]>;

  /** Logged changes (title, content, redirect and so on) with the verdict of the latest check. */
  changes(a?: { site?: string }): Promise<
    {
      id: string;
      date: string;
      title: string;
      note: string | null;
      paths: string[];
      source: 'manual' | 'agent' | 'page_watch' | 'import' | 'deploy';
      verdict: 'helped' | 'hurt' | 'no_effect' | 'inconclusive' | 'measuring' | null;
    }[]
  >;

  /** Measured outcomes of changes: before, after and expected series, percent and z-score. */
  verdicts(a?: { site?: string }): Promise<
    {
      change_id: string;
      metric: 'clicks' | 'impressions' | 'ctr' | 'position' | 'ai_share';
      window_days: number;
      day: number;
      before: number[];
      after: number[];
      expected: number[];
      pct: number;
      z: number;
      outcome: 'helped' | 'hurt' | 'no_effect' | 'inconclusive' | 'measuring';
    }[]
  >;

  /** Drops, spikes and broken sources the owner was notified about. */
  alerts(a?: { site?: string }): Promise<
    {
      kind: 'drop' | 'spike' | 'source_broken' | 'index' | 'other';
      metric: 'clicks' | 'impressions' | 'ctr' | 'position' | null;
      detail: string;
      cause: string | null;
      sent_at: string;
    }[]
  >;

  /** Index coverage of inspected pages by state; null when nothing was inspected. */
  indexCoverage(a?: { site?: string }): Promise<{
    date: string;
    states: { verdict: string | null; coverage_state: string | null; pages: number }[];
  } | null>;

  /**
   * Clicks, impressions and striking-distance queries (positions 4–15) per page group, last 7 days
   * against the 7 before. Groups come from the page_groups context key.
   */
  scoreboard(a?: { site?: string }): Promise<{
    period: { from: string; to: string };
    compare: { from: string; to: string };
    groups: {
      group: string;
      pages: number;
      clicks: number;
      previous_clicks: number;
      impressions: number;
      position: number | null;
      striking_queries: number;
      striking_impressions: number;
    }[];
  } | null>;

  /** IndexNow submissions after sitemap changes; urls and held are JSON arrays as text. */
  indexNowPushes(a?: {
    site?: string;
  }): Promise<
    {
      date: string;
      urls: string;
      held: string | null;
      status: number | null;
      error: string | null;
    }[]
  >;

  /** Competitor launches and press (last 30 days) for the domains in the competitors context key. */
  launchSignals(a?: { site?: string }): Promise<
    {
      rival: string;
      source: 'product_hunt' | 'hacker_news' | 'news';
      title: string;
      url: string;
      date: string;
      score: number | null;
    }[]
  >;

  /** The backlink ledger; live is false when a re-check no longer found the link on linkUrl. */
  backlinks(a?: { site?: string }): Promise<
    | {
        host: string;
        url: string | null;
        rivals: string[];
        status: 'proposed' | 'submitted' | 'live' | 'skipped' | 'rejected';
        note: string | null;
        linkUrl: string | null;
        live: boolean | null;
        checkedAt: string | null;
      }[]
    | null
  >;
}
