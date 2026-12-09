import { faq } from './faq'

export const DESCRIPTION =
  'Connect ChatGPT, Claude or Cursor to Search Console, GA4 and Bing. Your agent finds what to fix, checks on day 14 if it worked and explains traffic drops.'

export const app = {
  '@type': 'SoftwareApplication',
  name: 'seoagentmcp',
  url: 'https://seoagentmcp.com/',
  applicationCategory: 'BusinessApplication',
  operatingSystem: 'Cloudflare Workers',
  isAccessibleForFree: true,
  description: DESCRIPTION,
  dateModified: '2026-11-21',
  offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
}

export const faqPage = {
  '@type': 'FAQPage',
  mainEntity: faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
}
