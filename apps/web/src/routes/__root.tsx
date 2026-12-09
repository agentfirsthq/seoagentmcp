/// <reference types="vite/client" />
import { createRootRoute, HeadContent, Outlet, Scripts } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { themeBootScript } from '~/components/shell/theme';
import css from '~/styles/app.css?url';

const DESCRIPTION =
  'seoagentmcp connects ChatGPT, Claude and Cursor to Google Search Console, GA4, Bing, Umami and Cloudflare. Your agent finds the pages one fix away from more clicks, checks whether each fix worked and explains traffic drops.';

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'seoagentmcp' },
      { name: 'description', content: DESCRIPTION },
      { name: 'theme-color', content: '#111111' },
      { property: 'og:type', content: 'website' },
      { property: 'og:site_name', content: 'seoagentmcp' },
      { property: 'og:title', content: 'seoagentmcp' },
      { property: 'og:description', content: DESCRIPTION },
    ],
    links: [
      { rel: 'stylesheet', href: css },
      { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
    ],
  }),
  shellComponent: Shell,
  component: Outlet,
});

function Shell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-theme="light" suppressHydrationWarning>
      <head>
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: static inline theme script */}
        <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}
