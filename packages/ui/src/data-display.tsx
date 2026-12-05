import React, { useCallback, useEffect, useState } from 'react';
import { Inbox, X } from 'lucide-react';
import QRCode from 'qrcode';

export interface DataColumn<T> {
  key: string;
  header: string;
  numeric?: boolean;
  render: (row: T) => React.ReactNode;
}

export function DataTable<T>({
  rows,
  columns,
  rowKey,
  onRowClick,
  emptyText = 'Žádné záznamy k zobrazení.',
}: {
  rows: T[];
  columns: DataColumn<T>[];
  rowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  emptyText?: string;
}) {
  if (rows.length === 0) {
    return (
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
    );
  }

  return (
    <div className="vet-table-wrap">
      <table className="vet-table">
        <thead>
          <tr>
            {columns.map((col) => (
              <th
                key={col.key}
                style={{ textAlign: col.numeric ? 'right' : 'left' }}
              >
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={rowKey(row)}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              style={{ cursor: onRowClick ? 'pointer' : 'default' }}
            >
              {columns.map((col) => (
                <td
                  key={col.key}
                  className={col.numeric ? 'tabular-nums' : undefined}
                  style={{ textAlign: col.numeric ? 'right' : 'left' }}
                >
                  {col.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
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

export const SlideoutDrawer: React.FC<{
  open: boolean;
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
  title,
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

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (
          document.querySelector('.vet-popover-menu, .vet-datepicker-popover, .vet-slash-menu')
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
  return (
    <div className="vet-drawer-backdrop" role="dialog" aria-modal="true">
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
        <div className="vet-drawer-header">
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
