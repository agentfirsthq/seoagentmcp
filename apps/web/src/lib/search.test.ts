import { describe, expect, it } from 'vitest';
import { find } from './search';

const h = (group: string, label: string, hint?: string) => ({
  id: `${group}:${label}`,
  group,
  label,
  ...(hint && { hint }),
});
const pages = [h('Go to', 'Tasks'), h('Go to', 'Settings · API keys')];
const data = [
  h('Sites', 'Sourdough starters at home', 'bakery-notes.example'),
  h('Pages', '/blog/sourdough-starter-at-home', 'bakery-notes.example'),
  h('Queries', 'sourdough starter at home free', 'bakery-notes.example'),
  h('Queries', 'revive old starter', 'rival.example'),
];

describe('find', () => {
  it('shows only the pages list for an empty query', () => {
    expect(find('  ', pages, data)).toEqual([{ group: 'Go to', items: pages }]);
  });

  it('needs every word, matched across label and hint', () => {
    const ids = find('starter rival', pages, data).flatMap((g) => g.items.map((i) => i.id));
    expect(ids).toEqual(['Queries:revive old starter']);
  });

  it('puts the group with the best match first', () => {
    expect(find('sourdough starter at', pages, data).map((g) => g.group)).toEqual([
      'Queries',
      'Sites',
      'Pages',
    ]);
  });
});
