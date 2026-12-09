import { num, plural } from '@seoagentmcp/ui/format';
import {
  type Column,
  type ColumnDef,
  type ColumnFiltersState,
  flexRender,
  getCoreRowModel,
  getFacetedUniqueValues,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  type SortingState,
  useReactTable,
  type VisibilityState,
} from '@tanstack/react-table';
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Columns3,
  ListFilter,
  type LucideIcon,
  Search,
  X,
} from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';
import {
  type Filter,
  type FilterKind,
  filterKind,
  isEmptyFilter,
  matches,
  nullsLast,
  type Range,
} from '~/lib/table';
import { Empty } from './states';
import { Button, Popover } from './ui/primitives';

declare module '@tanstack/react-table' {
  interface ColumnMeta<TData, TValue> {
    num?: boolean;
    icon?: LucideIcon;
    width?: number;
    hideSm?: boolean;
    /** Override the filter control picked from the values, or `false` to not offer one. */
    filter?: FilterKind | false;
  }
}

type Footer = ReactNode | ReactNode[];

export function DataTable<T>({
  data,
  columns,
  footer,
  onRowClick,
  rowRole = 'link',
  empty = 'Nothing here yet.',
  sort,
  bar,
  tools = data.length > 8,
  pageSize = 50,
}: {
  data: T[];
  // biome-ignore lint/suspicious/noExplicitAny: column value types differ per column
  columns: ColumnDef<T, any>[];
  /** Static, or computed from the rows left after search and filters. */
  footer?: Footer | ((rows: T[]) => Footer);
  onRowClick?: (row: T) => void;
  rowRole?: 'link' | 'button';
  empty?: ReactNode;
  sort?: SortingState;
  /** Views and pickers of the screen, shown left of the search. */
  bar?: ReactNode;
  /** Search, filters, column picker, row count and pages. On by default for more than 8 rows;
   * screens whose views change the row count pass it explicitly so the toolbar stays put. */
  tools?: boolean;
  pageSize?: number;
}) {
  const [sorting, setSorting] = useState<SortingState>(sort ?? []);
  const [globalFilter, setGlobalFilter] = useState('');
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize });
  const prepared = useMemo(() => nullsLast(columns), [columns]);
  const table = useReactTable({
    data,
    columns: prepared,
    state: { sorting, globalFilter, columnFilters, columnVisibility, pagination },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    onColumnFiltersChange: setColumnFilters,
    onColumnVisibilityChange: setColumnVisibility,
    onPaginationChange: setPagination,
    defaultColumn: { filterFn: (row, id, f: Filter) => matches(row.getValue(id), f) },
    globalFilterFn: 'includesString',
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
    ...(tools ? { getPaginationRowModel: getPaginationRowModel() } : { manualPagination: true }),
  });
  if (!data.length)
    return bar ? (
      <div className="dt">
        <div className="tbar">{bar}</div>
        <Empty>{empty}</Empty>
      </div>
    ) : (
      <Empty>{empty}</Empty>
    );

  const filtered = table.getFilteredRowModel().rows;
  const leaves = table.getAllLeafColumns();
  const visible = leaves.filter((c) => c.getIsVisible());
  const kinds = new Map(
    leaves.flatMap((c) => {
      const m = c.columnDef.meta?.filter;
      if (m === false || !c.getCanFilter()) return [];
      const k =
        m ??
        filterKind(
          table
            .getCoreRowModel()
            .rows.slice(0, 200)
            .map((r) => r.getValue(c.id)),
        );
      return k ? [[c.id, k] as const] : [];
    }),
  );
  const active = columnFilters.filter((f) => !isEmptyFilter(f.value as Filter));
  const foot = typeof footer === 'function' ? footer(filtered.map((r) => r.original)) : footer;
  const { pageIndex } = table.getState().pagination;
  const pages = tools ? table.getPageCount() : 1;
  const cls = (m?: { num?: boolean; hideSm?: boolean }) =>
    [m?.num && 'num', m?.hideSm && 'hide-sm'].filter(Boolean).join(' ') || undefined;
  const clear = () => {
    setColumnFilters([]);
    setGlobalFilter('');
  };

  return (
    <div className="dt">
      {(tools || bar) && (
        <div className="tbar">
          {bar}
          {tools && (
            <>
              <span className="grow" />
              <label className="tsearch">
                <Search />
                <input
                  type="search"
                  placeholder="Search"
                  aria-label="Search rows"
                  value={globalFilter}
                  onChange={(e) => setGlobalFilter(e.target.value)}
                />
              </label>
              {kinds.size > 0 && (
                <Popover
                  label={
                    <>
                      <ListFilter />
                      Filter
                      {active.length > 0 && <b className="pop-n">{active.length}</b>}
                    </>
                  }
                >
                  {[...kinds].map(([id, kind]) => {
                    const c = table.getColumn(id);
                    return c ? <FilterField key={id} column={c} kind={kind} /> : null;
                  })}
                  {active.length > 0 && (
                    <Button size="sm" variant="ghost" onClick={() => setColumnFilters([])}>
                      Reset filters
                    </Button>
                  )}
                </Popover>
              )}
              <Popover
                label={
                  <>
                    <Columns3 />
                    Columns
                  </>
                }
              >
                {leaves.map((c) => (
                  <label key={c.id} className="pop-check">
                    <input
                      type="checkbox"
                      checked={c.getIsVisible()}
                      disabled={c.getIsVisible() && visible.length === 1}
                      onChange={c.getToggleVisibilityHandler()}
                    />
                    {title(c)}
                  </label>
                ))}
              </Popover>
            </>
          )}
        </div>
      )}
      {active.length > 0 && (
        <div className="tchips">
          {active.map((f) => {
            const c = table.getColumn(f.id);
            return c ? (
              <span key={f.id} className="chip">
                {title(c)} <b>{summarize(f.value as Filter)}</b>
                <button
                  type="button"
                  aria-label={`Remove ${title(c)} filter`}
                  onClick={() => c.setFilterValue(undefined)}
                >
                  <X />
                </button>
              </span>
            ) : null;
          })}
          <Button size="sm" variant="ghost" onClick={clear}>
            Clear all
          </Button>
        </div>
      )}
      {filtered.length === 0 ? (
        <Empty>
          No rows match.{' '}
          <button type="button" className="link-btn" onClick={clear}>
            Clear search and filters
          </button>
        </Empty>
      ) : (
        <div className="scroll-x">
          <table className="grid">
            <thead>
              {table.getHeaderGroups().map((g) => (
                <tr key={g.id}>
                  {g.headers.map((h) => {
                    const m = h.column.columnDef.meta;
                    const Icon = m?.icon;
                    const dir = h.column.getIsSorted();
                    return (
                      <th
                        key={h.id}
                        className={cls(m)}
                        style={m?.width ? { width: m.width } : undefined}
                        aria-sort={dir ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}
                      >
                        {h.column.getCanSort() ? (
                          <button
                            type="button"
                            className="th-sort"
                            title="Sort (shift-click to add a second sort)"
                            onClick={h.column.getToggleSortingHandler()}
                          >
                            {Icon && <Icon />}
                            {flexRender(h.column.columnDef.header, h.getContext())}
                            {dir === 'asc' ? <ArrowUp /> : dir === 'desc' ? <ArrowDown /> : null}
                          </button>
                        ) : (
                          <>
                            {Icon && <Icon />}
                            {flexRender(h.column.columnDef.header, h.getContext())}
                          </>
                        )}
                      </th>
                    );
                  })}
                </tr>
              ))}
            </thead>
            <tbody>
              {table.getRowModel().rows.map((r) => (
                // note: role on <tr> replaces its row semantics for assistive tech; a real link or button
                // inside the first cell would keep them, switch to that when rows need richer a11y.
                <tr
                  key={r.id}
                  className={
                    onRowClick
                      ? 'link focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'
                      : undefined
                  }
                  tabIndex={onRowClick ? 0 : undefined}
                  role={onRowClick ? rowRole : undefined}
                  onClick={onRowClick ? () => onRowClick(r.original) : undefined}
                  onKeyDown={
                    onRowClick
                      ? (e) => {
                          // Ignore keys that bubble up from controls inside the row.
                          if (e.target !== e.currentTarget) return;
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onRowClick(r.original);
                          }
                        }
                      : undefined
                  }
                >
                  {r.getVisibleCells().map((c) => (
                    <td key={c.id} className={cls(c.column.columnDef.meta)}>
                      {flexRender(c.column.columnDef.cell, c.getContext())}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
            {foot != null && (
              <tfoot>
                <tr>
                  {Array.isArray(foot) ? (
                    leaves.map((c, i) =>
                      c.getIsVisible() ? (
                        <td key={c.id} className={cls(c.columnDef.meta)}>
                          {foot[i]}
                        </td>
                      ) : null,
                    )
                  ) : (
                    <td colSpan={visible.length}>{foot}</td>
                  )}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
      {tools && filtered.length > 0 && (
        <div className="tpager">
          <span>
            {filtered.length === data.length
              ? plural(data.length, 'row')
              : `${num(filtered.length)} of ${plural(data.length, 'row')}`}
          </span>
          {pages > 1 && (
            <>
              <span className="grow" />
              <span>
                {num(pageIndex * pagination.pageSize + 1)}–
                {num(Math.min((pageIndex + 1) * pagination.pageSize, filtered.length))}
              </span>
              <Button
                size="sm"
                variant="ghost"
                aria-label="Previous page"
                disabled={!table.getCanPreviousPage()}
                onClick={() => table.previousPage()}
              >
                <ChevronLeft />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                aria-label="Next page"
                disabled={!table.getCanNextPage()}
                onClick={() => table.nextPage()}
              >
                <ChevronRight />
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// biome-ignore lint/suspicious/noExplicitAny: any column of any table
const title = (c: Column<any, unknown>) =>
  typeof c.columnDef.header === 'string' ? c.columnDef.header : c.id;

function summarize(f: Filter) {
  if (typeof f === 'string') return `contains “${f}”`;
  if (Array.isArray(f))
    return f.length > 2 ? `${f.slice(0, 2).join(', ')} +${f.length - 2}` : f.join(', ');
  return [f.min != null && `≥ ${num(f.min)}`, f.max != null && `≤ ${num(f.max)}`]
    .filter(Boolean)
    .join(' ');
}

// biome-ignore lint/suspicious/noExplicitAny: any column of any table
function FilterField({ column, kind }: { column: Column<any, unknown>; kind: FilterKind }) {
  const value = column.getFilterValue() as Filter | undefined;
  const set = (v: Filter | undefined) => column.setFilterValue(isEmptyFilter(v) ? undefined : v);
  return (
    <fieldset className="pop-field">
      <legend>{title(column)}</legend>
      {kind === 'range' ? (
        <div className="pop-range">
          {(['min', 'max'] as const).map((k) => (
            <input
              key={k}
              type="number"
              inputMode="decimal"
              placeholder={k}
              aria-label={`${title(column)} ${k}`}
              value={(value as Range | undefined)?.[k] ?? ''}
              onChange={(e) =>
                set({
                  ...(value as Range | undefined),
                  [k]: e.target.value === '' ? undefined : Number(e.target.value),
                })
              }
            />
          ))}
        </div>
      ) : kind === 'set' ? (
        [...column.getFacetedUniqueValues()]
          .filter(([v]) => v != null && v !== '')
          .sort(([a], [b]) => String(a).localeCompare(String(b)))
          .map(([v, n]) => {
            const on = ((value as string[] | undefined) ?? []).includes(String(v));
            return (
              <label key={String(v)} className="pop-check">
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() => {
                    const cur = (value as string[] | undefined) ?? [];
                    set(on ? cur.filter((x) => x !== String(v)) : [...cur, String(v)]);
                  }}
                />
                {String(v)}
                <span className="muted">{n}</span>
              </label>
            );
          })
      ) : (
        <input
          type="search"
          placeholder="contains"
          aria-label={`${title(column)} contains`}
          value={(value as string | undefined) ?? ''}
          onChange={(e) => set(e.target.value)}
        />
      )}
    </fieldset>
  );
}
