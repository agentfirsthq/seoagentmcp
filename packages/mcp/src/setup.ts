import type { GscProperty } from '@seoagentmcp/contracts';

export const SOURCE_IDS = [
  'search_console',
  'ga4',
  'umami_cloud',
  'umami',
  'cloudflare',
  'bing',
  'crux',
  'market',
  'telegram',
] as const;
export type SourceId = (typeof SOURCE_IDS)[number];

export type LinkSource = 'ga4' | 'umami' | 'cloudflare' | 'bing' | 'crux';
type Linked = { sources: { domain: string }[]; unmatched: string[] };

/** What the setup tools need from the Worker; absent where there is no Worker, as in scripts. */
export type SetupCtx = {
  origin: string;
  connected: (id: SourceId) => Promise<boolean>;
  properties: () => Promise<GscProperty[]>;
  addSites: (properties: string[]) => Promise<{ domain: string }[] | null>;
  link: (id: LinkSource) => Promise<Linked>;
  keyUpload: () => Promise<{ token: string; expiresAt: Date }>;
};

const ACCOUNT = 'seoagentmcp';

/** The agent runs this on the owner's machine; the key goes from disk to the install, not into the chat. */
export const searchConsoleSteps = (origin: string, token: string) => ({
  run: [
    'gcloud services enable searchconsole.googleapis.com',
    `gcloud iam service-accounts create ${ACCOUNT}`,
    `SA="${ACCOUNT}@$(gcloud config get-value project).iam.gserviceaccount.com"`,
    'KEY="$(mktemp -d)/key.json"',
    'gcloud iam service-accounts keys create "$KEY" --iam-account "$SA"',
    `curl -fsS -X POST ${origin}/api/auth/owner/google-key -H 'authorization: Bearer ${token}' -H 'content-type: application/json' --data-binary @"$KEY"`,
    'rm "$KEY"',
    'echo "$SA"',
  ],
  ask_owner:
    'In Search Console, for each property: Settings → Users and permissions → Add user → the printed email, permission Full.',
  after: 'Call list_properties, show the list, and add the sites the owner picks with add_site.',
  without_gcloud: `${origin}/connect/search_console`,
});
