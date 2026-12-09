// The person who writes and checks the blog. Shown in the byline and in BlogPosting JSON-LD.
export const AUTHOR = {
  name: 'itsnex1s',
  url: 'https://x.com/itsnex1s',
  sameAs: ['https://x.com/itsnex1s'],
}

export const fmtDate = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
export const isoDate = (d: Date) => d.toISOString().slice(0, 10)
