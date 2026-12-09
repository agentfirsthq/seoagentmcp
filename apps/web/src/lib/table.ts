import type { ColumnDef } from '@tanstack/react-table';

/**
 * TanStack sorts `undefined` by `sortUndefined` but treats `null` as a value, so nullable fields
 * (position, deltas) would land in the middle. Map null to undefined in every accessor and send
 * undefined to the end in both directions.
 */
// biome-ignore lint/suspicious/noExplicitAny: column value types differ per column
export function nullsLast<T>(columns: ColumnDef<T, any>[]): ColumnDef<T, any>[] {
  return columns.map((c) => {
    const key = 'accessorKey' in c ? (c.accessorKey as string) : undefined;
    const fn = 'accessorFn' in c ? c.accessorFn : undefined;
    if (!key && !fn) return c;
    const { accessorKey: _, ...rest } = c as { accessorKey?: unknown };
    return {
      ...rest,
      id: c.id ?? key,
      accessorFn: (row: T, i: number) => {
        const v = fn ? fn(row, i) : (row as Record<string, unknown>)[key as string];
        return v ?? undefined;
      },
      sortUndefined: 'last',
    } as ColumnDef<T, unknown>;
  });
}

export type Range = { min?: number; max?: number };
/** A column filter value: a numeric range, a set of allowed values, or a substring. */
export type Filter = Range | string[] | string;
export type FilterKind = 'range' | 'set' | 'text';

export function matches(value: unknown, f: Filter): boolean {
  if (typeof f === 'string')
    return String(value ?? '')
      .toLowerCase()
      .includes(f.toLowerCase());
  if (Array.isArray(f)) return f.length === 0 || f.includes(String(value ?? ''));
  if (typeof value !== 'number') return f.min == null && f.max == null;
  return (f.min == null || value >= f.min) && (f.max == null || value <= f.max);
}

export const isEmptyFilter = (f: Filter | undefined) =>
  f == null ||
  (typeof f === 'string'
    ? f === ''
    : Array.isArray(f)
      ? !f.length
      : f.min == null && f.max == null);

/** Numbers get a range, strings with few distinct values a checklist, other strings a search. */
export function filterKind(values: unknown[]): FilterKind | null {
  const present = values.filter((v) => v != null && v !== '');
  if (!present.length) return null;
  if (present.every((v) => typeof v === 'number')) return 'range';
  if (!present.every((v) => typeof v === 'string')) return null;
  return new Set(present).size <= 12 ? 'set' : 'text';
}
