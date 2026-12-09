import { describe, expect, it } from 'vitest';
import { guideTopics } from './guide.ts';

describe('guideTopics', () => {
  it('splits level-2 sections into slugged topics', () => {
    expect(
      guideTopics('intro\n## Call order\nA\n### Sub\nB\n## Do not\nC\nEND SKILL v1\n'),
    ).toEqual([
      { topic: 'call-order', title: 'Call order', text: 'A\n### Sub\nB' },
      { topic: 'do-not', title: 'Do not', text: 'C' },
    ]);
  });
});
