import React, { useMemo, useState } from 'react';
import {
  Search,
  ArrowUpDown,
  Columns3,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';

export interface DDSColumn<TData> {
  id: string;
  header: string;
  accessorKey?: keyof TData;
  cell: (row: TData) => React.ReactNode;
  sortValue?: (row: TData) => string | number;
  align?: 'left' | 'right';
  hideBelowMd?: boolean;
  defaultHidden?: boolean;
}

interface DataTableProps<TData> {
  data: TData[];
  columns: DDSColumn<TData>[];
  getRowId: (row: TData) => string;
  searchPlaceholder?: string;
  searchFilter?: (row: TData, query: string) => boolean;
  onRowClick?: (row: TData) => void;
  selectedRowIds?: string[];
  onSelectionChange?: (ids: string[]) => void;
  bulkActionsSlot?: React.ReactNode;
  toolbarExtras?: React.ReactNode;
  emptySlot?: React.ReactNode;
  pageSize?: number;
  className?: string;
}

export function DataTable<TData>({
  data,
  columns,
  getRowId,
  searchPlaceholder = 'Search records…',
  searchFilter,
  onRowClick,
  selectedRowIds,
  onSelectionChange,
  bulkActionsSlot,
  toolbarExtras,
  emptySlot,
  pageSize = 15,
  className,
}: DataTableProps<TData>) {
  const [query, setQuery] = useState('');
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [hiddenColumns, setHiddenColumns] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    columns.forEach((c) => {
      if (c.defaultHidden) init[c.id] = true;
    });
    return init;
  });

  const visibleColumns = useMemo(
    () => columns.filter((col) => !hiddenColumns[col.id]),
    [columns, hiddenColumns]
  );

  const filteredData = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = !q
      ? data
      : data.filter((row) => {
          if (searchFilter) return searchFilter(row, q);
          return JSON.stringify(row).toLowerCase().includes(q);
        });

    if (!sortCol) return list;
    const colDef = columns.find((c) => c.id === sortCol);
    if (!colDef || (!colDef.sortValue && !colDef.accessorKey)) return list;

    return [...list].sort((a, b) => {
      const av = colDef.sortValue
        ? colDef.sortValue(a)
        : String(a[colDef.accessorKey as keyof TData] ?? '');
      const bv = colDef.sortValue
        ? colDef.sortValue(b)
        : String(b[colDef.accessorKey as keyof TData] ?? '');
      if (typeof av === 'number' && typeof bv === 'number') {
        return sortDir === 'asc' ? av - bv : bv - av;
      }
      return sortDir === 'asc'
        ? String(av).localeCompare(String(bv))
        : String(bv).localeCompare(String(av));
    });
  }, [data, query, sortCol, sortDir, columns, searchFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredData.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedData = filteredData.slice((safePage - 1) * pageSize, safePage * pageSize);

  const selectable = Boolean(selectedRowIds && onSelectionChange);
  const allVisibleSelected =
    selectable &&
    pagedData.length > 0 &&
    pagedData.every((row) => selectedRowIds!.includes(getRowId(row)));

  const toggleAllVisible = () => {
    if (!selectable || !onSelectionChange || !selectedRowIds) return;
    const visibleIds = pagedData.map(getRowId);
    if (allVisibleSelected) {
      onSelectionChange(selectedRowIds.filter((id) => !visibleIds.includes(id)));
    } else {
      onSelectionChange(Array.from(new Set([...selectedRowIds, ...visibleIds])));
    }
  };

  const toggleRow = (id: string) => {
    if (!selectable || !onSelectionChange || !selectedRowIds) return;
    if (selectedRowIds.includes(id)) {
      onSelectionChange(selectedRowIds.filter((item) => item !== id));
    } else {
      onSelectionChange([...selectedRowIds, id]);
    }
  };

  const toggleSort = (colId: string) => {
    if (sortCol === colId) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortCol(colId);
      setSortDir('asc');
    }
  };

  return (
    <div
      className={cn(
        'rounded-xl border dds-hairline bg-[var(--dds-bg-surface)] overflow-hidden',
        className
      )}
    >
      {/* Toolbar */}
      <div className="p-3.5 sm:p-4 border-b dds-hairline flex flex-wrap items-center justify-between gap-3 bg-[var(--dds-bg-subtle)]/40">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search
            className="w-4 h-4 text-[var(--dds-ink-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <Input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className="pl-9 h-9 rounded-lg border dds-hairline bg-[var(--dds-bg-surface)] text-xs sm:text-sm"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedRowIds && selectedRowIds.length > 0 && bulkActionsSlot}
          {toolbarExtras}

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline" size="sm" className="h-9 rounded-lg dds-hairline text-xs gap-1.5">
                <Columns3 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Columns</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48 bg-[var(--dds-bg-surface)] border dds-hairline">
              {columns.map((col) => (
                <DropdownMenuCheckboxItem
                  key={col.id}
                  checked={!hiddenColumns[col.id]}
                  onCheckedChange={(checked) =>
                    setHiddenColumns((prev) => ({ ...prev, [col.id]: !checked }))
                  }
                  className="text-xs"
                >
                  {col.header}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Empty Result State */}
      {pagedData.length === 0 ? (
        <div className="p-8">
          {emptySlot || (
            <p className="text-center text-sm text-[var(--dds-ink-muted)]">
              No matching records found.
            </p>
          )}
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden md:block admin-table-container">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b dds-hairline bg-[var(--dds-bg-subtle)]/60 text-[11px] font-semibold uppercase tracking-wider text-[var(--dds-ink-muted)]">
                  {selectable && (
                    <th className="py-3 px-4 w-10">
                      <Checkbox
                        checked={allVisibleSelected}
                        onCheckedChange={toggleAllVisible}
                        aria-label="Select all visible rows"
                      />
                    </th>
                  )}
                  {visibleColumns.map((col) => {
                    const sortable = Boolean(col.sortValue || col.accessorKey);
                    return (
                      <th
                        key={col.id}
                        className={cn(
                          'py-3 px-4 whitespace-nowrap',
                          col.align === 'right' && 'text-right',
                          col.hideBelowMd && 'hidden lg:table-cell'
                        )}
                      >
                        {sortable ? (
                          <button
                            type="button"
                            onClick={() => toggleSort(col.id)}
                            className="inline-flex items-center gap-1 hover:text-[var(--dds-ink-primary)] dds-focus-ring rounded"
                          >
                            <span>{col.header}</span>
                            <ArrowUpDown className="w-3 h-3 opacity-60" aria-hidden="true" />
                          </button>
                        ) : (
                          col.header
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--dds-border-subtle)]">
                {pagedData.map((row) => {
                  const id = getRowId(row);
                  const selected = selectable && selectedRowIds!.includes(id);
                  return (
                    <tr
                      key={id}
                      onClick={() => onRowClick?.(row)}
                      className={cn(
                        'dds-transition',
                        onRowClick && 'cursor-pointer hover:bg-[var(--dds-bg-subtle)]/45',
                        selected && 'bg-[var(--dds-brand-primary-soft)]'
                      )}
                    >
                      {selectable && (
                        <td className="py-3 px-4" onClick={(e) => e.stopPropagation()}>
                          <Checkbox
                            checked={selected}
                            onCheckedChange={() => toggleRow(id)}
                            aria-label={`Select row ${id}`}
                          />
                        </td>
                      )}
                      {visibleColumns.map((col) => (
                        <td
                          key={col.id}
                          className={cn(
                            'py-3 px-4 align-middle text-[var(--dds-ink-primary)]',
                            col.align === 'right' && 'text-right',
                            col.hideBelowMd && 'hidden lg:table-cell'
                          )}
                        >
                          {col.cell(row)}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Card Collapse Stack (< 768px) */}
          <div className="md:hidden divide-y divide-[var(--dds-border-subtle)]">
            {pagedData.map((row) => {
              const id = getRowId(row);
              return (
                <div
                  key={id}
                  onClick={() => onRowClick?.(row)}
                  className={cn('p-4 space-y-2.5', onRowClick && 'cursor-pointer active:bg-[var(--dds-bg-subtle)]')}
                >
                  {visibleColumns.map((col) => (
                    <div key={col.id} className="flex items-start justify-between gap-3 text-xs">
                      <span className="font-medium text-[var(--dds-ink-muted)] shrink-0">{col.header}</span>
                      <div className="text-right text-[var(--dds-ink-primary)] min-w-0">{col.cell(row)}</div>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Pagination Footer */}
      {totalPages > 1 && (
        <div className="px-4 py-3 border-t dds-hairline flex items-center justify-between gap-3 text-xs text-[var(--dds-ink-muted)]">
          <span className="font-mono">
            Page {safePage} of {totalPages} · {filteredData.length} records
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              aria-label="Previous page"
              className="h-8 w-8 p-0 rounded-lg dds-hairline"
            >
              <ChevronLeft className="w-4 h-4" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              aria-label="Next page"
              className="h-8 w-8 p-0 rounded-lg dds-hairline"
            >
              <ChevronRight className="w-4 h-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
