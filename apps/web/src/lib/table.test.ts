import {
  type ColumnDef,
  createTable,
  getCoreRowModel,
  getSortedRowModel,
} from '@tanstack/react-table';
import { describe, expect, it } from 'vitest';
import { filterKind, matches, nullsLast } from './table';

type Row = { name: string; delta: number | null };
const data: Row[] = [
  { name: 'a', delta: 5 },
  { name: 'b', delta: null },
  { name: 'c', delta: -2 },
];

// biome-ignore lint/suspicious/noExplicitAny: column value types differ per column
function sorted(columns: ColumnDef<Row, any>[], desc: boolean) {
  const table = createTable<Row>({
    data,
    columns,
    state: { sorting: [{ id: 'delta', desc }] },
    onStateChange: () => {},
    renderFallbackValue: null,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });
  return table.getSortedRowModel().rows.map((r) => r.original.name);
}

describe('nullsLast', () => {
  const columns = nullsLast<Row>([
    { accessorKey: 'name' },
    { id: 'delta', accessorFn: (r) => r.delta },
  ]);

  it('puts nulls last ascending', () => expect(sorted(columns, false)).toEqual(['c', 'a', 'b']));
  it('puts nulls last descending', () => expect(sorted(columns, true)).toEqual(['a', 'c', 'b']));

  it('works for accessorKey columns and keeps the key as the id', () => {
    const byKey = nullsLast<Row>([{ accessorKey: 'delta' }]);
    expect(byKey[0]?.id).toBe('delta');
    expect(sorted(byKey, true)).toEqual(['a', 'c', 'b']);
  });
});

describe('matches', () => {
  it('keeps a range inclusive and drops missing numbers once a bound is set', () => {
    expect(matches(10, { min: 10, max: 20 })).toBe(true);
    expect(matches(21, { min: 10, max: 20 })).toBe(false);
    expect(matches(undefined, { min: 1 })).toBe(false);
    expect(matches(undefined, {})).toBe(true);
  });
  it('matches substrings case-insensitively and sets exactly', () => {
    expect(matches('/Blog/post', 'blog')).toBe(true);
    expect(matches('a.com', ['a.com', 'b.com'])).toBe(true);
    expect(matches('c.com', ['a.com'])).toBe(false);
  });
});

describe('filterKind', () => {
  it('picks a control from the column values', () => {
    expect(filterKind([1, undefined, 3])).toBe('range');
    expect(filterKind(['a', 'b', 'a'])).toBe('set');
    expect(filterKind(Array.from({ length: 20 }, (_, i) => `q${i}`))).toBe('text');
    expect(filterKind([{}, {}])).toBe(null);
  });
});
