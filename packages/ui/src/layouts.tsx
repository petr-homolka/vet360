import React, { useState } from 'react';
import { LogOut, PanelLeftClose, PanelLeftOpen, RefreshCw } from 'lucide-react';

/** Originální minimalistický monogram Vetivo ("V" + životní křivka péče) */
export const VetivoLogoMark: React.FC<{ size?: number }> = ({ size = 34 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 40 40"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-label="Vetivo"
    style={{ display: 'block', flexShrink: 0 }}
  >
    <defs>
      <linearGradient id="vetivo-mark-bg" x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse">
        <stop offset="0%" style={{ stopColor: 'var(--vet-iris-grad-top, #776cf2)' }} />
        <stop offset="100%" style={{ stopColor: 'var(--vet-iris-hover, #4f43cc)' }} />
      </linearGradient>
    </defs>
    <rect width="40" height="40" rx="11" fill="url(#vetivo-mark-bg)" />
    <path
      d="M11.5 13.5L18.4 27.6C19.05 28.9 20.95 28.9 21.6 27.6L28.5 13.5"
      stroke="#FFFFFF"
      strokeWidth="3.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx="20" cy="12.5" r="2.7" style={{ fill: 'var(--vet-iris-soft, #E4E1FA)' }} />
  </svg>
);
import type { Patient } from '@vet360/shared-domain';
import { formatHttpFallbackError, resolveApiBaseUrl } from './apiClient.js';
import { Button, Card, Field, Input } from './components.js';
import {
  OfflineStatusBar,
  QrCodeSvg,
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
            <span className="vet-nav-item-icon">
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
              background: active ? '#ffffff' : 'var(--vet-iris-soft)',
              color: active ? 'var(--vet-iris)' : 'var(--vet-text-muted)',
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
        <div
          className="vet-sidebar-top"
          style={
            collapsed
              ? {
                  justifyContent: 'center',
                  paddingLeft: 0,
                  paddingRight: 0,
                  gap: 0,
                }
              : undefined
          }
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: collapsed ? 'center' : 'flex-start',
              gap: 10,
              minWidth: 0,
              width: collapsed ? '100%' : undefined,
            }}
          >
            <VetivoLogoMark size={34} />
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
  title?: string;
  subtitle?: string;
  navItems: NavItem[];
  activeId: string;
  onNavigate: (id: string) => void;
  primaryNavId?: string;
  online: boolean;
  pendingCount: number;
  onSync?: () => void;
  headerAction?: React.ReactNode;
  onLogout?: () => void;
  children: React.ReactNode;
}> = ({
  navItems,
  activeId,
  onNavigate,
  primaryNavId,
  online,
  pendingCount,
  onSync,
  children,
}) => (
  <div className="vet-mobile-viewport-bg">
    <div className="vet-mobile-shell">
      {(!online || pendingCount > 0) && (
        <div
          className="no-print"
          style={{
            position: 'sticky',
            top: 0,
            zIndex: 40,
            padding: '10px 14px 0',
          }}
        >
          <div
            style={{
              background: !online ? '#fef3c7' : '#efeefc',
              color: !online ? '#92400e' : '#4539c4',
              borderRadius: 16,
              padding: '8px 12px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              fontSize: 13,
              fontWeight: 600,
              boxShadow: '0 4px 14px rgba(27, 27, 27, 0.08)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  background: !online ? '#d97706' : '#6358de',
                  flexShrink: 0,
                }}
              />
              <span>
                {!online
                  ? `Offline režim${pendingCount > 0 ? ` · ${pendingCount} ve frontě` : ''}`
                  : `Čeká ${pendingCount} ${pendingCount === 1 ? 'záznam' : pendingCount < 5 ? 'záznamy' : 'záznamů'} na odeslání`}
              </span>
            </div>
            {onSync && online && pendingCount > 0 && (
              <button
                type="button"
                onClick={onSync}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  height: 28,
                  padding: '0 10px',
                  borderRadius: 10,
                  border: 'none',
                  background: '#ffffff',
                  color: '#4539c4',
                  fontSize: 12.5,
                  fontWeight: 600,
                  fontFamily: 'inherit',
                  cursor: 'pointer',
                  boxShadow: '0 1px 4px rgba(27,27,27,0.08)',
                }}
              >
                <RefreshCw size={12} />
                Odeslat ({pendingCount})
              </button>
            )}
          </div>
        </div>
      )}

      <main className="vet-mobile-main">{children}</main>

      <div className="no-print vet-mobile-dock-wrap">
        <nav
          className="vet-mobile-dock"
          aria-label="Hlavní navigace"
          style={{
            gridTemplateColumns: `repeat(${Math.max(1, navItems.length)}, minmax(0, 1fr))`,
          }}
        >
          {navItems.map((item) => {
            const active = item.id === activeId;
            const isPrimary = Boolean(primaryNavId && item.id === primaryNavId);
            const hasBadge =
              item.badge !== undefined &&
              item.badge !== '' &&
              (typeof item.badge !== 'number' || item.badge > 0);

            if (isPrimary) {
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  aria-current={active ? 'page' : undefined}
                  aria-label={item.label}
                  className={`vet-mobile-dock-btn vet-mobile-dock-primary ${
                    active ? 'vet-mobile-dock-primary-active' : ''
                  }`}
                >
                  <span className="vet-mobile-dock-primary-pill">{item.icon}</span>
                  <span className="vet-mobile-dock-label">{item.label}</span>
                </button>
              );
            }

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`vet-mobile-dock-btn ${active ? 'vet-mobile-dock-btn-active' : ''}`}
              >
                <span className="vet-mobile-dock-icon">
                  {item.icon}
                  {hasBadge && (
                    <span className="vet-mobile-dock-badge tabular-nums">{item.badge}</span>
                  )}
                </span>
                <span className="vet-mobile-dock-label">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  </div>
);

