import { expect, it } from 'vitest';
import { linkTo } from './backlinks.ts';

it('linkTo finds the site among relative, other-host and nofollow links', () => {
  const base = 'https://list.example.com/tools';
  expect(linkTo('<a href="/x">x</a><a href="https://other.com">o</a>', base, 'a.com')).toBeNull();
  expect(
    linkTo('<a rel="nofollow ugc" href="https://www.a.com/?ref=list">a</a>', base, 'a.com'),
  ).toBe('nofollow');
  expect(
    linkTo(
      '<a rel="sponsored" href="https://a.com">a</a><a href="https://app.a.com/">a</a>',
      base,
      'a.com',
    ),
  ).toBe('follow');
});
