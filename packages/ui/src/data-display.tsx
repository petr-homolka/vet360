import React, { useEffect, useState } from 'react';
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
      onClick={onClose}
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
        onClick={(e) => e.stopPropagation()}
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

export const SlideoutDrawer: React.FC<{
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  footer?: React.ReactNode;
  width?: number;
  children: React.ReactNode;
}> = ({ open, title, subtitle, onClose, footer, width = 500, children }) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="vet-drawer-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div
        className="vet-drawer-panel"
        style={{ width: `min(100vw, ${width}px)` }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="vet-drawer-header">
          <div>
            <h2
              style={{
                margin: 0,
                fontSize: '1.3rem',
                fontWeight: 600,
                lineHeight: 1.25,
                color: 'var(--vet-text)',
              }}
            >
              {title}
            </h2>
            {subtitle && (
              <div style={{ marginTop: 4, fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
                {subtitle}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Zavřít panel"
            style={{
              width: 36,
              height: 36,
              borderRadius: 12,
              border: '1px solid var(--vet-sidebar-border)',
              background: '#ffffff',
              color: 'var(--vet-text)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <X size={18} strokeWidth={1.75} />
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
      border: '1px solid var(--vet-border)',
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
