import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

// One page per question a buyer asks ChatGPT. The markdown body holds the sections;
// frontmatter holds the hero answer, the agent demo card and the page FAQ.
const features = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/features' }),
  schema: z.object({
    order: z.number(),
    title: z.string(),
    h1: z.string(),
    description: z.string(),
    eyebrow: z.string(),
    answer: z.string(),
    card: z.string(),
    demo: z.object({ q: z.string(), a: z.string(), next: z.string() }),
    faq: z.array(z.object({ q: z.string(), a: z.string() })),
    related: z.array(z.string()),
    updated: z.iso.date().optional(),
  }),
});

// One page per competitor ChatGPT names next to us: a comparison table, when the
// other tool is the better pick, and how to switch. Facts carry the date we checked them.
const vs = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/vs' }),
  schema: z.object({
    order: z.number(),
    rival: z.string(),
    title: z.string(),
    h1: z.string(),
    description: z.string(),
    answer: z.string(),
    card: z.string(),
    faq: z.array(z.object({ q: z.string(), a: z.string() })),
  }),
});

// Blog posts: reference pages built from facts we checked ourselves (Google's own docs and
// status dashboard). Every number carries a source with the date we read it.
const blog = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/blog' }),
  schema: ({ image }) =>
    z.object({
      title: z.string(),
      h1: z.string(),
      description: z.string(),
      answer: z.string(),
      card: z.string(),
      cover: image(),
      published: z.coerce.date(),
      updated: z.coerce.date(),
      figureCaption: z.string().optional(),
      sources: z.array(
        z.object({ title: z.string(), url: z.string().url(), checked: z.coerce.date() }),
      ),
      faq: z.array(z.object({ q: z.string(), a: z.string() })),
      related: z.array(z.string()),
    }),
});

export const collections = { features, vs, blog };
