import { DataTableCore, sortRowsByColumn, type TableColumn } from '@brotskyllc/react-data-table';
import { useMemo, useState, type ReactNode } from 'react';

export type Col<T> = TableColumn<T>;

/**
 * Thin wrapper over @brotskyllc/react-data-table's controlled DataTableCore:
 * owns client-side sort state and (optionally) selection, so pages just pass rows + columns.
 */
export function Table<T extends { id: string }>({
  rows, columns, label, onRowClick, empty, selectable, selected, onSelectedChange, expand, expandLabel, rowClassName, initialSort, loading,
}: {
  rows: T[];
  columns: Col<T>[];
  label: string;
  onRowClick?: (row: T) => void;
  empty?: ReactNode;
  selectable?: boolean;
  selected?: string[];
  onSelectedChange?: (ids: string[]) => void;
  expand?: (row: T) => ReactNode;
  /** Accessible name of a row's expand button (default: Expand / Collapse). */
  expandLabel?: (row: T, open: boolean) => string;
  rowClassName?: (row: T) => string;
  initialSort?: { field: string; order: 'asc' | 'desc' };
  loading?: boolean;
}) {
  const [sort, setSort] = useState<{ field: string | null; order: 'asc' | 'desc' | null }>(initialSort ?? { field: null, order: null });
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const sorted = useMemo(() => {
    if (!sort.field || !sort.order) return rows;
    const column = columns.find((c) => c.key === sort.field);
    return sortRowsByColumn({ rows, column, order: sort.order });
  }, [rows, columns, sort]);
  const sel = selected ?? [];
  const allSelected = rows.length > 0 && rows.every((r) => sel.includes(r.id));

  return (
    <div className="overflow-hidden rounded-2xl border bg-card [&_table]:text-sm">
      <DataTableCore<T>
        data={sorted}
        columns={columns}
        scrollAreaLabel={label}
        sort={sort}
        isTableLoading={loading}
        onSort={(col) => setSort((s) => (s.field !== col.key ? { field: String(col.key), order: 'asc' } : s.order === 'asc' ? { field: String(col.key), order: 'desc' } : { field: null, order: null }))}
        selection={selectable ? { selectedIds: sel, onSelectionChange: (ids) => onSelectedChange?.(ids), selectAllAriaLabel: 'Select all' } : undefined}
        allSelected={allSelected}
        hasSelectableRows={selectable && rows.length > 0}
        onSelectAll={() => onSelectedChange?.(allSelected ? [] : rows.map((r) => r.id))}
        onRowSelect={(id) => onSelectedChange?.(sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id])}
        onRowClick={onRowClick}
        rowClassName={(r) => [onRowClick ? 'cursor-pointer' : '', rowClassName?.(r) || ''].join(' ')}
        expandableRows={expand ? {
          renderExpandedContent: expand,
          expandedRowIds: expanded,
          onToggleExpandedRowId: (id) => setExpanded((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; }),
          getToggleAriaLabel: (r, open) => expandLabel?.(r, open) ?? (open ? 'Collapse' : 'Expand'),
        } : undefined}
        emptyState={empty ?? <div className="py-8 text-center text-muted-foreground">Nothing here yet</div>}
      />
    </div>
  );
}
