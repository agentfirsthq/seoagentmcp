import { createFileRoute, useRouter } from '@tanstack/react-router';
import { ConnectionList } from '~/components/connections';
import { Empty } from '~/components/states';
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
        Where seoagentmcp reads your data from. Keys stay in your own D1; a Worker variable with the
        same name wins.
      </div>
      {c ? (
        <ConnectionList connections={c} onSaved={() => router.invalidate()} />
      ) : (
        <Empty>Needs DATA_SOURCE=db: the fixtures have nowhere to keep keys.</Empty>
      )}
    </div>
  );
}
