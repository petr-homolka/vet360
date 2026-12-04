import React, { useEffect, useState } from 'react';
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
      <div className="vet-card" style={{ textAlign: 'center', color: 'var(--vet-text-muted)' }}>
        {emptyText}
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
        borderRadius: 6,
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
        background: 'rgba(10, 37, 64, 0.45)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        zIndex: 1000,
      }}
      onClick={onClose}
    >
      <div
        className="vet-card"
        style={{ width: '100%', maxWidth: 680, maxHeight: '90vh', overflowY: 'auto' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 16,
          }}
        >
          <h2 style={{ margin: 0, fontSize: '1.15em' }}>{title}</h2>
          <button className="vet-btn vet-btn-ghost" onClick={onClose}>
            Zavřít
          </button>
        </div>
        {children}
      </div>
    </div>
  );
};

export type VetTheme = 'brevo' | 'stripe';

export const ThemeSwitcher: React.FC<{
  theme: VetTheme;
  onChange: (theme: VetTheme) => void;
}> = ({ theme, onChange }) => (
  <div style={{ display: 'inline-flex', gap: 4, background: 'var(--vet-surface-muted)', padding: 3, borderRadius: 8 }}>
    <button
      type="button"
      className={`vet-btn ${theme === 'brevo' ? 'vet-btn-primary' : 'vet-btn-ghost'}`}
      style={{ height: 30, padding: '0 10px', fontSize: '0.8em' }}
      onClick={() => onChange('brevo')}
    >
      Brevo (vzdušný)
    </button>
    <button
      type="button"
      className={`vet-btn ${theme === 'stripe' ? 'vet-btn-primary' : 'vet-btn-ghost'}`}
      style={{ height: 30, padding: '0 10px', fontSize: '0.8em' }}
      onClick={() => onChange('stripe')}
    >
      Stripe (kompaktní)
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
          className="vet-btn vet-btn-secondary"
          style={{ height: 28, padding: '0 10px', fontSize: '0.8em' }}
          onClick={onSync}
        >
          Synchronizovat
        </button>
      )}
    </div>
  );
};
