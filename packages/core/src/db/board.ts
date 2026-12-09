import { sql } from 'drizzle-orm';
import { toIsoDate } from '../dates.ts';
import { gainWeek } from '../tasks.ts';
import { VERDICT_WINDOWS, verdictDue } from './changes.ts';
import { rows } from './report.ts';
import { owned, type Tenant } from './tenant.ts';

type Row = {
  id: number;
  domain: string;
  title: string;
  status: string;
  lever: string | null;
  hypothesis: string | null;
  reason: string | null;
  outcome: string | null;
  gain: number | null;
  assignee: string | null;
  claimed_until: string | null;
  change_id: string | null;
  change_date: string | null;
  created_at: string;
  updated_at: string;
};

const NEXT = 3;

/** What the daily agent run starts from: verdicts due, closed measurements, owner blockers, stale claims, new finds and the best next tasks. */
export async function boardDue(
  t: Tenant,
  domain: string | undefined,
  since: string,
  now = new Date(),
) {
  const today = toIsoDate(now);
  const list = await rows<Row>(
    t,
    sql`select t.id, sites.domain, t.title, t.status, t.lever, t.hypothesis, t.reason, t.outcome,
        t.gain, t.assignee, t.claimed_until, t.change_id, c.date change_date, t.created_at, t.updated_at
      from tasks t join sites on sites.id = t.site_id left join changes c on c.id = t.change_id
      where ${owned(t, domain)} and t.status not in ('dismissed', 'snoozed')
      order by t.gain desc, t.id`,
  );
  const card = (r: Row) => ({
    task_id: `T-${r.id}`,
    site: r.domain,
    title: r.title,
    status: r.status,
    lever: r.lever,
  });
  const nowIso = now.toISOString();
  return {
    verdicts_due: list
      .filter(
        (r) =>
          r.status === 'measuring' &&
          r.change_date &&
          verdictDue(r.change_date, VERDICT_WINDOWS[0]) <= today,
      )
      .map((r) => ({ ...card(r), change_id: r.change_id })),
    closed: list
      .filter((r) => r.status === 'done' && r.updated_at >= since)
      .map((r) => ({ ...card(r), outcome: r.outcome })),
    blocked: list
      .filter((r) => r.status === 'blocked')
      .map((r) => ({ ...card(r), reason: r.reason })),
    stale_claims: list
      .filter((r) => r.status === 'agent' && (!r.claimed_until || r.claimed_until < nowIso))
      .map(card),
    found: list.filter((r) => r.status === 'new' && r.created_at >= since).map(card),
    next: list
      .filter((r) => r.status === 'new' && r.assignee !== 'human')
      .slice(0, NEXT)
      .map((r) => ({
        ...card(r),
        hypothesis: r.hypothesis,
        gain_week: gainWeek(r.gain),
      })),
  };
}
