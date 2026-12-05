import React from 'react';
import { Search } from 'lucide-react';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'tertiary';
export type ButtonSize = 'md' | 'sm';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'primary',
  size = 'md',
  className = '',
  children,
  ...rest
}) => (
  <button
    className={`vet-btn vet-btn-${variant} ${size === 'sm' ? 'vet-btn-sm' : ''} ${className}`.trim()}
    {...rest}
  >
    {children}
  </button>
);

export type CardTone = 'default' | 'cream' | 'mint';

export const Card: React.FC<
  React.HTMLAttributes<HTMLDivElement> & {
    title?: string;
    subtitle?: string;
    action?: React.ReactNode;
    tone?: CardTone;
  }
> = ({ title, subtitle, action, tone = 'default', className = '', children, ...rest }) => {
  const toneClass =
    tone === 'cream' ? 'vet-card-cream' : tone === 'mint' ? 'vet-card-mint' : '';
  return (
    <div className={`vet-card ${toneClass} ${className}`.trim()} {...rest}>
      {(title || subtitle || action) && (
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 16,
            marginBottom: 16,
          }}
        >
          <div>
            {title && (
              <h3
                style={{
                  margin: 0,
                  fontSize: '1.1rem',
                  fontWeight: 600,
                  lineHeight: 1.3,
                }}
              >
                {title}
              </h3>
            )}
            {subtitle && (
              <div
                style={{
                  marginTop: 4,
                  fontSize: 13.5,
                  color: 'var(--vet-text-muted)',
                }}
              >
                {subtitle}
              </div>
            )}
          </div>
          {action}
        </div>
      )}
      {children}
    </div>
  );
};

export type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

export const Badge: React.FC<{ tone?: BadgeTone; children: React.ReactNode }> = ({
  tone = 'neutral',
  children,
}) => <span className={`vet-badge vet-badge-${tone}`}>{children}</span>;

export const Field: React.FC<{
  label: string;
  required?: boolean;
  hint?: string;
  children: React.ReactNode;
}> = ({ label, required, hint, children }) => (
  <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
    <span style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--vet-text)', lineHeight: 1.3 }}>
      {label}
      {required && (
        <span style={{ color: 'var(--vet-danger)', marginLeft: 4 }} aria-hidden="true">
          *
        </span>
      )}
    </span>
    {children}
    {hint && (
      <span style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>{hint}</span>
    )}
  </label>
);

export const Input: React.FC<React.InputHTMLAttributes<HTMLInputElement>> = ({
  className = '',
  ...props
}) => <input className={`vet-input ${className}`.trim()} {...props} />;

export { AutocompleteInput, Select, Switch, type AutocompleteOption } from './controls.js';

export const Textarea: React.FC<React.TextareaHTMLAttributes<HTMLTextAreaElement>> = ({
  className = '',
  rows = 4,
  ...props
}) => <textarea rows={rows} className={`vet-textarea ${className}`.trim()} {...props} />;

export const PageHeader: React.FC<{
  title: string;
  subtitle?: string;
  count?: number;
  actions?: React.ReactNode;
}> = ({ title, subtitle, count, actions }) => (
  <div
    style={{
      display: 'flex',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: 20,
      flexWrap: 'wrap',
      marginBottom: 24,
    }}
  >
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <h1
          style={{
            margin: 0,
            fontSize: 'clamp(1.55rem, 2.2vw, 2rem)',
            fontWeight: 600,
            lineHeight: 1.25,
          }}
        >
          {title}
        </h1>
        {count !== undefined && (
          <span className="vet-badge vet-badge-neutral tabular-nums">{count}</span>
        )}
      </div>
      {subtitle && (
        <p
          style={{
            margin: '6px 0 0 0',
            fontSize: 14.5,
            color: 'var(--vet-text-muted)',
            maxWidth: 680,
          }}
        >
          {subtitle}
        </p>
      )}
    </div>
    {actions && (
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        {actions}
      </div>
    )}
  </div>
);

export const UnderlineTabs: React.FC<{
  tabs: Array<{ id: string; label: string; count?: number }>;
  activeId: string;
  onChange: (id: string) => void;
}> = ({ tabs, activeId, onChange }) => (
  <div className="vet-tabs" role="tablist">
    {tabs.map((tab) => {
      const active = tab.id === activeId;
      return (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={active}
          className={`vet-tab-btn ${active ? 'vet-tab-btn-active' : ''}`}
          onClick={() => onChange(tab.id)}
        >
          <span>{tab.label}</span>
          {tab.count !== undefined && (
            <span
              className={`vet-badge tabular-nums ${
                active ? 'vet-badge-info' : 'vet-badge-neutral'
              }`}
            >
              {tab.count}
            </span>
          )}
        </button>
      );
    })}
  </div>
);

export const TableToolbar: React.FC<{
  countText?: string;
  searchValue?: string;
  onSearchChange?: (v: string) => void;
  searchPlaceholder?: string;
  right?: React.ReactNode;
}> = ({
  countText,
  searchValue,
  onSearchChange,
  searchPlaceholder = 'Hledat…',
  right,
}) => (
  <div
    style={{
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 14,
      flexWrap: 'wrap',
      marginBottom: 16,
    }}
  >
    <div style={{ fontSize: 14, color: 'var(--vet-text-muted)', fontWeight: 500 }}>
      {countText}
    </div>
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
      {onSearchChange !== undefined && (
        <div className="vet-search-wrap">
          <span className="vet-search-icon">
            <Search size={16} strokeWidth={1.75} />
          </span>
          <input
            type="search"
            className="vet-input vet-search-input"
            value={searchValue ?? ''}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
          />
        </div>
      )}
      {right}
    </div>
  </div>
);

export const StatCard: React.FC<{
  label: string;
  value: React.ReactNode;
  hint?: string;
  icon?: React.ReactNode;
  onClick?: () => void;
}> = ({ label, value, hint, icon, onClick }) => (
  <div
    className={`vet-stat-card ${onClick ? 'vet-stat-card-clickable' : ''}`}
    onClick={onClick}
    role={onClick ? 'button' : undefined}
    tabIndex={onClick ? 0 : undefined}
    onKeyDown={
      onClick
        ? (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onClick();
            }
          }
        : undefined
    }
  >
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
      }}
    >
      <span style={{ fontSize: 13.5, fontWeight: 500, color: 'var(--vet-text-muted)' }}>
        {label}
      </span>
      {icon && (
        <span
          style={{
            width: 32,
            height: 32,
            borderRadius: 10,
            background: 'var(--vet-sidebar-bg)',
            border: '1px solid var(--vet-sidebar-border)',
            color: 'var(--vet-brand-green)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {icon}
        </span>
      )}
    </div>
    <div
      className="vet-heading tabular-nums"
      style={{ fontSize: '1.85rem', fontWeight: 600, lineHeight: 1.15 }}
    >
      {value}
    </div>
    {hint && (
      <div style={{ fontSize: 13, color: 'var(--vet-text-muted)' }}>{hint}</div>
    )}
  </div>
);
