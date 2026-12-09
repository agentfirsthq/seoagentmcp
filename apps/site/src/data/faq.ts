export const faq: { q: string; a: string }[] = [
  {
    q: 'How do I get more traffic from Google with ChatGPT or Claude?',
    a: 'Connect seoagentmcp and ask your agent where you can get more clicks. It reads your Search Console data, finds titles that do not earn the click, pages stuck on page 2 or 3, fading content, queries with no page and pages competing for one query, and ranks the fixes by the clicks a week each should add. After you ship one, it checks on day 14 whether clicks really grew.',
  },
  {
    q: 'Why did my organic traffic drop suddenly?',
    a: 'The usual causes are a Google update, lost rankings, a lower click rate at the same position, AI answers taking the click, your own site change, pages falling out of the index, technical errors, a sitewide drop, falling demand, seasonality, a shift in which queries you rank for, or AI crawlers being blocked. seoagentmcp checks all 12 against your Search Console, analytics, index data and Google’s own status page and names the most likely one with evidence.',
  },
  {
    q: 'How do I know if my SEO change actually worked?',
    a: 'Compare the page after the change with what the rest of your site predicted for it, so updates and seasons cancel out. Your agent logs each change when it ships, and seoagentmcp gives a verdict on day 14 and day 28: helped, hurt, no effect or inconclusive. Title and description edits are judged by click rate.',
  },
  {
    q: 'Can I see if ChatGPT, Perplexity or Copilot mention my site?',
    a: 'Yes. AI visibility shows, page by page, how many visitors ChatGPT and Perplexity send you (from GA4 or Umami), which pages Bing Copilot cites (from Bing Webmaster Tools) and which AI crawlers read your site (from Cloudflare). Your agent can also ask ChatGPT, Perplexity and Gemini your prompts and record whether they cite you.',
  },
  {
    q: 'Was the drop caused by a Google update or by AI Overviews?',
    a: 'If positions fell on a confirmed update date, it was the update. If positions held but clicks fell, an AI Overview or a new snippet usually took the clicks. seoagentmcp checks both and shows which one the data supports.',
  },
  {
    q: 'How is seoagentmcp different from Ahrefs, Semrush or Search Console?',
    a: 'Ahrefs and Semrush estimate traffic from their own crawl and sell keyword research. Search Console shows your real Google data but leaves the analysis to you. seoagentmcp reads your real data from Search Console, GA4, Bing and Cloudflare, ranks the fixes by clicks, checks each fix on day 14 and explains drops, inside ChatGPT, Claude or Cursor. It is free and open source and runs on your own Cloudflare account, with unlimited sites. Side-by-side tables are on seoagentmcp.com/vs/.',
  },
  {
    q: 'Is there a Google Search Console MCP server for Claude or ChatGPT?',
    a: 'Yes. seoagentmcp is an open source MCP server for ChatGPT, Claude, Cursor, Codex and any MCP app. You deploy it to your own Cloudflare account in one click and connect your agent with one command. The agent signs you in with Google and adds your Search Console sites itself. It also reads GA4, Bing Webmaster Tools, Umami and Cloudflare.',
  },
  {
    q: 'Does it work with Bing and privacy-friendly analytics like Umami?',
    a: 'Bing matters because ChatGPT search runs on the Bing index. seoagentmcp reads Bing Webmaster Tools, Umami and Cloudflare next to Search Console and GA4, and keeps several counters on one site side by side.',
  },
  {
    q: 'Is there a cheap SEO monitoring tool for several sites?',
    a: 'seoagentmcp is free and open source with unlimited sites. It runs on your own Cloudflare account, and we never bill you. Market data is optional, on your own DataForSEO or treg.to key at provider prices.',
  },
  {
    q: 'Can I keep more than 16 months of Search Console history?',
    a: 'Google keeps 16 months. seoagentmcp imports those 16 months on day one and then saves new data every day, so your history keeps growing past the limit.',
  },
  {
    q: 'Do I need to know SEO?',
    a: 'No. Ask in plain words, the way you would ask a colleague. Your agent gets the cause and the fix, not a pile of numbers.',
  },
  {
    q: 'Is my data safe?',
    a: 'Your data stays in a D1 database on your own Cloudflare account; we never receive it. Access to Search Console is read-only, through your own Google sign-in, and you can revoke it in your Google account at any time. Keys for other sources are typed into your install, never into the chat.',
  },
]
