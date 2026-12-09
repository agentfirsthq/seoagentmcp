import type * as Preset from '@docusaurus/preset-classic';
import type { Config } from '@docusaurus/types';
import { themes } from 'prism-react-renderer';

const repo = 'https://github.com/agentfirsthq/seoagentmcp';

const config: Config = {
  title: 'seoagentmcp docs',
  tagline:
    'Docs for seoagentmcp, the open-source agentic SEO platform and MCP server: install on Cloudflare, connect your agent, MCP tools reference',
  favicon: 'img/favicon.svg',
  url: 'https://docs.seoagentmcp.com',
  baseUrl: '/',
  trailingSlash: false,
  onBrokenLinks: 'throw',
  onBrokenAnchors: 'throw',
  markdown: { hooks: { onBrokenMarkdownLinks: 'throw' } },
  i18n: { defaultLocale: 'en', locales: ['en'] },
  future: { v4: true, faster: true },

  presets: [
    [
      'classic',
      {
        docs: {
          routeBasePath: '/',
          sidebarPath: './sidebars.ts',
          editUrl: `${repo}/edit/main/apps/docs/`,
          showLastUpdateTime: true,
        },
        blog: false,
        theme: { customCss: './src/css/custom.css' },
        sitemap: { lastmod: 'date', changefreq: null, priority: null },
      } satisfies Preset.Options,
    ],
  ],

  themes: [
    [
      '@easyops-cn/docusaurus-search-local',
      {
        hashed: true,
        indexBlog: false,
        docsRouteBasePath: '/',
        highlightSearchTermsOnTargetPage: true,
      },
    ],
  ],

  themeConfig: {
    image: 'img/og.png',
    colorMode: { respectPrefersColorScheme: true },
    docs: { sidebar: { hideable: true, autoCollapseCategories: true } },
    navbar: {
      logo: {
        alt: 'seoagentmcp',
        src: 'img/logo.svg',
        srcDark: 'img/logo-dark.svg',
        width: 134,
        height: 32,
      },
      items: [
        { type: 'docSidebar', sidebarId: 'docs', position: 'left', label: 'Docs' },
        { to: '/reference/tools', position: 'left', label: 'MCP tools' },
        { href: 'https://seoagentmcp.com', position: 'right', label: 'seoagentmcp.com' },
        { href: repo, position: 'right', label: 'GitHub' },
      ],
    },
    footer: {
      links: [
        {
          title: 'Start',
          items: [
            { label: 'Install', to: '/install' },
            { label: 'Connect your agent', to: '/connect-agent' },
            { label: 'Add sites and sources', to: '/sources' },
          ],
        },
        {
          title: 'Reference',
          items: [
            { label: 'MCP tools', to: '/reference/tools' },
            { label: 'Responses and errors', to: '/reference/responses' },
            { label: 'Agent guide (SKILL.md)', href: 'https://seoagentmcp.com/SKILL.md' },
          ],
        },
        {
          title: 'Project',
          items: [
            { label: 'Website', href: 'https://seoagentmcp.com' },
            { label: 'GitHub', href: repo },
            { label: 'Issues', href: `${repo}/issues` },
          ],
        },
        {
          title: 'More from agentfirsthq',
          items: [
            {
              label: 'agentic-seo-skills',
              href: 'https://github.com/agentfirsthq/agentic-seo-skills',
            },
            { label: 'statsmcp', href: 'https://github.com/agentfirsthq/statsmcp' },
            { label: 'sendmcp', href: 'https://github.com/agentfirsthq/sendmcp' },
            { label: 'All projects', href: 'https://github.com/agentfirsthq' },
          ],
        },
      ],
      copyright: `seoagentmcp · open source, runs in your own Cloudflare account`,
    },
    prism: {
      theme: themes.github,
      darkTheme: themes.oneDark,
      additionalLanguages: ['bash', 'json'],
    },
  } satisfies Preset.ThemeConfig,
};

export default config;
