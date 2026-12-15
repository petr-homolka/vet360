import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Inbox,
  LayoutGrid,
  List,
  Search,
  X,
} from 'lucide-react';
import QRCode from 'qrcode';

export interface DataColumn<T> {
  key: string;
  header: string;
  numeric?: boolean;
  render: (row: T) => React.ReactNode;
  sortValue?: (row: T) => string | number | undefined;
  defaultHidden?: boolean;
  locked?: boolean;
  minWidth?: number;
}

export interface BulkActionItem<T> {
  id: string;
  label: string;
  danger?: boolean;
  onClick: (selectedRows: T[], clearSelection: () => void) => void;
}

interface StoredColumnPrefs {
  order: string[];
  hidden: string[];
}

function readStoredColumnPrefs(key: string | undefined, cols: DataColumn<any>[]): StoredColumnPrefs {
  const defaultOrder = cols.map((c) => c.key);
  const defaultHidden = cols.filter((c) => c.defaultHidden && !c.locked).map((c) => c.key);
  if (!key || typeof window === 'undefined') {
    return { order: defaultOrder, hidden: defaultHidden };
  }
  try {
    const raw = window.localStorage.getItem(`vet360_cols_${key}`);
    if (!raw) return { order: defaultOrder, hidden: defaultHidden };
    const parsed = JSON.parse(raw) as Partial<StoredColumnPrefs>;
    const knownKeys = new Set(defaultOrder);
    const savedOrder = Array.isArray(parsed.order)
      ? parsed.order.filter((k) => knownKeys.has(k))
      : [];
    const mergedOrder = [...savedOrder, ...defaultOrder.filter((k) => !savedOrder.includes(k))];
    const lockedSet = new Set(cols.filter((c) => c.locked).map((c) => c.key));
    const savedHidden = Array.isArray(parsed.hidden)
      ? parsed.hidden.filter((k) => knownKeys.has(k) && !lockedSet.has(k))
      : defaultHidden;
    return { order: mergedOrder, hidden: savedHidden };
  } catch {
    return { order: defaultOrder, hidden: defaultHidden };
  }
}

