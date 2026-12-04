import React from 'react';
import type { Patient } from '@vet360/shared-domain';
import { Button, Card, Field, Input } from './components.js';
import {
  OfflineStatusBar,
  QrCodeSvg,
  ThemeSwitcher,
  type VetTheme,
} from './data-display.js';

export interface NavItem {
  id: string;
  label: string;
  badge?: string | number;
}

export const SidebarLayout: React.FC<{
  appTitle: string;
  practiceName: string;
  userName: string;
  navItems: NavItem[];
  activeId: string;
  onNavigate: (id: string) => void;
  theme: VetTheme;
  onThemeChange: (t: VetTheme) => void;
  online: boolean;
  pendingCount: number;
  onSync?: () => void;
  onLogout: () => void;
  children: React.ReactNode;
}> = ({
  appTitle,
  practiceName,
  userName,
  navItems,
  activeId,
  onNavigate,
  theme,
  onThemeChange,
  online,
  pendingCount,
  onSync,
  onLogout,
  children,
}) => (
  <div style={{ display: 'flex', minHeight: '100vh' }}>
    <aside
      className="no-print"
      style={{
        width: 248,
        flexShrink: 0,
        background: 'var(--vet-surface)',
        borderRight: '1px solid var(--vet-border)',
        padding: '18px 14px',
        display: 'flex',
        flexDirection: 'column',
        gap: 16,
      }}
    >
      <div>
        <div style={{ fontWeight: 800, fontSize: '1.15em', color: 'var(--vet-accent)' }}>
          {appTitle}
        </div>
        <div style={{ fontSize: '0.8em', color: 'var(--vet-text-muted)', marginTop: 2 }}>
          {practiceName}
        </div>
      </div>

      <nav style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 1 }}>
        {navItems.map((item) => {
          const active = item.id === activeId;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '10px 12px',
                borderRadius: 'var(--vet-radius-md)',
                border: 'none',
                background: active ? 'var(--vet-accent-soft)' : 'transparent',
                color: active ? 'var(--vet-accent)' : 'var(--vet-text)',
                fontWeight: active ? 700 : 500,
                fontFamily: 'inherit',
                fontSize: '0.93em',
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              <span>{item.label}</span>
              {item.badge !== undefined && (
                <span className="vet-badge vet-badge-neutral tabular-nums">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div style={{ borderTop: '1px solid var(--vet-border)', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontSize: '0.82em', fontWeight: 600 }}>{userName}</div>
        <Button variant="secondary" onClick={onLogout} style={{ height: 34 }}>
          Odhlásit se
        </Button>
      </div>
    </aside>

    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
      <header
        className="no-print"
        style={{
          background: 'var(--vet-surface)',
          borderBottom: '1px solid var(--vet-border)',
          padding: '10px 24px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <OfflineStatusBar online={online} pendingCount={pendingCount} onSync={onSync} />
        <ThemeSwitcher theme={theme} onChange={onThemeChange} />
      </header>
      <main style={{ padding: 24, maxWidth: 1320, width: '100%' }}>{children}</main>
    </div>
  </div>
);

export const MobileShell: React.FC<{
  title: string;
  navItems: NavItem[];
  activeId: string;
  onNavigate: (id: string) => void;
  online: boolean;
  pendingCount: number;
  onSync?: () => void;
  onLogout: () => void;
  children: React.ReactNode;
}> = ({
  title,
  navItems,
  activeId,
  onNavigate,
  online,
  pendingCount,
  onSync,
  onLogout,
  children,
}) => (
  <div style={{ minHeight: '100vh', paddingBottom: 76, maxWidth: 540, margin: '0 auto' }}>
    <header
      className="no-print"
      style={{
        position: 'sticky',
        top: 0,
        zIndex: 20,
        background: 'var(--vet-surface)',
        borderBottom: '1px solid var(--vet-border)',
        padding: '12px 16px',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <strong style={{ fontSize: '1.08em', color: 'var(--vet-accent)' }}>{title}</strong>
        <Button variant="ghost" onClick={onLogout} style={{ height: 34, padding: '0 10px' }}>
          Odhlásit
        </Button>
      </div>
      <OfflineStatusBar online={online} pendingCount={pendingCount} onSync={onSync} />
    </header>

    <main style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 14 }}>
      {children}
    </main>

    <nav
      className="no-print"
      style={{
        position: 'fixed',
        bottom: 0,
        left: '50%',
        transform: 'translateX(-50%)',
        width: '100%',
        maxWidth: 540,
        background: 'var(--vet-surface)',
        borderTop: '1px solid var(--vet-border-strong)',
        display: 'grid',
        gridTemplateColumns: `repeat(${Math.max(1, navItems.length)}, 1fr)`,
        zIndex: 30,
      }}
    >
      {navItems.map((item) => {
        const active = item.id === activeId;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onNavigate(item.id)}
            style={{
              minHeight: 58,
              border: 'none',
              background: active ? 'var(--vet-accent-soft)' : 'transparent',
              color: active ? 'var(--vet-accent)' : 'var(--vet-text-muted)',
              fontWeight: active ? 700 : 600,
              fontSize: '0.82em',
              fontFamily: 'inherit',
              cursor: 'pointer',
              padding: '6px 4px',
            }}
          >
            {item.label}
          </button>
        );
      })}
    </nav>
  </div>
);

export const LoginCard: React.FC<{
  title: string;
  subtitle: string;
  defaultEmail?: string;
  defaultPassword?: string;
  onLogin: (email: string, password: string) => Promise<void>;
}> = ({
  title,
  subtitle,
  defaultEmail = 'jana@vet360.cz',
  defaultPassword = 'vet360-demo',
  onLogin,
}) => {
  const [email, setEmail] = React.useState(defaultEmail);
  const [password, setPassword] = React.useState(defaultPassword);
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await onLogin(email, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Přihlášení se nezdařilo.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <Card style={{ width: '100%', maxWidth: 420 }}>
        <h1 style={{ margin: '0 0 6px 0', fontSize: '1.35em', color: 'var(--vet-accent)' }}>
          {title}
        </h1>
        <p style={{ margin: '0 0 18px 0', color: 'var(--vet-text-muted)', fontSize: '0.92em' }}>
          {subtitle}
        </p>
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <Field label="E-mail">
            <Input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </Field>
          <Field label="Heslo">
            <Input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </Field>
          {error && (
            <div className="vet-badge vet-badge-danger" style={{ borderRadius: 8, padding: 10 }}>
              {error}
            </div>
          )}
          <Button type="submit" disabled={loading}>
            {loading ? 'Přihlašuji…' : 'Přihlásit se'}
          </Button>
        </form>
      </Card>
    </div>
  );
};

export const PatientQrCard: React.FC<{
  patient: Patient;
  ownerName?: string;
  onPrint?: () => void;
}> = ({ patient, ownerName, onPrint }) => (
  <Card>
    <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
      <QrCodeSvg value={patient.qrPayloadUrl} size={116} />
      <div style={{ flex: 1, minWidth: 200 }}>
        <div style={{ fontSize: '0.78em', fontWeight: 700, color: 'var(--vet-text-muted)' }}>
          KARTA ZVÍŘETE · INTERNÍ UID
        </div>
        <div className="tabular-nums" style={{ fontSize: '1.2em', fontWeight: 800 }}>
          {patient.uid}
        </div>
        <div style={{ fontWeight: 700, marginTop: 4 }}>
          {patient.name} ({patient.speciesName})
        </div>
        {ownerName && (
          <div style={{ fontSize: '0.88em', color: 'var(--vet-text-muted)' }}>
            Majitel / chovatel: {ownerName}
          </div>
        )}
        <div style={{ marginTop: 6, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <span className={`vet-badge ${patient.isFoodProducing ? 'vet-badge-warning' : 'vet-badge-neutral'}`}>
            {patient.isFoodProducing ? 'Potravinové zvíře' : 'Nepotravinové'}
          </span>
          {patient.isGroup && (
            <span className="vet-badge vet-badge-info tabular-nums">
              Skupina: {patient.animalCount} ks
            </span>
          )}
        </div>
        {onPrint && (
          <div className="no-print" style={{ marginTop: 10 }}>
            <Button variant="secondary" onClick={onPrint} style={{ height: 34 }}>
              Vytisknout QR kartu
            </Button>
          </div>
        )}
      </div>
    </div>
  </Card>
);
