import type { Tuning } from '@seoagentmcp/contracts';
import { Spark } from '@seoagentmcp/ui/charts';
import { day, sum, usd } from '@seoagentmcp/ui/format';
import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';
import { Empty } from '~/components/states';
import { Num, useSave } from '~/components/tuning-fields';
import { Badge, Button, Chip } from '~/components/ui/primitives';
import { listSearch, source } from '~/lib/data';
import { getTuning } from '~/lib/tuning';

export const Route = createFileRoute('/_app/settings/budget')({
  validateSearch: listSearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const [budget, tuning] = await Promise.all([source(deps).getBudget(), getTuning()]);
    return { budget, tuning: tuning?.tuning ?? null };
  },
  head: () => ({ meta: [{ title: 'Budget · Settings · seoagentmcp' }] }),
  component: BudgetPage,
});

function BudgetPage() {
  const { budget: b, tuning } = Route.useLoaderData();
  if (!b) return <Empty>No budget yet. It appears once an agent is connected.</Empty>;
  const spend = b.spend_30d.filter((d) => d.usd > 0);
  return (
    <>
      <div className="sblock">
        <h2>Limits</h2>
        <div className="muted">
          Anything above a limit becomes an <b>Approve</b> card on the board.
        </div>
        {tuning ? (
          <Limits tuning={tuning} spentToday={b.spent_today_usd} />
        ) : (
          <div className="card">
            <div className="row">
              <div className="grow">
                <b>Per call</b>
                <div className="sub">Rank checks, AI answer runs, backlinks</div>
              </div>
              <Chip>
                <b>{usd(b.per_call_limit_usd)}</b>
              </Chip>
            </div>
            <div className="row">
              <div className="grow">
                <b>Per day, all agents</b>
                <div className="sub">Spent today {usd(b.spent_today_usd)}</div>
              </div>
              <Chip>
                <b>{usd(b.per_day_limit_usd)}</b>
              </Chip>
            </div>
          </div>
        )}
      </div>
      <div className="sblock">
        <h2>Spend</h2>
        <div className="muted">Last 30 days</div>
        {spend.length ? (
          <div className="card">
            <div className="row">
              <div className="grow">
                <b>{usd(sum(spend.map((d) => d.usd)))}</b>
                <div className="sub">
                  {spend.length} days with spend · {usd(b.spent_today_usd)} today
                </div>
              </div>
              <div className="w-40">
                <Spark values={b.spend_30d.map((d) => d.usd)} />
              </div>
            </div>
            {[...spend].reverse().map((d) => (
              <div className="row" key={d.date}>
                <div className="grow muted">{day(d.date)}</div>
                <span className="mono">{usd(d.usd)}</span>
              </div>
            ))}
          </div>
        ) : (
          <Empty>No spend yet. Paid calls (rank checks, AI answer runs) will show here.</Empty>
        )}
      </div>
    </>
  );
}

function Limits({ tuning, spentToday }: { tuning: Tuning; spentToday: number }) {
  const [budget, setBudget] = useState(tuning.budget);
  const { busy, done, error, save } = useSave();
  const changed =
    budget.per_call_usd !== tuning.budget.per_call_usd ||
    budget.per_day_usd !== tuning.budget.per_day_usd;
  return (
    <div className="card">
      <div className="row">
        <div className="grow">
          <b>Per call, USD</b>
          <div className="sub">Rank checks, AI answer runs, backlinks</div>
        </div>
        <Num
          id="budget-call"
          value={budget.per_call_usd}
          fallback={tuning.budget.per_call_usd}
          onChange={(v) =>
            setBudget((b) => ({ ...b, per_call_usd: v ?? tuning.budget.per_call_usd }))
          }
        />
      </div>
      <div className="row">
        <div className="grow">
          <b>Per day, all agents, USD</b>
          <div className="sub">Spent today {usd(spentToday)}</div>
        </div>
        <Num
          id="budget-day"
          value={budget.per_day_usd}
          fallback={tuning.budget.per_day_usd}
          onChange={(v) =>
            setBudget((b) => ({ ...b, per_day_usd: v ?? tuning.budget.per_day_usd }))
          }
        />
      </div>
      {(changed || done || error) && (
        <div className="row">
          <div className="grow">
            {error && (
              <span role="alert" className="small text-[var(--danger)]">
                {error}
              </span>
            )}
            {done && !changed && <Badge tone="ok">Saved</Badge>}
          </div>
          {changed && (
            <Button size="sm" disabled={busy} onClick={() => void save({ ...tuning, budget })}>
              {busy ? 'Saving…' : 'Save limits'}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
