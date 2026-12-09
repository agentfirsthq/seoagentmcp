export const SKILLS_REPO = 'https://github.com/agentfirsthq/agentic-seo-skills'

export const INSTALL = [
  { label: 'Any agent', cmd: 'npx skills add agentfirsthq/agentic-seo-skills' },
  {
    label: 'Claude Code',
    cmd: '/plugin marketplace add agentfirsthq/agentic-seo-skills\n/plugin install agentic-seo@agentic-seo-skills',
  },
]

export const GROUPS = [
  {
    title: 'Foundation',
    lead: 'Run once, then every other skill knows the site.',
    skills: [
      ['site-context', 'Product, audience, competitors, money pages and languages, written once to .seo/context.md'],
      ['seo-audit', 'Runs the technical, on-page and AI-access checks and ranks the few changes most likely to grow traffic'],
      ['verify-findings', 'Re-fetches the evidence for each finding and drops what it cannot confirm'],
    ],
  },
  {
    title: 'Technical',
    lead: 'What crawlers and AI bots get when they request a page.',
    skills: [
      ['crawl-index', 'Status codes, redirect chains, canonicals, noindex, duplicates, orphan URLs'],
      ['rendering', 'Server- or client-rendered, measured from raw vs rendered text'],
      ['robots-sitemap', 'Validates and writes robots.txt and XML sitemaps'],
      ['page-speed', 'Core Web Vitals from CrUX and PageSpeed, with the cause per page type'],
      ['hreflang', 'Language and region tags, return links, x-default'],
      ['site-migration', 'Redirect map, launch checks, post-launch monitoring'],
      ['pre-launch', 'Checklist before a site or page goes live'],
    ],
  },
  {
    title: 'On-page',
    lead: 'One URL or a batch, each finding with the exact fix.',
    skills: [
      ['page-audit', 'Status, robots, canonical, title, headings, schema, links, images for one URL'],
      ['title-meta', 'Titles and meta descriptions for one page or a batch'],
      ['schema', 'JSON-LD by page type, generated from the page and validated'],
      ['images', 'Alt text, size, format, dimensions, lazy loading, image sitemap'],
      ['internal-links', 'Source sentence, anchor and target for each link; orphan pages'],
      ['site-architecture', 'URL structure, hubs, click depth, navigation, breadcrumbs'],
    ],
  },
  {
    title: 'Content',
    lead: 'From a keyword list to a page written answer first.',
    skills: [
      ['keyword-research', 'Seed topics to keywords with intent; volumes with a DataForSEO key'],
      ['keyword-map', 'Clusters keywords to pages; finds overlaps and pages to create'],
      ['content-brief', 'Intent, questions, sections and entities from the live results'],
      ['content-writer', 'Writes or rewrites a page from a brief, answer first'],
      ['content-refresh', 'Updates an old page against what ranks now'],
      ['competitor-gap', 'Topics competitors publish that the site lacks, ranked by coverage'],
      ['comparison-pages', 'Fair "X vs Y" and "alternatives to X" pages'],
      ['programmatic-pages', 'Template, data source and quality bar for pages at scale'],
      ['trust-signals', 'Authors, about page, sources, dates, contact details'],
    ],
  },
  {
    title: 'AI search',
    lead: 'Get read, quoted and recommended by ChatGPT, Claude, Perplexity and Gemini.',
    skills: [
      ['ai-crawler-access', 'robots.txt, headers and meta per AI bot; llms.txt; markdown alternates'],
      ['citability', 'Passages a model can quote: answer-first blocks, facts, entities'],
      ['ai-visibility', 'Asks AI engines your buyers’ questions; mention, citation and recommendation share'],
      ['brand-entity', 'One consistent entity across the site, sameAs, Wikidata, profiles'],
    ],
  },
  {
    title: 'Off-page',
    lead: 'Links you earn, never buy.',
    skills: [['link-earning', 'Unlinked mentions, resource pages, linkable assets, outreach drafts']],
  },
] as const

export const SKILL_COUNT = GROUPS.reduce((n, g) => n + g.skills.length, 0)

export const SKILLS_FAQ = [
  {
    q: 'Which agents can run these skills?',
    a: 'Claude Code, Codex, Cursor, Gemini CLI and any agent that reads SKILL.md files in the open Agent Skills format. Install them with npx skills add, as a Claude Code plugin, or by copying a folder.',
  },
  {
    q: 'Do the skills need an API key or a paid SEO tool?',
    a: 'No. They read the site’s own HTML, robots.txt, sitemaps, PageSpeed and CrUX, and the agent’s web search. DataForSEO and AI engine API keys are optional; a paid call states its cost first and stays inside the budget you set.',
  },
  {
    q: 'How are they different from asking an agent to “do SEO”?',
    a: 'Every finding comes from a fetched source and ends in a fix you can apply: the exact title, the redirect rule, the JSON-LD block. What was not checked is listed, and a reviewer pass drops findings it cannot confirm.',
  },
  {
    q: 'Do I need seoagentmcp to use them?',
    a: 'No. The skills work on any site from the outside. seoagentmcp adds what only the owner has: 16 months of Search Console history, hourly sync, alerts and a verdict on every change.',
  },
]
