---
order: 10
title: 'How do agencies track SEO across many client sites?'
h1: How do agencies track SEO across many client sites with AI?
description: 'One install holds every client site with no site limit. Your agent queries them all at once, and clients get read-only dashboard links. Free, open source.'
eyebrow: Agencies
answer: 'Ask one question across every client site instead of opening each property. One seoagentmcp install on your Cloudflare account holds <strong>every client site, with no limit</strong>, and you share a read-only dashboard link with each client. Your agent can ask "which sites dropped this week?" and get every client in one answer. The code is free and open source.'
card: One install for every client, read-only dashboard links, one question across every site.
demo:
  q: Which client sites need attention this week?
  a: '3 of 24. Northwind lost <strong>18%</strong> after a core update, Acme has 2 money pages out of the index, and the new Globex titles got a hurt verdict.'
  next: Open the Northwind drop
faq:
  - q: Is there a limit on sites?
    a: No. One install holds as many sites as you add, at no extra cost. There is one owner login, and no per-site or per-user fee.
  - q: Can clients see their own data?
    a: Yes. Your agent builds a dashboard for one client's site and you send them a read-only link. The link shows that dashboard only, with nothing from other clients.
  - q: Can I limit an agent key to one client?
    a: Yes. A key can cover every site, selected sites, or read-only access. A key tied to one site lets the agent in that client's repository skip naming the site.
  - q: How do I add many client sites quickly?
    a: Make sure your Google account has access to each client's Search Console property. Your agent lists every property that account can see and adds them. Domain and URL-prefix properties for the same site are merged.
related: [google-search-console-mcp, integrations, search-traffic-alerts]
---

## How it compares for many sites

| | Typical SEO tools | seoagentmcp |
|---|---|---|
| Price for 20 sites | Often priced per site or per project | $0, free and open source, no site limit |
| Seats | Often extra per user | One owner login, no per-user fee |
| Question across all sites | Open each project | One question, one answer for all sites |
| Client access | Shared logins or exported reports | Read-only dashboard link per client |
| Agent picks a site | Opaque project ID | Domain name, or a key tied to the site |

## What it costs

| Item | Price | Notes |
|---|---|---|
| seoagentmcp | $0 | Open source, unlimited sites, runs on your own Cloudflare account |
| DataForSEO or treg.to | Optional, at provider prices | Your own key, no markup, daily spend limit you set |

Search Console and GA4 questions use no paid data. See [pricing](/pricing/).

## Rules per client

Each site has three short lists for the agent: what it does alone, what it asks first, and what it never does. A "never" on any list wins. This is how an agency lets an agent fix titles on one client's blog but only suggest changes on another client's checkout pages.
