import React from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'primary',
  className = '',
  children,
  ...rest
}) => (
  <button className={`vet-btn vet-btn-${variant} ${className}`.trim()} {...rest}>
    {children}
  </button>
);

export const Card: React.FC<
  React.HTMLAttributes<HTMLDivElement> & { title?: string; action?: React.ReactNode }
> = ({ title, action, className = '', children, ...rest }) => (
  <div className={`vet-card ${className}`.trim()} {...rest}>
    {(title || action) && (
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          marginBottom: 14,
        }}
      >
        {title && (
          <h3 style={{ margin: 0, fontSize: '1.05em', fontWeight: 700 }}>{title}</h3>
        )}
        {action}
      </div>
    )}
    {children}
  </div>
);

export type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

export const Badge: React.FC<{ tone?: BadgeTone; children: React.ReactNode }> = ({
  tone = 'neutral',
  children,
}) => <span className={`vet-badge vet-badge-${tone}`}>{children}</span>;

export const Field: React.FC<{
  label: string;
  hint?: string;
  children: React.ReactNode;
}> = ({ label, hint, children }) => (
  <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
    <span style={{ fontSize: '0.85em', fontWeight: 600, color: 'var(--vet-text-muted)' }}>
      {label}
    </span>
    {children}
    {hint && (
      <span style={{ fontSize: '0.78em', color: 'var(--vet-text-subtle)' }}>{hint}</span>
    )}
  </label>
);

export const Input: React.FC<React.InputHTMLAttributes<HTMLInputElement>> = ({
  className = '',
  ...props
}) => <input className={`vet-input ${className}`.trim()} {...props} />;

export const Select: React.FC<React.SelectHTMLAttributes<HTMLSelectElement>> = ({
  className = '',
  children,
  ...props
}) => (
  <select className={`vet-select ${className}`.trim()} {...props}>
    {children}
  </select>
);

export const Textarea: React.FC<React.TextareaHTMLAttributes<HTMLTextAreaElement>> = ({
  className = '',
  ...props
}) => <textarea className={`vet-textarea ${className}`.trim()} {...props} />;
