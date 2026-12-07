import React, { useState } from 'react';
import { LogOut, PanelLeftClose, PanelLeftOpen, RefreshCw, Stethoscope } from 'lucide-react';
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
  icon?: React.ReactNode;
  section?: 'main' | 'bottom';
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
  forceCollapsed?: boolean;
  flushContent?: boolean;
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
  forceCollapsed = false,
  flushContent = false,
  children,
}) => {
  const [manualCollapsed, setManualCollapsed] = useState(false);
  const collapsed = forceCollapsed || manualCollapsed;

  const mainNav = navItems.filter((item) => item.section !== 'bottom');
  const bottomNav = navItems.filter((item) => item.section === 'bottom');
  const activeItem = navItems.find((i) => i.id === activeId);

  const renderNavBtn = (item: NavItem) => {
    const active = item.id === activeId;
    return (
      <button
        key={item.id}
        type="button"
        title={collapsed ? item.label : undefined}
        onClick={() => onNavigate(item.id)}
        className={`vet-nav-item ${active ? 'vet-nav-item-active' : ''}`}
        style={{
          justifyContent: collapsed ? 'center' : 'space-between',
          padding: collapsed ? '0' : '0 12px',
        }}
      >
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 11,
            minWidth: 0,
          }}
        >
          {item.icon && (
            <span
              style={{
                display: 'inline-flex',
                flexShrink: 0,
                color: active ? 'var(--vet-brand-green-dark)' : 'var(--vet-text)',
              }}
            >
              {item.icon}
            </span>
          )}
          {!collapsed && (
            <span
              style={{
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {item.label}
            </span>
          )}
        </span>
        {!collapsed && item.badge !== undefined && (
          <span
            className="vet-badge tabular-nums"
            style={{
              background: active ? '#ffffff' : 'var(--vet-sidebar-hover)',
              color: 'var(--vet-text)',
              fontSize: 12,
              padding: '2px 8px',
            }}
          >
            {item.badge}
          </span>
        )}
      </button>
    );
  };

  return (
    <div style={{ display: 'flex', minHeight: '100vh', background: 'var(--vet-bg)' }}>
      <aside
        className={`no-print vet-sidebar ${collapsed ? 'vet-sidebar-collapsed' : ''}`}
      >
        <div className="vet-sidebar-top">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <div
              style={{
                width: 32,
                height: 32,
                borderRadius: 10,
                background: 'var(--vet-brand-green)',
                color: '#ffffff',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Stethoscope size={17} strokeWidth={2} />
            </div>
            {!collapsed && (
              <div style={{ minWidth: 0 }}>
                <div
                  className="vet-heading"
                  style={{
                    fontWeight: 700,
                    fontSize: 16,
                    lineHeight: 1.15,
                    color: 'var(--vet-text)',
                  }}
                >
                  {appTitle}
                </div>
                <div
                  style={{
                    fontSize: 11.5,
                    color: 'var(--vet-brand-green-dark)',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {practiceName}
                </div>
              </div>
            )}
          </div>
          {!forceCollapsed && (
            <button
              type="button"
              onClick={() => setManualCollapsed((v) => !v)}
              aria-label={collapsed ? 'Rozbalit menu' : 'Sbalit menu'}
              title={collapsed ? 'Rozbalit menu' : 'Sbalit menu'}
              style={{
                width: 30,
                height: 30,
                borderRadius: 8,
                border: 'none',
                background: 'transparent',
                color: 'var(--vet-text-muted)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
            </button>
          )}
        </div>

        <nav
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
            flex: 1,
            paddingTop: 14,
            overflowY: 'auto',
          }}
        >
          {mainNav.map(renderNavBtn)}
        </nav>

        {bottomNav.length > 0 && (
          <>
            <div className="vet-sidebar-divider" />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {bottomNav.map(renderNavBtn)}
            </div>
          </>
        )}

        <div className="vet-sidebar-divider" />

        <div
          style={{
            padding: collapsed ? '6px 10px 18px' : '6px 14px 18px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: collapsed ? 'center' : 'space-between',
            gap: 8,
          }}
        >
          {!collapsed && (
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontSize: 13.5,
                  fontWeight: 600,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {userName}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--vet-text-muted)' }}>
                Aktivní relace
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={onLogout}
            title="Odhlásit se"
            aria-label="Odhlásit se"
            style={{
              width: 34,
              height: 34,
              borderRadius: 10,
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
            <LogOut size={16} strokeWidth={1.75} />
          </button>
        </div>
      </aside>

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <header
          className="no-print"
          style={{
            height: 56,
            background: 'var(--vet-surface)',
            borderBottom: '1px solid var(--vet-border)',
            padding: '0 32px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 16,
            position: 'sticky',
            top: 0,
            zIndex: 20,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14 }}>
            <span style={{ color: 'var(--vet-text-muted)' }}>{practiceName}</span>
            {activeItem && (
              <>
                <span style={{ color: 'var(--vet-border-strong)' }}>/</span>
                <span style={{ fontWeight: 600, color: 'var(--vet-text)' }}>
                  {activeItem.label}
                </span>
              </>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <OfflineStatusBar online={online} pendingCount={pendingCount} onSync={onSync} />
            <ThemeSwitcher theme={theme} onChange={onThemeChange} />
          </div>
        </header>

        <main
          style={
            flushContent
              ? {
                  padding: 0,
                  width: '100%',
                  margin: 0,
                }
              : {
                  padding: '32px 36px 48px',
                  maxWidth: 1360,
                  width: '100%',
                  margin: '0 auto',
                }
          }
        >
          {children}
        </main>
      </div>
    </div>
  );
};

export const MobileShell: React.FC<{
  title: string;
  subtitle?: string;
  navItems: NavItem[];
  activeId: string;
  onNavigate: (id: string) => void;
  online: boolean;
  pendingCount: number;
  onSync?: () => void;
  headerAction?: React.ReactNode;
  onLogout: () => void;
  children: React.ReactNode;
}> = ({
  title,
  subtitle,
  navItems,
  activeId,
  onNavigate,
  online,
  pendingCount,
  onSync,
  headerAction,
  onLogout,
  children,
}) => (
  <div
    className="vet-mobile-shell"
    style={{
      minHeight: '100vh',
      maxWidth: 540,
      margin: '0 auto',
      background: 'var(--vet-bg)',
      display: 'flex',
      flexDirection: 'column',
    }}
  >
    <header
      className="no-print"
      style={{
        position: 'sticky',
        top: 0,
        zIndex: 30,
        background: 'var(--vet-sidebar-bg)',
        borderBottom: '1px solid var(--vet-border)',
      }}
    >
      <div
        style={{
          minHeight: 56,
          padding: '10px 14px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <span
            style={{
              width: 30,
              height: 30,
              borderRadius: 9,
              background: 'var(--vet-brand-green)',
              color: '#ffffff',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Stethoscope size={16} strokeWidth={2} />
          </span>
          <div style={{ minWidth: 0 }}>
            <div
              className="vet-heading"
              style={{
                fontSize: 16,
                lineHeight: '20px',
                fontWeight: 600,
                color: 'var(--vet-text)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {title}
            </div>
            {subtitle && (
              <div
                style={{
                  fontSize: 12,
                  lineHeight: '16px',
                  color: 'var(--vet-text-muted)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {subtitle}
              </div>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          {headerAction}
          <button
            type="button"
            onClick={pendingCount > 0 && onSync ? onSync : undefined}
            disabled={!(pendingCount > 0 && onSync)}
            aria-label={online ? 'Stav připojení: Online' : 'Stav připojení: Offline'}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              height: 32,
              padding: '0 10px',
              borderRadius: 999,
              border: `1px solid ${online ? '#c7f9b8' : '#f5c26b'}`,
              background: online ? '#e8fedf' : '#fef3c7',
              color: online ? '#056b4c' : '#92400e',
              fontSize: 12.5,
              fontWeight: 600,
              fontFamily: 'inherit',
              cursor: pendingCount > 0 && onSync ? 'pointer' : 'default',
            }}
          >
            <span
              style={{
                width: 7,
                height: 7,
                borderRadius: '50%',
                background: online ? '#0b996f' : '#d97706',
                flexShrink: 0,
              }}
            />
            <span>{online ? 'Online' : 'Offline'}</span>
            {pendingCount > 0 && <span className="tabular-nums">· {pendingCount}</span>}
          </button>

          <button
            type="button"
            onClick={onLogout}
            aria-label="Odhlásit se"
            title="Odhlásit se"
            style={{
              width: 36,
              height: 36,
              borderRadius: 10,
              border: '1px solid var(--vet-border)',
              background: '#ffffff',
              color: 'var(--vet-text)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <LogOut size={16} strokeWidth={1.8} />
          </button>
        </div>
      </div>

      {pendingCount > 0 && (
        <div
          style={{
            background: '#efeefc',
            borderTop: '1px solid #dbd9f7',
            color: '#4539c4',
            padding: '6px 14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          <span>
            {online
              ? `Čeká ${pendingCount} ${pendingCount === 1 ? 'záznam' : pendingCount < 5 ? 'záznamy' : 'záznamů'} na odeslání`
              : `Offline fronta: ${pendingCount} čeká`}
          </span>
          {onSync && online && (
            <button
              type="button"
              onClick={onSync}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                height: 28,
                padding: '0 10px',
                borderRadius: 8,
                border: '1px solid #6358de',
                background: '#ffffff',
                color: '#4539c4',
                fontSize: 12.5,
                fontWeight: 600,
                fontFamily: 'inherit',
                cursor: 'pointer',
              }}
            >
              <RefreshCw size={13} />
              Synchronizovat ({pendingCount})
            </button>
          )}
        </div>
      )}
    </header>

    <main style={{ padding: '14px 14px 96px', display: 'flex', flexDirection: 'column', gap: 14, flex: 1 }}>
      {children}
    </main>

    <nav
      className="no-print vet-mobile-bottom-nav"
      style={{
        position: 'fixed',
        bottom: 0,
        left: '50%',
        transform: 'translateX(-50%)',
        width: '100%',
        maxWidth: 540,
        background: '#ffffff',
        borderTop: '1px solid var(--vet-border)',
        boxShadow: '0 -2px 12px rgba(27, 27, 27, 0.06)',
        display: 'grid',
        gridTemplateColumns: `repeat(${Math.max(1, navItems.length)}, minmax(0, 1fr))`,
        padding: '6px 6px max(8px, env(safe-area-inset-bottom))',
        gap: 4,
        zIndex: 35,
      }}
    >
      {navItems.map((item) => {
        const active = item.id === activeId;
        const hasBadge =
          item.badge !== undefined &&
          item.badge !== '' &&
          (typeof item.badge !== 'number' || item.badge > 0);
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onNavigate(item.id)}
            aria-current={active ? 'page' : undefined}
            style={{
              position: 'relative',
              minHeight: 50,
              border: 'none',
              borderRadius: 12,
              background: active ? '#efeefc' : 'transparent',
              color: active ? '#6358de' : '#696969',
              fontWeight: active ? 600 : 500,
              fontSize: 11.5,
              lineHeight: '14px',
              fontFamily: 'inherit',
              cursor: 'pointer',
              padding: '5px 2px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 3,
              minWidth: 0,
            }}
          >
            {item.icon}
            <span
              style={{
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                maxWidth: '100%',
              }}
            >
              {item.label}
            </span>
            {hasBadge && (
              <span
                className="tabular-nums"
                style={{
                  position: 'absolute',
                  top: 3,
                  right: 6,
                  minWidth: 17,
                  height: 17,
                  padding: '0 4px',
                  borderRadius: 999,
                  background: active ? '#6358de' : '#b51d37',
                  color: '#ffffff',
                  fontSize: 10.5,
                  fontWeight: 700,
                  lineHeight: '17px',
                  textAlign: 'center',
                }}
              >
                {item.badge}
              </span>
            )}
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
  const [email, setEmail] = useState(defaultEmail);
  const [password, setPassword] = useState(defaultPassword);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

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
        padding: 24,
        background: 'var(--vet-sidebar-bg)',
      }}
    >
      <Card
        style={{
          width: '100%',
          maxWidth: 440,
          padding: 36,
          boxShadow: 'var(--vet-shadow-md)',
          borderColor: 'var(--vet-sidebar-border)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 18 }}>
          <div
            style={{
              width: 40,
              height: 40,
              borderRadius: 12,
              background: 'var(--vet-brand-green)',
              color: '#ffffff',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Stethoscope size={20} strokeWidth={2} />
          </div>
          <span
            style={{
              fontSize: 13,
              fontWeight: 600,
              color: 'var(--vet-brand-green-dark)',
              background: 'var(--vet-sidebar-active)',
              padding: '4px 10px',
              borderRadius: 8,
            }}
          >
            Vet360 Cloud
          </span>
        </div>

        <h1
          style={{
            margin: '0 0 8px 0',
            fontSize: '1.65rem',
            fontWeight: 600,
            lineHeight: 1.25,
          }}
        >
          {title}
        </h1>
        <p style={{ margin: '0 0 24px 0', color: 'var(--vet-text-muted)', fontSize: 15 }}>
          {subtitle}
        </p>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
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
            <div className="vet-badge vet-badge-danger" style={{ borderRadius: 12, padding: '10px 14px', whiteSpace: 'normal' }}>
              {error}
            </div>
          )}
          <Button type="submit" disabled={loading} style={{ width: '100%', height: 44 }}>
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
  frameless?: boolean;
}> = ({ patient, ownerName, onPrint, frameless = false }) => {
  const inner = (
    <div style={{ display: 'flex', gap: 18, alignItems: 'center', flexWrap: 'wrap' }}>
      <QrCodeSvg value={patient.qrPayloadUrl} size={116} />
      <div style={{ flex: 1, minWidth: 200 }}>
        <div
          style={{
            fontSize: 12,
            fontWeight: 600,
            letterSpacing: '0.03em',
            color: 'var(--vet-brand-green-dark)',
          }}
        >
          KARTA PACIENTA · INTERNÍ UID
        </div>
        <div className="tabular-nums vet-heading" style={{ fontSize: 20, fontWeight: 700, marginTop: 2 }}>
          {patient.uid}
        </div>
        <div style={{ fontWeight: 600, marginTop: 4, fontSize: 15 }}>
          {patient.name} ({patient.speciesName})
        </div>
        {ownerName && (
          <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)', marginTop: 2 }}>
            Majitel / chovatel: {ownerName}
          </div>
        )}
        <div style={{ marginTop: 10, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <span
            className={`vet-badge ${
              patient.isFoodProducing ? 'vet-badge-warning' : 'vet-badge-neutral'
            }`}
          >
            {patient.isFoodProducing ? 'Potravinový pacient' : 'Nepotravinový'}
          </span>
          {patient.isGroup && (
            <span className="vet-badge vet-badge-info tabular-nums">
              Skupina: {patient.animalCount} ks
            </span>
          )}
        </div>
        {onPrint && (
          <div className="no-print" style={{ marginTop: 12 }}>
            <Button variant="secondary" size="sm" onClick={onPrint}>
              Vytisknout QR kartu
            </Button>
          </div>
        )}
      </div>
    </div>
  );

  if (frameless) {
    return (
      <div
        style={{
          background: 'var(--vet-sidebar-bg)',
          borderRadius: 12,
          padding: 14,
          border: '1px solid #d7f5ce',
        }}
      >
        {inner}
      </div>
    );
  }

  return <Card tone="mint">{inner}</Card>;
};