export const LoginCard: React.FC<{
  title: string;
  subtitle: string;
  defaultEmail?: string;
  defaultPassword?: string;
  demoMode?: boolean;
  onLogin: (email: string, password: string) => Promise<void>;
  onForgotPassword?: (email: string) => Promise<string | void>;
}> = ({
  title,
  subtitle,
  defaultEmail = 'jana@vet360.cz',
  defaultPassword = 'vet360-demo',
  demoMode,
  onLogin,
  onForgotPassword,
}) => {
  const isLocalDemo =
    demoMode ??
    (typeof window !== 'undefined' &&
      ['localhost', '127.0.0.1', '::1'].includes(window.location.hostname));
  const [email, setEmail] = useState(isLocalDemo ? defaultEmail : '');
  const [password, setPassword] = useState(isLocalDemo ? defaultPassword : '');
  const [resetToken, setResetToken] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    try {
      return new URLSearchParams(window.location.search).get('resetToken')?.trim() ?? '';
    } catch {
      return '';
    }
  });
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [forgotMode, setForgotMode] = useState(false);
  const [loading, setLoading] = useState(false);

  const clearResetTokenFromUrl = () => {
    setResetToken('');
    if (typeof window !== 'undefined') {
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete('resetToken');
        window.history.replaceState({}, '', url.toString());
      } catch {
        // ignore URL errors
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    setLoading(true);
    try {
      if (resetToken) {
        if (newPassword.length < 8) {
          throw new Error('Nové heslo musí mít alespoň 8 znaků.');
        }
        if (newPassword !== confirmNewPassword) {
          throw new Error('Zadaná hesla se neshodují.');
        }
        const res = await fetch(`${resolveApiBaseUrl()}/api/v1/auth/reset-password`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: resetToken, newPassword }),
        });
        const text = await res.text();
        let data: Record<string, unknown> | null = null;
        try {
          data = text ? (JSON.parse(text) as Record<string, unknown>) : null;
        } catch {
          data = null;
        }
        if (!res.ok) {
          throw new Error(
            data && typeof data.error === 'string' ? data.error : formatHttpFallbackError(res.status)
          );
        }
        clearResetTokenFromUrl();
        setNewPassword('');
        setConfirmNewPassword('');
        setForgotMode(false);
        setInfoMessage(
          data && typeof data.message === 'string'
            ? data.message
            : 'Heslo bylo úspěšně nastaveno. Nyní se můžete přihlásit.'
        );
      } else if (forgotMode) {
        if (onForgotPassword) {
          const customMsg = await onForgotPassword(email);
          setInfoMessage(
            customMsg ||
              'Pokud účet s tímto e-mailem existuje, poslali jsme Vám odkaz k obnovení hesla. Správce praxe může heslo změnit také v Nastavení → Uživatelé.'
          );
        } else {
          const res = await fetch(`${resolveApiBaseUrl()}/api/v1/auth/forgot-password`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email }),
          });
          const text = await res.text();
          let data: Record<string, unknown> | null = null;
          try {
            data = text ? (JSON.parse(text) as Record<string, unknown>) : null;
          } catch {
            data = null;
          }
          if (!res.ok) {
            throw new Error(
              data && typeof data.error === 'string' ? data.error : formatHttpFallbackError(res.status)
            );
          }
          setInfoMessage(
            data && typeof data.message === 'string'
              ? data.message
              : 'Pokud účet s tímto e-mailem existuje, poslali jsme Vám odkaz k obnovení hesla.'
          );
        }
      } else {
        await onLogin(email, password);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Operace se nezdařila.');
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
          <VetivoLogoMark size={40} />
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
            Vetivo Cloud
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
          {resetToken ? 'Nastavení nového hesla' : title}
        </h1>
        <p style={{ margin: '0 0 24px 0', color: 'var(--vet-text-muted)', fontSize: 15 }}>
          {resetToken
            ? 'Zvolte si nové heslo o délce alespoň 8 znaků.'
            : subtitle}
        </p>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {resetToken ? (
            <>
              <Field label="Nové heslo">
                <Input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Alespoň 8 znaků"
                  required
                />
              </Field>
              <Field label="Potvrzení nového hesla">
                <Input
                  type="password"
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  placeholder="Zadejte heslo znovu"
                  required
                />
              </Field>
            </>
          ) : (
            <>
              <Field label="E-mail">
                <Input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="vas@email.cz"
                  required
                />
              </Field>
              {!forgotMode && (
                <Field label="Heslo">
                  <Input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                </Field>
              )}
            </>
          )}
          {error && (
            <div className="vet-badge vet-badge-danger" style={{ borderRadius: 12, padding: '10px 14px', whiteSpace: 'normal', lineHeight: 1.45 }}>
              {error}
            </div>
          )}
          {infoMessage && (
            <div className="vet-badge vet-badge-success" style={{ borderRadius: 12, padding: '10px 14px', whiteSpace: 'normal', lineHeight: 1.45 }}>
              {infoMessage}
            </div>
          )}
          <Button type="submit" disabled={loading} style={{ width: '100%', height: 44 }}>
            {loading
              ? resetToken
                ? 'Ukládám heslo…'
                : forgotMode
                  ? 'Odesílám…'
                  : 'Přihlašuji…'
              : resetToken
                ? 'Uložit nové heslo'
                : forgotMode
                  ? 'Odeslat odkaz pro obnovení hesla'
                  : 'Přihlásit se'}
          </Button>
          <div style={{ textAlign: 'center', marginTop: 2 }}>
            <button
              type="button"
              onClick={() => {
                if (resetToken) {
                  clearResetTokenFromUrl();
                  setForgotMode(false);
                } else {
                  setForgotMode((v) => !v);
                }
                setError(null);
                setInfoMessage(null);
              }}
              style={{
                background: 'none',
                border: 'none',
                padding: '10px 16px',
                minHeight: 44,
                color: 'var(--vet-iris)',
                fontWeight: 600,
                fontSize: 15,
                cursor: 'pointer',
              }}
            >
              {resetToken || forgotMode ? '← Zpět na přihlášení' : 'Zapomněli jste heslo?'}
            </button>
          </div>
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
