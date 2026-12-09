/// <reference path="./raw.d.ts" />
import skill from '../../../apps/site/public/SKILL.md?raw';

export type GuideTopic = { topic: string; title: string; text: string };

export function guideTopics(md: string): GuideTopic[] {
  const sections: { title: string; body: string[] }[] = [];
  for (const line of md.split('\n')) {
    if (line.startsWith('## ')) {
      sections.push({ title: line.slice(3), body: [] });
    } else {
      const last = sections.at(-1);
      if (last) last.body.push(line);
    }
  }
  return sections.map(({ title, body }) => {
    while (body.at(-1)?.trim() === '') body.pop();
    if (body.at(-1) === 'END SKILL v1') body.pop();
    return { topic: slug(title), title, text: body.join('\n').trim() };
  });
}

const slug = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

export const GUIDE = guideTopics(skill);
