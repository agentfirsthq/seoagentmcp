import { getCollection } from 'astro:content';
import rss from '@astrojs/rss';
import type { APIContext } from 'astro';

export async function GET(context: APIContext) {
  const posts = (await getCollection('blog')).sort((a, b) => +b.data.published - +a.data.published);
  return rss({
    title: 'seoagentmcp blog',
    description:
      'Search Console, Google updates and AI search, by the numbers. Every number links to its source.',
    site: context.site!,
    trailingSlash: true,
    items: posts.map((p) => ({
      title: p.data.h1,
      description: p.data.description,
      link: `/blog/${p.id}/`,
      pubDate: p.data.published,
    })),
    customData: '<language>en-us</language>',
  });
}
