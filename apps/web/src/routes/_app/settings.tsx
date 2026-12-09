import { createFileRoute, Link, Outlet } from '@tanstack/react-router';
import {
  Bell,
  Bot,
  KeyRound,
  LogOut,
  Palette,
  Plug,
  Repeat,
  SlidersHorizontal,
  UserRound,
  Wallet,
} from 'lucide-react';
import { Head } from '~/components/page';
import { signOut } from '~/lib/auth-client';
import { listSearch } from '~/lib/data';

export const Route = createFileRoute('/_app/settings')({
  validateSearch: listSearch,
  head: () => ({ meta: [{ title: 'Settings · seoagentmcp' }] }),
  component: Settings,
});

function Settings() {
  const { db } = Route.useRouteContext();
  const link = { search: (s: object) => s, activeProps: { className: 'on' } } as const;
  return (
    <>
      <Head title="Settings" />
      <div className="set">
        <nav aria-label="Settings">
          <Link to="/settings/agents" className="nav" {...link}>
            <Bot />
            Agents & access
          </Link>
          <Link to="/settings/keys" className="nav" {...link}>
            <KeyRound />
            API keys
          </Link>
          <Link to="/settings/connections" className="nav" {...link}>
            <Plug />
            Connections
          </Link>
          <Link to="/settings/loop" className="nav" {...link}>
            <Repeat />
            Agent loop
          </Link>
          <Link to="/settings/notifications" className="nav" {...link}>
            <Bell />
            Notifications
          </Link>
          <Link to="/settings/tuning" className="nav" {...link}>
            <SlidersHorizontal />
            Tuning
          </Link>
          <Link to="/settings/budget" className="nav" {...link}>
            <Wallet />
            Budget
          </Link>
          <Link to="/settings/appearance" className="nav" {...link}>
            <Palette />
            Appearance
          </Link>
          <Link to="/settings/account" className="nav" {...link}>
            <UserRound />
            Account
          </Link>
          {db && (
            <button type="button" className="nav" onClick={() => void signOut()}>
              <LogOut />
              Sign out
            </button>
          )}
        </nav>
        <div className="min-w-0">
          <Outlet />
        </div>
      </div>
    </>
  );
}
