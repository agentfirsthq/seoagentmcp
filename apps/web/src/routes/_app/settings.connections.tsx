import { createFileRoute, useRouter } from '@tanstack/react-router';
import { GROUPS, SettingsGroup } from '~/components/connections';
import { getConnections } from '~/lib/connections';

export const Route = createFileRoute('/_app/settings/connections')({
  loader: () => getConnections(),
  head: () => ({ meta: [{ title: 'Connections · Settings · seoagentmcp' }] }),
  component: ConnectionsPage,
});

function ConnectionsPage() {
  const c = Route.useLoaderData();
  const router = useRouter();
  return (
    <div className="sblock">
      <h2>Connections</h2>
      <div className="muted">
        {c
          ? 'Keys for your data sources, kept in your own D1. A Worker variable with the same name wins over what you save here.'
          : 'Needs DATA_SOURCE=db: the fixtures have nowhere to keep keys.'}
      </div>
      {c && (
        <>
          <div className="muted small">
            Google redirect URI: <code>{c.redirect_uri}</code>
          </div>
          {GROUPS.map((g) => (
            <SettingsGroup
              key={g.id}
              group={g}
              connections={c}
              onSaved={() => router.invalidate()}
            />
          ))}
        </>
      )}
    </div>
  );
}