export function DataTable<T>({
  rows,
  columns,
  rowKey,
  onRowClick,
  emptyText = 'Žádné záznamy k zobrazení.',
  selectable = false,
  bulkActions,
  customizableColumnsKey,
  paginated = false,
  defaultPageSize = 20,
  toolbarLeft,
  toolbarRight,
  searchValue,
  onSearchChange,
  searchPlaceholder = 'Hledat…',
}: {
  rows: T[];
  columns: DataColumn<T>[];
  rowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  emptyText?: string;
  selectable?: boolean;
  bulkActions?: BulkActionItem<T>[];
  customizableColumnsKey?: string;
  paginated?: boolean;
  defaultPageSize?: number;
  toolbarLeft?: React.ReactNode;
  toolbarRight?: React.ReactNode;
  searchValue?: string;
  onSearchChange?: (v: string) => void;
  searchPlaceholder?: string;
}) {
  const [sortState, setSortState] = useState<{ key: string; dir: 'asc' | 'desc' } | null>(null);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(defaultPageSize);

  const [colPrefs, setColPrefs] = useState<StoredColumnPrefs>(() =>
    readStoredColumnPrefs(customizableColumnsKey, columns)
  );
  const [columnsDrawerOpen, setColumnsDrawerOpen] = useState(false);
  const [draftPrefs, setDraftPrefs] = useState<StoredColumnPrefs>(colPrefs);

  useEffect(() => {
    setColPrefs(readStoredColumnPrefs(customizableColumnsKey, columns));
  }, [customizableColumnsKey, columns]);

  useEffect(() => {
    const valid = new Set(rows.map((r) => rowKey(r)));
    setSelectedKeys((prev) => {
      let changed = false;
      const next = new Set<string>();
      prev.forEach((k) => {
        if (valid.has(k)) next.add(k);
        else changed = true;
      });
      return changed ? next : prev;
    });
  }, [rows, rowKey]);

  const colMap = useMemo(() => {
    const m = new Map<string, DataColumn<T>>();
    for (const c of columns) m.set(c.key, c);
    return m;
  }, [columns]);

  const visibleColumns = useMemo(() => {
    const hiddenSet = new Set(colPrefs.hidden);
    const ordered: DataColumn<T>[] = [];
    for (const k of colPrefs.order) {
      const col = colMap.get(k);
      if (col && (!hiddenSet.has(k) || col.locked)) ordered.push(col);
    }
    return ordered.length > 0 ? ordered : columns;
  }, [colMap, colPrefs, columns]);

  const sortedRows = useMemo(() => {
    if (!sortState) return rows;
    const col = colMap.get(sortState.key);
    if (!col?.sortValue) return rows;
    const getVal = col.sortValue;
    const factor = sortState.dir === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
      const va = getVal(a);
      const vb = getVal(b);
      if (va === undefined || va === null) return vb === undefined || vb === null ? 0 : 1;
      if (vb === undefined || vb === null) return -1;
      if (typeof va === 'number' && typeof vb === 'number') {
        return (va - vb) * factor;
      }
      return String(va).localeCompare(String(vb), 'cs') * factor;
    });
  }, [colMap, rows, sortState]);

  const totalPages = paginated ? Math.max(1, Math.ceil(sortedRows.length / pageSize)) : 1;
  const safePage = Math.min(page, totalPages);
  const pagedRows = useMemo(() => {
    if (!paginated) return sortedRows;
    const start = (safePage - 1) * pageSize;
    return sortedRows.slice(start, start + pageSize);
  }, [pageSize, paginated, safePage, sortedRows]);

  useEffect(() => {
    setPage(1);
  }, [rows.length, pageSize]);

  const toggleSort = (col: DataColumn<T>) => {
    if (!col.sortValue) return;
    setSortState((prev) => {
      if (!prev || prev.key !== col.key) return { key: col.key, dir: 'asc' };
      if (prev.dir === 'asc') return { key: col.key, dir: 'desc' };
      return null;
    });
  };

  const allVisibleSelected =
    pagedRows.length > 0 && pagedRows.every((r) => selectedKeys.has(rowKey(r)));
  const selectedRows = useMemo(
    () => rows.filter((r) => selectedKeys.has(rowKey(r))),
    [rowKey, rows, selectedKeys]
  );

  const toggleAllVisible = () => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        pagedRows.forEach((r) => next.delete(rowKey(r)));
      } else {
        pagedRows.forEach((r) => next.add(rowKey(r)));
      }
      return next;
    });
  };

  const toggleRow = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const showIntegratedToolbar = Boolean(
    toolbarLeft || toolbarRight || customizableColumnsKey || onSearchChange
  );

  const saveColumnPrefs = () => {
    setColPrefs(draftPrefs);
    if (customizableColumnsKey && typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(
          `vet360_cols_${customizableColumnsKey}`,
          JSON.stringify(draftPrefs)
        );
      } catch {
        // ignore
      }
    }
    setColumnsDrawerOpen(false);
  };

  const resetColumnPrefs = () => {
    setDraftPrefs({
      order: columns.map((c) => c.key),
      hidden: columns.filter((c) => c.defaultHidden && !c.locked).map((c) => c.key),
    });
  };

  const moveDraftCol = (key: string, dir: -1 | 1) => {
    setDraftPrefs((prev) => {
      const idx = prev.order.indexOf(key);
      const nextIdx = idx + dir;
      if (idx < 0 || nextIdx < 0 || nextIdx >= prev.order.length) return prev;
      const nextOrder = [...prev.order];
      [nextOrder[idx], nextOrder[nextIdx]] = [nextOrder[nextIdx], nextOrder[idx]];
      return { ...prev, order: nextOrder };
    });
  };

  const toggleDraftColHidden = (key: string) => {
    const col = colMap.get(key);
    if (col?.locked) return;
    setDraftPrefs((prev) => {
      const exists = prev.hidden.includes(key);
      const nextHidden = exists ? prev.hidden.filter((k) => k !== key) : [...prev.hidden, key];
      if (nextHidden.length >= columns.length) return prev;
      return { ...prev, hidden: nextHidden };
    });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {showIntegratedToolbar && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {toolbarLeft}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {toolbarRight}
            {customizableColumnsKey && (
              <button
                type="button"
                className="vet-btn vet-btn-ghost vet-btn-sm"
                onClick={() => {
                  setDraftPrefs(colPrefs);
                  setColumnsDrawerOpen(true);
                }}
              >
                <Columns3 size={15} />
                <span>Upravit sloupce</span>
              </button>
            )}
            {onSearchChange && (
              <div style={{ position: 'relative', width: 250 }}>
                <Search
                  size={15}
                  style={{
                    position: 'absolute',
                    left: 12,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--vet-text-muted)',
                    pointerEvents: 'none',
                  }}
                />
                <input
                  className="vet-input"
                  value={searchValue ?? ''}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder={searchPlaceholder}
                  style={{ paddingLeft: 36, height: 38, borderRadius: 999 }}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {rows.length === 0 ? (
        <div
          className="vet-card"
          style={{
            textAlign: 'center',
            color: 'var(--vet-text-muted)',
            padding: '48px 24px',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 14,
              background: 'var(--vet-sidebar-bg)',
              border: '1px solid var(--vet-sidebar-border)',
              color: 'var(--vet-brand-green)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Inbox size={20} strokeWidth={1.6} />
          </div>
          <div style={{ fontSize: 15, fontWeight: 500, color: 'var(--vet-text)' }}>
            {emptyText}
          </div>
        </div>
      ) : (
        <div className="vet-table-wrap">
          <div className="vet-table-scroll">
            <table className="vet-table">
              <thead>
                <tr>
                  {selectable && (
                    <th className="vet-table-check-col vet-table-sticky-0">
                      <input
                        type="checkbox"
                        checked={allVisibleSelected}
                        onChange={toggleAllVisible}
                        aria-label="Vybrat všechny viditelné řádky"
                      />
                    </th>
                  )}
                  {visibleColumns.map((col, idx) => {
                    const isFirst = idx === 0;
                    const stickyClass = isFirst
                      ? selectable
                        ? 'vet-table-sticky-1 vet-table-sticky-edge'
                        : 'vet-table-sticky-0 vet-table-sticky-edge'
                      : '';
                    const activeDir = sortState?.key === col.key ? sortState.dir : null;
                    return (
                      <th
                        key={col.key}
                        className={stickyClass}
                        style={{
                          textAlign: 'left',
                          minWidth: col.minWidth,
                        }}
                      >
                        {col.sortValue ? (
                          <button
                            type="button"
                            className="vet-th-sort-btn"
                            onClick={() => toggleSort(col)}
                            style={{
                              justifyContent: 'flex-start',
                            }}
                          >
                            <span>{col.header}</span>
                            {activeDir === 'asc' ? (
                              <ArrowUp size={13} color="var(--vet-iris)" />
                            ) : activeDir === 'desc' ? (
                              <ArrowDown size={13} color="var(--vet-iris)" />
                            ) : (
                              <ArrowUpDown size={13} style={{ opacity: 0.45 }} />
                            )}
                          </button>
                        ) : (
                          col.header
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {pagedRows.map((row) => {
                  const key = rowKey(row);
                  const isSelected = selectedKeys.has(key);
                  return (
                    <tr
                      key={key}
                      className={isSelected ? 'vet-row-selected' : undefined}
                      onClick={onRowClick ? () => onRowClick(row) : undefined}
                      style={{ cursor: onRowClick ? 'pointer' : 'default' }}
                    >
                      {selectable && (
                        <td
                          className="vet-table-check-col vet-table-sticky-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleRow(key)}
                            aria-label="Vybrat řádek"
                          />
                        </td>
                      )}
                      {visibleColumns.map((col, idx) => {
                        const isFirst = idx === 0;
                        const stickyClass = isFirst
                          ? selectable
                            ? 'vet-table-sticky-1 vet-table-sticky-edge'
                            : 'vet-table-sticky-0 vet-table-sticky-edge'
                          : '';
                        return (
                          <td
                            key={col.key}
                            className={`${col.numeric ? 'tabular-nums' : ''} ${stickyClass}`.trim()}
                            style={{ textAlign: 'left' }}
                          >
                            {col.render(row)}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {paginated && (
            <div className="vet-table-footer">
              <label className="vet-table-footer-group">
                <select
                  className="vet-table-page-select"
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  aria-label="Řádků na stránku"
                >
                  <option value={10}>10</option>
                  <option value={20}>20</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                </select>
                <span>Řádků na stránku</span>
              </label>

              <span className="tabular-nums">
                {sortedRows.length === 0
                  ? '0 z 0'
                  : `${(safePage - 1) * pageSize + 1}–${Math.min(
                      safePage * pageSize,
                      sortedRows.length
                    )} z ${sortedRows.length}`}
              </span>

              <div className="vet-table-footer-group">
                <span className="tabular-nums">
                  Stránka {safePage} z {totalPages}
                </span>
                <button
                  type="button"
                  className="vet-table-page-btn"
                  disabled={safePage <= 1}
                  aria-label="Předchozí stránka"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft size={15} />
                </button>
                <button
                  type="button"
                  className="vet-table-page-btn"
                  disabled={safePage >= totalPages}
                  aria-label="Další stránka"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  <ChevronRight size={15} />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {selectable &&
        selectedKeys.size > 0 &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="vet-bulk-floating-bar" role="region" aria-label="Hromadné akce">
            <span className="vet-bulk-count tabular-nums">
              {selectedKeys.size}/{rows.length}
            </span>
            <button
              type="button"
              className="vet-bulk-link"
              onClick={() => setSelectedKeys(new Set(rows.map((r) => rowKey(r))))}
            >
              Vybrat vše ({rows.length})
            </button>
            <span className="vet-rt-sep" />
            {bulkActions?.map((act) => (
              <button
                key={act.id}
                type="button"
                className={`vet-bulk-btn ${act.danger ? 'vet-bulk-btn-danger' : ''}`}
                onClick={() => act.onClick(selectedRows, () => setSelectedKeys(new Set()))}
              >
                {act.label}
              </button>
            ))}
            <button
              type="button"
              className="vet-bulk-clear"
              aria-label="Zrušit výběr"
              title="Zrušit výběr"
              onClick={() => setSelectedKeys(new Set())}
            >
              <X size={15} />
            </button>
          </div>,
          document.body
        )}

      {customizableColumnsKey && (
        <SlideoutDrawer
          open={columnsDrawerOpen}
          title="Viditelné sloupce tabulky"
          width={480}
          onClose={() => setColumnsDrawerOpen(false)}
          footer={
            <>
              <button
                type="button"
                className="vet-btn vet-btn-tertiary"
                onClick={resetColumnPrefs}
              >
                Obnovit výchozí
              </button>
              <button
                type="button"
                className="vet-btn vet-btn-tertiary"
                onClick={() => setColumnsDrawerOpen(false)}
              >
                Zrušit
              </button>
              <button
                type="button"
                className="vet-btn vet-btn-primary"
                onClick={saveColumnPrefs}
              >
                Uložit
              </button>
            </>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
              Zvolte sloupce a upravte jejich pořadí v tabulce.
            </div>
            {draftPrefs.order.map((key, idx) => {
              const col = colMap.get(key);
              if (!col) return null;
              const isVisible = col.locked || !draftPrefs.hidden.includes(key);
              return (
                <div
                  key={key}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    padding: '10px 12px',
                    borderRadius: 10,
                    border: '1px solid var(--vet-border)',
                    background: 'var(--vet-surface)',
                  }}
                >
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      cursor: col.locked ? 'default' : 'pointer',
                      flex: 1,
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={isVisible}
                      disabled={col.locked}
                      onChange={() => toggleDraftColHidden(key)}
                    />
                    <span style={{ fontWeight: 500, fontSize: 14 }}>{col.header}</span>
                    {col.locked && <span className="vet-badge vet-badge-neutral">Výchozí</span>}
                  </label>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button
                      type="button"
                      className="vet-rt-tool-btn"
                      disabled={idx === 0}
                      title="Posunout nahoru"
                      onClick={() => moveDraftCol(key, -1)}
                    >
                      <ArrowUp size={14} />
                    </button>
                    <button
                      type="button"
                      className="vet-rt-tool-btn"
                      disabled={idx === draftPrefs.order.length - 1}
                      title="Posunout dolů"
                      onClick={() => moveDraftCol(key, 1)}
                    >
                      <ArrowDown size={14} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </SlideoutDrawer>
      )}
    </div>
  );
}

export const QrCodeSvg: React.FC<{ value: string; size?: number }> = ({
  value,
  size = 128,
}) => {
  const [svgMarkup, setSvgMarkup] = useState<string>('');

  useEffect(() => {
    let active = true;
    QRCode.toString(value, { type: 'svg', margin: 1, width: size })
      .then((svg) => {
        if (active) setSvgMarkup(svg);
      })
      .catch(() => {
        if (active) setSvgMarkup('');
      });
    return () => {
      active = false;
    };
  }, [value, size]);

  return (
    <div
      style={{
        width: size,
        height: size,
        background: '#FFFFFF',
        padding: 4,
        borderRadius: 10,
        border: '1px solid var(--vet-border)',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
      dangerouslySetInnerHTML={{ __html: svgMarkup }}
      aria-label={`QR kód: ${value}`}
    />
  );
};

export const Modal: React.FC<{
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}> = ({ open, title, onClose, children }) => {
  if (!open) return null;
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'var(--vet-backdrop)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
        zIndex: 1000,
      }}
    >
      <div
        className="vet-card"
        style={{
          width: '100%',
          maxWidth: 640,
          maxHeight: '90vh',
          overflowY: 'auto',
          boxShadow: 'var(--vet-shadow-md)',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 20,
          }}
        >
          <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 600 }}>{title}</h2>
          <button
            type="button"
            className="vet-btn vet-btn-ghost vet-btn-sm"
            onClick={onClose}
            aria-label="Zavřít"
          >
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
};

const DRAWER_WIDTH_STORAGE_KEY = 'vet360_drawer_width';

function clampDrawerWidth(raw: number, minWidth: number, maxWidth: number): number {
  const viewportCap =
    typeof window !== 'undefined' ? Math.max(minWidth, window.innerWidth - 48) : maxWidth;
  return Math.round(Math.min(Math.max(raw, minWidth), Math.min(maxWidth, viewportCap)));
}

const openDrawerStack: number[] = [];
let drawerStackSeq = 0;

export const SlideoutDrawer: React.FC<{
  open: boolean;
  eyebrow?: string;
  title: string;
  subtitle?: string;
  onClose: () => void;
  footer?: React.ReactNode;
  width?: number;
  minWidth?: number;
  maxWidth?: number;
  resizable?: boolean;
  children: React.ReactNode;
}> = ({
  open,
  eyebrow,
  title,
  subtitle,
  onClose,
  footer,
  width = 480,
  minWidth = 420,
  maxWidth = 1280,
  resizable = true,
  children,
}) => {
  const [panelWidth, setPanelWidth] = useState<number>(() => {
    if (typeof window !== 'undefined' && resizable) {
      try {
        const saved = Number(window.localStorage.getItem(DRAWER_WIDTH_STORAGE_KEY));
        if (Number.isFinite(saved) && saved >= minWidth) {
          return clampDrawerWidth(saved, minWidth, maxWidth);
        }
      } catch {
        // ignore storage error
      }
    }
    return clampDrawerWidth(width, minWidth, maxWidth);
  });
  const [resizing, setResizing] = useState(false);
  const [stackEntry, setStackEntry] = useState<{ id: number; zIndex: number } | null>(null);
  const stackIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (!open) {
      if (stackIdRef.current !== null) {
        const idx = openDrawerStack.indexOf(stackIdRef.current);
        if (idx !== -1) openDrawerStack.splice(idx, 1);
        stackIdRef.current = null;
      }
      setStackEntry(null);
      return;
    }
    const id = ++drawerStackSeq;
    stackIdRef.current = id;
    openDrawerStack.push(id);
    // Keep nested drawers cleanly stacked above each other and safely below popovers (z >= 2200)
    const zIndex = 1000 + openDrawerStack.length * 10;
    setStackEntry({ id, zIndex });
    return () => {
      const idx = openDrawerStack.indexOf(id);
      if (idx !== -1) openDrawerStack.splice(idx, 1);
      if (stackIdRef.current === id) stackIdRef.current = null;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (
          stackIdRef.current !== null &&
          openDrawerStack[openDrawerStack.length - 1] !== stackIdRef.current
        ) {
          return;
        }
        if (
          document.querySelector(
            '.vet-popover-menu, .vet-datepicker-popover, .vet-slash-menu, .vet-photo-lightbox'
          )
        ) {
          return;
        }
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    setPanelWidth((prev) => clampDrawerWidth(prev || width, minWidth, maxWidth));
  }, [open, width, minWidth, maxWidth]);

  const startResize = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!resizable) return;
      e.preventDefault();
      e.stopPropagation();
      setResizing(true);
      const prevCursor = document.body.style.cursor;
      const prevSelect = document.body.style.userSelect;
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
      let latest = panelWidth;

      const handleMove = (ev: PointerEvent) => {
        latest = clampDrawerWidth(window.innerWidth - ev.clientX, minWidth, maxWidth);
        setPanelWidth(latest);
      };
      const handleUp = () => {
        window.removeEventListener('pointermove', handleMove);
        window.removeEventListener('pointerup', handleUp);
        window.removeEventListener('pointercancel', handleUp);
        document.body.style.cursor = prevCursor;
        document.body.style.userSelect = prevSelect;
        setResizing(false);
        try {
          window.localStorage.setItem(DRAWER_WIDTH_STORAGE_KEY, String(latest));
        } catch {
          // ignore
        }
      };

      window.addEventListener('pointermove', handleMove);
      window.addEventListener('pointerup', handleUp);
      window.addEventListener('pointercancel', handleUp);
    },
    [maxWidth, minWidth, panelWidth, resizable]
  );

  const resetWidth = useCallback(() => {
    if (!resizable) return;
    const next = clampDrawerWidth(width, minWidth, maxWidth);
    setPanelWidth(next);
    try {
      window.localStorage.removeItem(DRAWER_WIDTH_STORAGE_KEY);
    } catch {
      // ignore
    }
  }, [maxWidth, minWidth, resizable, width]);

  if (!open) return null;
  const drawerContent = (
    <div
      className="vet-drawer-backdrop"
      role="dialog"
      aria-modal="true"
      style={stackEntry ? { zIndex: stackEntry.zIndex } : undefined}
    >
      <div
        className="vet-drawer-panel"
        style={{ width: `min(100vw, ${panelWidth}px)` }}
      >
        {resizable && (
          <div
            className={`vet-drawer-resize-handle ${
              resizing ? 'vet-drawer-resize-handle-active' : ''
            }`}
            role="separator"
            aria-orientation="vertical"
            aria-label="Změnit šířku panelu tažením myší (dvojklik vrátí výchozí)"
            title="Táhnout myší pro změnu šířky (dvojklik pro výchozí)"
            onPointerDown={startResize}
            onDoubleClick={resetWidth}
          />
        )}
        <div className="vet-drawer-sheet-handle" aria-hidden="true">
          <span />
        </div>
        <div className="vet-drawer-header">
          <div style={{ minWidth: 0 }}>
            {eyebrow && (
              <div
                style={{
                  fontSize: 11.5,
                  fontWeight: 600,
                  letterSpacing: '0.04em',
                  textTransform: 'uppercase',
                  color: 'var(--vet-iris)',
                  lineHeight: 1.2,
                  marginBottom: 2,
                }}
              >
                {eyebrow}
              </div>
            )}
            <h2
              style={{
                margin: 0,
                fontSize: 20,
                fontWeight: 600,
                lineHeight: 1.25,
                color: 'var(--vet-text)',
              }}
            >
              {title}
            </h2>
            {subtitle && (
              <div
                style={{
                  marginTop: 2,
                  fontSize: 13,
                  lineHeight: 1.35,
                  color: 'var(--vet-text-muted)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {subtitle}
              </div>
            )}
          </div>
          <button
            type="button"
            className="vet-drawer-close"
            onClick={onClose}
            aria-label="Zavřít panel (ESC)"
            title="Zavřít (ESC)"
          >
            <X size={20} strokeWidth={1.75} />
          </button>
        </div>

        <div className="vet-drawer-body">{children}</div>

        {footer && <div className="vet-drawer-footer">{footer}</div>}
      </div>
    </div>
  );
  return typeof document !== 'undefined' ? createPortal(drawerContent, document.body) : drawerContent;
};

export type VetTheme = 'brevo' | 'stripe';

export const ThemeSwitcher: React.FC<{
  theme: VetTheme;
  onChange: (theme: VetTheme) => void;
}> = ({ theme, onChange }) => (
  <div
    style={{
      display: 'inline-flex',
      gap: 2,
      background: 'var(--vet-surface-muted)',
      padding: 3,
      borderRadius: 12,
      border: '1px solid var(--vet-border-subtle)',
    }}
  >
    <button
      type="button"
      onClick={() => onChange('brevo')}
      style={{
        height: 28,
        padding: '0 10px',
        borderRadius: 9,
        border: 'none',
        fontSize: 12.5,
        fontWeight: theme === 'brevo' ? 600 : 500,
        fontFamily: 'inherit',
        cursor: 'pointer',
        background: theme === 'brevo' ? '#ffffff' : 'transparent',
        color: theme === 'brevo' ? 'var(--vet-text)' : 'var(--vet-text-muted)',
        boxShadow: theme === 'brevo' ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
      }}
    >
      Vzdušný
    </button>
    <button
      type="button"
      onClick={() => onChange('stripe')}
      style={{
        height: 28,
        padding: '0 10px',
        borderRadius: 9,
        border: 'none',
        fontSize: 12.5,
        fontWeight: theme === 'stripe' ? 600 : 500,
        fontFamily: 'inherit',
        cursor: 'pointer',
        background: theme === 'stripe' ? '#ffffff' : 'transparent',
        color: theme === 'stripe' ? 'var(--vet-text)' : 'var(--vet-text-muted)',
        boxShadow: theme === 'stripe' ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
      }}
    >
      Kompaktní
    </button>
  </div>
);

export const OfflineStatusBar: React.FC<{
  online: boolean;
  pendingCount: number;
  onSync?: () => void;
}> = ({ online, pendingCount, onSync }) => {
  if (online && pendingCount === 0) {
    return (
      <span className="vet-badge vet-badge-success">
        <span
          style={{
            width: 7,
            height: 7,
            borderRadius: 999,
            background: 'var(--vet-success)',
          }}
        />
        Online · vše synchronizováno
      </span>
    );
  }
  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
      <span className={`vet-badge ${online ? 'vet-badge-warning' : 'vet-badge-danger'}`}>
        {online
          ? `Čeká na odeslání: ${pendingCount}`
          : `Offline režim · fronta: ${pendingCount}`}
      </span>
      {online && pendingCount > 0 && onSync && (
        <button
          type="button"
          className="vet-btn vet-btn-secondary vet-btn-sm"
          onClick={onSync}
        >
          Synchronizovat
        </button>
      )}
    </div>
  );
};

export const ViewModeSwitcher: React.FC<{
  mode: 'cards' | 'list';
  onChange: (mode: 'cards' | 'list') => void;
}> = ({ mode, onChange }) => (
  <div className="vet-view-switcher" role="group" aria-label="Přepínač zobrazení">
    <button
      type="button"
      className={`vet-view-switcher-btn ${mode === 'cards' ? 'vet-view-switcher-btn-active' : ''}`}
      onClick={() => onChange('cards')}
      aria-pressed={mode === 'cards'}
    >
      <LayoutGrid size={14} />
      <span>Karty</span>
    </button>
    <button
      type="button"
      className={`vet-view-switcher-btn ${mode === 'list' ? 'vet-view-switcher-btn-active' : ''}`}
      onClick={() => onChange('list')}
      aria-pressed={mode === 'list'}
    >
      <List size={14} />
      <span>Seznam</span>
    </button>
  </div>
);

export interface KanbanStageColumn {
  id: string;
  title: string;
  dotColor?: string;
  summaryLabel?: string;
  summaryValue?: string;
}

export interface KanbanCardAction<T> {
  id: string;
  label: string;
  danger?: boolean;
  onClick: (item: T) => void;
}

export function BrevoKanbanBoard<T>({
  columns,
  items,
  itemKey,
  getColumnId,
  onCardClick,
  renderCardTitle,
  renderCardMeta,
  cardActionLabel = 'Vybrat akci',
  getCardActions,
  onMoveItem,
  emptyColumnText = 'Žádné položky',
}: {
  columns: KanbanStageColumn[];
  items: T[];
  itemKey: (item: T) => string;
  getColumnId: (item: T) => string;
  onCardClick?: (item: T) => void;
  renderCardTitle: (item: T) => React.ReactNode;
  renderCardMeta?: (item: T) => React.ReactNode;
  cardActionLabel?: string;
  getCardActions?: (item: T) => KanbanCardAction<T>[];
  onMoveItem?: (item: T, targetColumnId: string) => void;
  emptyColumnText?: string;
}) {
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverColId, setDragOverColId] = useState<string | null>(null);
  const [openMenu, setOpenMenu] = useState<{
    key: string;
    item: T;
    top: number;
    left: number;
  } | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openMenu) return;
    const handleDown = (e: MouseEvent) => {
      if (menuRef.current?.contains(e.target as Node)) return;
      setOpenMenu(null);
    };
    document.addEventListener('mousedown', handleDown);
    return () => document.removeEventListener('mousedown', handleDown);
  }, [openMenu]);

  return (
    <div className="vet-kanban-board">
      <div className="vet-kanban-track">
        {columns.map((col) => {
          const colItems = items.filter((it) => getColumnId(it) === col.id);
          const isDropTarget = dragOverColId === col.id;
          return (
            <div
              key={col.id}
              className={`vet-kanban-col ${isDropTarget ? 'vet-kanban-col-drop' : ''}`}
              onDragOver={(e) => {
                if (!onMoveItem) return;
                e.preventDefault();
                if (dragOverColId !== col.id) setDragOverColId(col.id);
              }}
              onDragLeave={() => {
                if (dragOverColId === col.id) setDragOverColId(null);
              }}
              onDrop={(e) => {
                if (!onMoveItem || !draggedId) return;
                e.preventDefault();
                setDragOverColId(null);
                const found = items.find((it) => itemKey(it) === draggedId);
                setDraggedId(null);
                if (found && getColumnId(found) !== col.id) {
                  onMoveItem(found, col.id);
                }
              }}
            >
              <div className="vet-kanban-col-header">
                <div className="vet-kanban-col-row">
                  <span className="vet-kanban-col-title-wrap">
                    <span
                      className="vet-kanban-dot"
                      style={{ background: col.dotColor ?? '#a3a3a3' }}
                    />
                    <span className="vet-kanban-col-title">{col.title}</span>
                  </span>
                  <span className="vet-kanban-col-count tabular-nums">{colItems.length}</span>
                </div>
                {col.summaryLabel && (
                  <div className="vet-kanban-col-sub">
                    <span>{col.summaryLabel}</span>
                    <span className="tabular-nums">{col.summaryValue ?? ''}</span>
                  </div>
                )}
              </div>

              <div className="vet-kanban-cards">
                {colItems.length === 0 ? (
                  <div className="vet-kanban-empty">{emptyColumnText}</div>
                ) : (
                  colItems.map((item) => {
                    const key = itemKey(item);
                    const actions = getCardActions ? getCardActions(item) : [];
                    return (
                      <div
                        key={key}
                        className="vet-kanban-card"
                        draggable={Boolean(onMoveItem)}
                        onDragStart={() => setDraggedId(key)}
                        onDragEnd={() => {
                          setDraggedId(null);
                          setDragOverColId(null);
                        }}
                      >
                        <div
                          className="vet-kanban-card-body"
                          onClick={onCardClick ? () => onCardClick(item) : undefined}
                          style={{ cursor: onCardClick ? 'pointer' : 'default' }}
                        >
                          <div className="vet-kanban-card-title">{renderCardTitle(item)}</div>
                          {renderCardMeta && (
                            <div className="vet-kanban-card-meta">{renderCardMeta(item)}</div>
                          )}
                        </div>
                        {actions.length > 0 && (
                          <button
                            type="button"
                            className="vet-kanban-card-footer"
                            onClick={(e) => {
                              e.stopPropagation();
                              const rect = (
                                e.currentTarget as HTMLButtonElement
                              ).getBoundingClientRect();
                              setOpenMenu((prev) =>
                                prev?.key === key
                                  ? null
                                  : {
                                      key,
                                      item,
                                      top: Math.min(rect.bottom + 4, window.innerHeight - 180),
                                      left: Math.min(rect.left, window.innerWidth - 210),
                                    }
                              );
                            }}
                          >
                            {cardActionLabel}
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>

      {openMenu &&
        getCardActions &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            className="vet-popover-menu"
            role="menu"
            style={{
              position: 'fixed',
              top: openMenu.top,
              left: openMenu.left,
              width: 200,
              zIndex: 4200,
            }}
          >
            <div className="vet-popover-list">
              {getCardActions(openMenu.item).map((act) => (
                <button
                  key={act.id}
                  type="button"
                  role="menuitem"
                  className="vet-popover-option"
                  style={act.danger ? { color: 'var(--vet-danger)' } : undefined}
                  onClick={() => {
                    const target = openMenu.item;
                    setOpenMenu(null);
                    act.onClick(target);
                  }}
                >
                  <span className="vet-popover-option-text">{act.label}</span>
                </button>
              ))}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
