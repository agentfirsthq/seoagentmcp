import { CircleHelp, X } from 'lucide-react';
import { type ReactNode, useRef } from 'react';
import { Button } from '~/components/ui/primitives';

const Ext = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer">
    {children}
  </a>
);

const SERVICE_ACCOUNT = [
  <>
    Open <Ext href="https://console.cloud.google.com/projectcreate">Google Cloud</Ext> and create a
    project, or pick an existing one.
  </>,
  <>
    Enable the{' '}
    <Ext href="https://console.cloud.google.com/apis/library/searchconsole.googleapis.com">
      Search Console API
    </Ext>{' '}
    for it.
  </>,
  <>
    Go to{' '}
    <Ext href="https://console.cloud.google.com/iam-admin/serviceaccounts">Service accounts</Ext> →
    Create service account. Any name; skip the roles.
  </>,
  <>
    Open the account → <b>Keys</b> → Add key → Create new key → <b>JSON</b>. A .json file downloads.
  </>,
  <>
    Copy the account’s email (ends in <code>iam.gserviceaccount.com</code>). In{' '}
    <Ext href="https://search.google.com/search-console">Search Console</Ext>, for each site:
    Settings → Users and permissions → Add user → paste the email, permission <b>Restricted</b>.
  </>,
  <>
    Come back here, press <b>Choose file</b>, pick the .json and Save.
  </>,
];

const googleSteps = (redirect: string) => [
  <>
    Open <Ext href="https://console.cloud.google.com/projectcreate">Google Cloud</Ext> and create a
    project, then enable the{' '}
    <Ext href="https://console.cloud.google.com/apis/library/searchconsole.googleapis.com">
      Search Console API
    </Ext>
    .
  </>,
  <>
    In <Ext href="https://console.cloud.google.com/auth/overview">Google Auth Platform</Ext> fill in
    an app name, then under <b>Audience</b> add your Google email as a test user.
  </>,
  <>
    Under <b>Data access</b> add the scope <code>webmasters.readonly</code>.
  </>,
  <>
    Under <b>Clients</b> → Create client → Web application. Authorized redirect URI:{' '}
    <code className="break-all">{redirect}</code>
  </>,
  <>Copy the client ID and secret into the fields here and Save.</>,
  <>
    Press <b>Connect Google</b> and sign in with the account that owns your sites.
  </>,
];

const HELP: Record<string, { title: string; steps: (redirect: string) => ReactNode[] }> = {
  'service-account': { title: 'Get a service-account key', steps: () => SERVICE_ACCOUNT },
  google: { title: 'Set up Google sign-in', steps: googleSteps },
};

export function ConnectHelp({ group, redirect }: { group: string; redirect: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const help = HELP[group];
  if (!help) return null;
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => dialog.current?.showModal()}>
        <CircleHelp />
        How to
      </Button>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: Escape closes the native dialog; the click is the backdrop */}
      <dialog
        ref={dialog}
        className="cmdk help"
        aria-label={help.title}
        onClick={(e) => e.target === dialog.current && dialog.current.close()}
      >
        <div className="hstack">
          <b className="grow">{help.title}</b>
          <Button
            size="sm"
            variant="ghost"
            aria-label="Close"
            onClick={() => dialog.current?.close()}
          >
            <X />
          </Button>
        </div>
        <ol className="grid list-decimal gap-2 pl-5">
          {help.steps(redirect).map((s, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list
            <li key={i}>{s}</li>
          ))}
        </ol>
      </dialog>
    </>
  );
}
