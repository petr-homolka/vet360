import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Mic,
  MicOff,
  Search,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import { cleanDictatedCzechText, useDictationConfig } from './dictation.js';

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
  action?: React.ReactNode;
  children: React.ReactNode;
}> = ({ label, required, hint, action, children }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
        flexWrap: 'wrap',
      }}
    >
      <span
        style={{
          fontSize: 'var(--vet-font-size-base)',
          fontWeight: 600,
          color: 'var(--vet-text)',
          lineHeight: '24px',
        }}
      >
        {label}
        {required && (
          <span style={{ color: 'var(--vet-danger)', marginLeft: 4 }} aria-hidden="true">
            *
          </span>
        )}
      </span>
      {action}
    </div>
    {children}
    {hint && (
      <span style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>{hint}</span>
    )}
  </div>
);

export const Input: React.FC<React.InputHTMLAttributes<HTMLInputElement>> = ({
  className = '',
  ...props
}) => <input className={`vet-input ${className}`.trim()} {...props} />;

export { AutocompleteInput, Select, Switch, type AutocompleteOption } from './controls.js';

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  dictation?: boolean;
  fieldHint?: string;
}

const AI_MODE_STORAGE_KEY = 'vet360:dictation-use-ai';

export const Textarea: React.FC<TextareaProps> = ({
  className = '',
  style,
  rows = 4,
  value,
  defaultValue,
  onChange,
  disabled,
  dictation = true,
  fieldHint,
  ...props
}) => {
  const { aiEnabled, onAiPolish } = useDictationConfig();
  const [uncontrolledVal, setUncontrolledVal] = useState(() =>
    defaultValue !== undefined ? String(defaultValue) : ''
  );
  const [isRecording, setIsRecording] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [polishing, setPolishing] = useState(false);
  const [useAi, setUseAi] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(AI_MODE_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const recognitionRef = useRef<any>(null);
  const valueRef = useRef('');

  const currentVal = value !== undefined ? String(value) : uncontrolledVal;
  valueRef.current = currentVal;

  useEffect(() => {
    if (
      typeof document === 'undefined' ||
      document.documentElement.getAttribute('data-vet-mobile') !== 'true'
    ) {
      return;
    }
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(340, Math.max(84, el.scrollHeight))}px`;
  }, [currentVal]);

  const emitChange = (nextVal: string) => {
    if (value === undefined) setUncontrolledVal(nextVal);
    onChange?.({ target: { value: nextVal } } as React.ChangeEvent<HTMLTextAreaElement>);
  };

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore cleanup error
      }
    };
  }, []);

  const toggleAiMode = (nextAi: boolean) => {
    setUseAi(nextAi);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(AI_MODE_STORAGE_KEY, nextAi ? 'true' : 'false');
      } catch {
        // ignore
      }
    }
  };

  const handleToggleRecording = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (disabled) return;
    setNotice(null);

    if (isRecording) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setIsRecording(false);
      setInterimText('');
      return;
    }

    const SpeechRec =
      typeof window !== 'undefined'
        ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
        : null;

    if (!SpeechRec) {
      setNotice('Vestavěný prohlížeč nepodporuje hlasový přepis – použijte Win + H nebo Chrome / Edge.');
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = 'cs-CZ';
      rec.continuous = true;
      rec.interimResults = true;

      rec.onstart = () => {
        setIsRecording(true);
      };

      rec.onresult = (event: any) => {
        let finalChunk = '';
        let interimChunk = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const transcript = event.results[i][0]?.transcript ?? '';
          if (event.results[i].isFinal) {
            finalChunk += transcript;
          } else {
            interimChunk += transcript;
          }
        }
        setInterimText(interimChunk.trim());
        if (finalChunk.trim()) {
          const cleaned = cleanDictatedCzechText(finalChunk.trim());
          const prev = valueRef.current;
          const sep = prev && !/[\s\n]$/.test(prev) ? ' ' : '';
          emitChange(`${prev}${sep}${cleaned}`);
        }
      };

      rec.onerror = (event: any) => {
        setIsRecording(false);
        setInterimText('');
        const errCode = event?.error;
        if (errCode === 'not-allowed') {
          setNotice('Přístup k mikrofonu není v prohlížeči povolen.');
        } else if (errCode === 'audio-capture') {
          setNotice('Nebyl nalezen žádný připojený mikrofon.');
        } else if (errCode === 'no-speech') {
          setNotice('Nebyla zachycena žádná řeč.');
        } else if (errCode === 'network' || errCode === 'service-not-allowed') {
          setNotice(
            'Vestavěný prohlížeč nepodporuje hlasovou službu – použijte Win + H nebo Chrome / Edge.'
          );
        } else if (errCode && errCode !== 'aborted') {
          setNotice(`Diktování se zastavilo (${errCode}).`);
        }
      };

      rec.onend = () => {
        setIsRecording(false);
        setInterimText('');
      };

      recognitionRef.current = rec;
      rec.start();
    } catch {
      setNotice('Hlasový přepis není v tomto okně dostupný – použijte Win + H nebo Chrome / Edge.');
      setIsRecording(false);
    }
  };

  const handlePolish = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!currentVal.trim() || polishing) return;
    setNotice(null);

    if (aiEnabled && useAi && onAiPolish) {
      setPolishing(true);
      try {
        const res = await onAiPolish(currentVal, fieldHint);
        if (res.text) {
          emitChange(res.text);
        }
      } catch {
        emitChange(cleanDictatedCzechText(currentVal));
        setNotice('AI nedostupné – upraveno lokálně bez AI.');
      } finally {
        setPolishing(false);
      }
      return;
    }

    emitChange(cleanDictatedCzechText(currentVal));
  };

  if (!dictation) {
    return (
      <textarea
        ref={textareaRef}
        rows={rows}
        value={value}
        defaultValue={defaultValue}
        onChange={onChange}
        disabled={disabled}
        className={`vet-textarea ${className}`.trim()}
        style={style}
        {...props}
      />
    );
  }

  const hasText = currentVal.trim().length > 0;

  return (
    <div>
      <div className="vet-textarea-box">
        <textarea
          ref={textareaRef}
          rows={rows}
          value={currentVal}
          disabled={disabled}
          onChange={(e) => {
            if (value === undefined) setUncontrolledVal(e.target.value);
            onChange?.(e);
          }}
          className={`vet-textarea vet-textarea-inner ${
            hasText ? 'vet-textarea-inner-wide-actions' : ''
          } ${className}`.trim()}
          style={style}
          {...props}
        />

        <div className="vet-textarea-actions">
          {aiEnabled && hasText && (
            <button
              type="button"
              aria-pressed={useAi}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                toggleAiMode(!useAi);
              }}
              className="vet-icon-action-btn vet-icon-action-btn-ai"
              title={
                useAi
                  ? 'Režim s AI (kliknutím přepnete na Bez AI)'
                  : 'Režim bez AI (kliknutím přepnete na S AI)'
              }
            >
              AI
            </button>
          )}

          {hasText && (
            <button
              type="button"
              disabled={disabled || polishing}
              onClick={handlePolish}
              className="vet-icon-action-btn"
              aria-label={aiEnabled && useAi ? 'Uhladit s AI' : 'Upravit text'}
              title={
                aiEnabled && useAi
                  ? 'Uhladit text pomocí AI'
                  : 'Vyčistit interpunkci a formát bez AI'
              }
            >
              {aiEnabled && useAi ? <Sparkles size={15} /> : <Wand2 size={15} />}
            </button>
          )}

          <button
            type="button"
            disabled={disabled}
            onClick={handleToggleRecording}
            className={`vet-icon-action-btn ${isRecording ? 'vet-icon-action-btn-recording' : ''}`}
            aria-label={isRecording ? 'Zastavit diktování' : 'Diktovat hlasem'}
            title={isRecording ? 'Zastavit diktování' : 'Diktovat hlasem (cs-CZ)'}
          >
            {isRecording ? <MicOff size={15} /> : <Mic size={15} />}
          </button>
        </div>
      </div>

      {(interimText || notice) && (
        <div className="vet-textarea-feedback">
          <span>{interimText ? `Diktování: „${interimText}…“` : notice}</span>
          {notice && !interimText && (
            <button
              type="button"
              className="vet-icon-action-btn"
              style={{ width: 22, height: 22, flexShrink: 0 }}
              aria-label="Zavřít oznámení"
              onClick={() => setNotice(null)}
            >
              <X size={13} />
            </button>
          )}
        </div>
      )}
    </div>
  );
};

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
  trailing?: React.ReactNode;
}> = ({ tabs, activeId, onChange, trailing }) => {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const allBtnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const [scrollState, setScrollState] = useState({
    canLeft: false,
    canRight: false,
    hasOverflow: false,
  });
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuCoords, setMenuCoords] = useState({ top: 0, left: 0 });

  const updateScrollState = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const canLeft = el.scrollLeft > 3;
    const canRight = el.scrollLeft + el.clientWidth < el.scrollWidth - 3;
    const hasOverflow = el.scrollWidth > el.clientWidth + 4;
    setScrollState((prev) =>
      prev.canLeft === canLeft &&
      prev.canRight === canRight &&
      prev.hasOverflow === hasOverflow
        ? prev
        : { canLeft, canRight, hasOverflow }
    );
  }, []);

  useEffect(() => {
    updateScrollState();
    const el = scrollerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => updateScrollState());
    ro.observe(el);
    return () => ro.disconnect();
  }, [tabs, updateScrollState]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const activeBtn = el.querySelector<HTMLElement>('[aria-selected="true"]');
    activeBtn?.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
  }, [activeId, tabs.length]);

  useEffect(() => {
    if (!menuOpen) return;
    const handleDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (allBtnRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setMenuOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleDown);
    document.addEventListener('keydown', handleKey, true);
    return () => {
      document.removeEventListener('mousedown', handleDown);
      document.removeEventListener('keydown', handleKey, true);
    };
  }, [menuOpen]);

  const scrollByDelta = (delta: number) => {
    scrollerRef.current?.scrollBy({ left: delta, behavior: 'smooth' });
  };

  const toggleAllMenu = () => {
    if (menuOpen) {
      setMenuOpen(false);
      return;
    }
    const rect = allBtnRef.current?.getBoundingClientRect();
    if (rect) {
      const width = 230;
      const left = Math.min(Math.max(8, rect.right - width), window.innerWidth - width - 8);
      setMenuCoords({ top: rect.bottom + 6, left });
    }
    setMenuOpen(true);
  };

  const showAllPicker = scrollState.hasOverflow || tabs.length > 4;

  return (
    <div className="vet-tabs-wrap">
      {scrollState.canLeft && (
        <button
          type="button"
          className="vet-tabs-scroll-btn"
          aria-label="Posunout záložky doleva"
          onClick={() => scrollByDelta(-160)}
        >
          <ChevronLeft size={15} />
        </button>
      )}

      <div
        ref={scrollerRef}
        className="vet-tabs vet-tabs-scroller"
        role="tablist"
        onScroll={updateScrollState}
        onWheel={(e) => {
          const el = scrollerRef.current;
          if (!el || el.scrollWidth <= el.clientWidth) return;
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            el.scrollLeft += e.deltaY;
          }
        }}
      >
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

      {scrollState.canRight && (
        <button
          type="button"
          className="vet-tabs-scroll-btn"
          aria-label="Posunout záložky doprava"
          onClick={() => scrollByDelta(160)}
        >
          <ChevronRight size={15} />
        </button>
      )}

      {(showAllPicker || trailing) && (
        <div className="vet-tabs-pinned">
          {showAllPicker && (
            <button
              ref={allBtnRef}
              type="button"
              className="vet-tabs-all-btn"
              title="Zobrazit všechny záložky"
              aria-label="Zobrazit všechny záložky"
              aria-expanded={menuOpen}
              onClick={toggleAllMenu}
            >
              <ChevronDown size={14} />
            </button>
          )}
          {trailing}
        </div>
      )}

      {menuOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            className="vet-popover-menu"
            role="menu"
            style={{
              position: 'fixed',
              top: menuCoords.top,
              left: menuCoords.left,
              width: 230,
              zIndex: 4200,
            }}
          >
            <div className="vet-popover-list">
              {tabs.map((tab) => {
                const active = tab.id === activeId;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="menuitem"
                    className={`vet-popover-option ${
                      active ? 'vet-popover-option-selected' : ''
                    }`}
                    onClick={() => {
                      onChange(tab.id);
                      setMenuOpen(false);
                    }}
                  >
                    <span className="vet-popover-option-text">{tab.label}</span>
                    {active && <Check size={14} />}
                  </button>
                );
              })}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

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
