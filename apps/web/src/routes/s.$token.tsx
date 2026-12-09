import { day } from '@seoagentmcp/ui/format';
import { createFileRoute, notFound } from '@tanstack/react-router';
import { Wordmark } from '~/components/brand';
import { Fav } from '~/components/ui/primitives';
import { WidgetView } from '~/components/widgets';
import { loadShared } from '~/lib/share';

const ROBOTS = { name: 'robots', content: 'noindex, nofollow' };

export const Route = createFileRoute('/s/$token')({
  loader: async ({ params }) => {
    const data = await loadShared({ data: params.token });
    if (!data) throw notFound();
    return data;
  },
  head: ({ loaderData }) => ({
    meta: [
      { title: loaderData ? `${loaderData.dash.title} · seoagentmcp` : 'seoagentmcp' },
      ROBOTS,
    ],
  }),
  notFoundComponent: Unavailable,
  component: Shared,
});

function Unavailable() {
  return (
    <div className="shared">
      <div className="head">
        <h1>This link is not available</h1>
      </div>
      <div className="page muted">It may have expired or been withdrawn by its owner.</div>
    </div>
  );
}

function Shared() {
  const data = Route.useLoaderData();
  const { dash } = data;
  return (
    <div className="shared">
      <div className="head">
        <h1>{dash.title}</h1>
      </div>
      <div className="dmeta">
        <span className="made">
          {dash.site && (
            <>
              <Fav domain={dash.site} size={16} />
              {dash.site}
            </>
          )}{' '}
          · last 28 days vs prior 28
        </span>
        <span className="made">Updated {day(dash.updated_at)}</span>
      </div>
      <div className="dash">
        {dash.widgets.map((w) => (
          <WidgetView key={w.title} w={w} data={data} />
        ))}
      </div>
      <footer className="shared-foot">
        <Wordmark />
        <span className="muted">Read-only report</span>
      </footer>
    </div>
  );
}
