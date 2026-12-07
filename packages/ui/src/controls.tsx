import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, Check, ChevronDown, ChevronLeft, ChevronRight, Plus, Search, X } from 'lucide-react';
import { formatDateCz } from './labels.js';

interface ParsedOption {
  value: string;
  label: string;
  rightLabel?: string;
  disabled?: boolean;
}

export interface AutocompleteOption {
  value: string;
  label?: string;
  subtitle?: string;
  badge?: string;
  meta?: unknown;
}

function normalizeSearch(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function useCustomList(listKey?: string): [string[], (val: string) => void] {
  const storageKey = listKey ? `vet360:custom-list:${listKey}` : null;
  const [items, setItems] = useState<string[]>(() => {
    if (!storageKey || typeof window === 'undefined') return [];
    try {
      const raw = window.localStorage.getItem(storageKey);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });

  const addItem = (val: string) => {
    const trimmed = val.trim();
    if (!trimmed) return;
    setItems((prev) => {
      if (prev.some((p) => normalizeSearch(p) === normalizeSearch(trimmed))) return prev;
      const next = [trimmed, ...prev];
      if (storageKey && typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(storageKey, JSON.stringify(next));
        } catch {
          // ignore storage quota errors
        }
      }
      return next;
    });
  };

  return [items, addItem];
}

function collectOptions(children: React.ReactNode): ParsedOption[] {
  const result: ParsedOption[] = [];
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return;
    if (child.type === 'option') {
      const props = child.props as React.OptionHTMLAttributes<HTMLOptionElement>;
      const rawValue =
        props.value !== undefined ? String(props.value) : String(props.children ?? '');
      const label =
        typeof props.children === 'string' || typeof props.children === 'number'
          ? String(props.children)
          : React.Children.toArray(props.children)
              .map((c) => (typeof c === 'string' || typeof c === 'number' ? String(c) : ''))
              .join('');
      const rawRight = (props as Record<string, unknown>)['data-right'];
      result.push({
        value: rawValue,
        label,
        rightLabel: typeof rawRight === 'string' && rawRight.trim() ? rawRight.trim() : undefined,
        disabled: props.disabled,
      });
    } else if (child.type === React.Fragment) {
      result.push(...collectOptions((child.props as { children?: React.ReactNode }).children));
    }
  });
  return result;
}

function computePopoverCoords(
  triggerEl: HTMLElement,
  estimatedHeight: number,
  minWidth: number,
  matchTriggerWidth: boolean
): { top: number; left: number; width: number } {
  const rect = triggerEl.getBoundingClientRect();
  const margin = 8;
  const width = matchTriggerWidth ? Math.max(rect.width, minWidth) : minWidth;
  const spaceBelow = window.innerHeight - rect.bottom - margin;
  const openAbove = spaceBelow < estimatedHeight && rect.top > estimatedHeight;
  const top = openAbove
    ? Math.max(margin, rect.top - estimatedHeight - 6)
    : Math.min(window.innerHeight - estimatedHeight - margin, rect.bottom + 6);
  const left = Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin));
  return { top, left, width };
}

export interface SelectProps
  extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'children'> {
  children?: React.ReactNode;
  searchable?: boolean;
  searchPlaceholder?: string;
  clearable?: boolean;
  allowCreate?: boolean;
  listKey?: string;
  createLabel?: string;
  createActionLabel?: string;
  onCreateAction?: () => void;
  onCreateOption?: (val: string) => void;
}

export const Select: React.FC<SelectProps> = ({
  className = '',
  style,
  value,
  defaultValue,
  onChange,
  disabled,
  searchable,
  searchPlaceholder = 'Hledat…',
  clearable = false,
  allowCreate = false,
  listKey,
  createLabel = 'Přidat',
  createActionLabel,
  onCreateAction,
  onCreateOption,
  children,
  'aria-label': ariaLabel,
}) => {
  const staticOptions = useMemo(() => collectOptions(children), [children]);
  const [customItems, addCustomItem] = useCustomList(listKey);

  const currentValue =
    value !== undefined
      ? String(value)
      : defaultValue !== undefined
        ? String(defaultValue)
        : staticOptions[0]?.value ?? '';

  const options = useMemo(() => {
    const merged = [...staticOptions];
    const seen = new Set(staticOptions.map((o) => normalizeSearch(o.value)));
    for (const item of customItems) {
      if (!seen.has(normalizeSearch(item))) {
        seen.add(normalizeSearch(item));
        merged.push({ value: item, label: item });
      }
    }
    if (allowCreate && currentValue && !seen.has(normalizeSearch(currentValue))) {
      merged.push({ value: currentValue, label: currentValue });
    }
    return merged;
  }, [allowCreate, currentValue, customItems, staticOptions]);

  const isSearchable = searchable ?? options.length >= 7;

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [creatingInline, setCreatingInline] = useState(false);
  const [inlineDraft, setInlineDraft] = useState('');
  const [coords, setCoords] = useState({ top: 0, left: 0, width: 220 });
  const [highlightedIdx, setHighlightedIdx] = useState(-1);

  const highlightedIdxRef = useRef(-1);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const createInputRef = useRef<HTMLInputElement | null>(null);

  const filteredOptions = useMemo(() => {
    if (!isSearchable || !query.trim()) return options;
    const q = normalizeSearch(query.trim());
    return options.filter(
      (o) =>
        normalizeSearch(o.label).includes(q) ||
        (o.rightLabel ? normalizeSearch(o.rightLabel).includes(q) : false)
    );
  }, [isSearchable, options, query]);

  const selectedOption = options.find((o) => o.value === currentValue) ?? options[0];

  const hasExactMatch = useMemo(() => {
    const q = normalizeSearch(query.trim());
    if (!q) return true;
    return options.some((o) => normalizeSearch(o.label) === q || normalizeSearch(o.value) === q);
  }, [options, query]);

  const hasFooter = allowCreate || Boolean(onCreateAction);
  const isMobilePicker =
    typeof document !== 'undefined' &&
    (document.documentElement.getAttribute('data-vet-mobile') === 'true' ||
      window.innerWidth <= 640);

  const updateCoords = () => {
    if (!triggerRef.current || isMobilePicker) return;
    const count = Math.max(1, filteredOptions.length);
    const searchExtra = isSearchable ? 44 : 0;
    const footerExtra = hasFooter ? 46 : 0;
    const estHeight = Math.min(336, Math.max(96, count * 40 + 14 + searchExtra + footerExtra));
    setCoords(computePopoverCoords(triggerRef.current, estHeight, 220, true));
  };

  useEffect(() => {
    highlightedIdxRef.current = highlightedIdx;
  }, [highlightedIdx]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setCreatingInline(false);
      setInlineDraft('');
      return;
    }
    updateCoords();
    const selIdx = filteredOptions.findIndex((o) => o.value === currentValue);
    const startIdx = selIdx >= 0 ? selIdx : 0;
    setHighlightedIdx(startIdx);
    highlightedIdxRef.current = startIdx;

    if (isSearchable && !creatingInline && !isMobilePicker) {
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }

    const handleDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (creatingInline) {
          setCreatingInline(false);
          setInlineDraft('');
          return;
        }
        setOpen(false);
        triggerRef.current?.focus();
      } else if (creatingInline && document.activeElement === createInputRef.current) {
        return;
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightedIdx((prev) => {
          const next = Math.min(filteredOptions.length - 1, prev + 1);
          highlightedIdxRef.current = next;
          return next;
        });
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightedIdx((prev) => {
          const next = Math.max(0, prev - 1);
          highlightedIdxRef.current = next;
          return next;
        });
      } else if (e.key === 'Enter' && highlightedIdxRef.current >= 0) {
        const opt = filteredOptions[highlightedIdxRef.current];
        if (opt && !opt.disabled) {
          e.preventDefault();
          onChange?.({ target: { value: opt.value } } as React.ChangeEvent<HTMLSelectElement>);
          setOpen(false);
        }
      }
    };
    const handleReposition = () => updateCoords();

    document.addEventListener('mousedown', handleDown);
    document.addEventListener('keydown', handleKey, true);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      document.removeEventListener('mousedown', handleDown);
      document.removeEventListener('keydown', handleKey, true);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open, filteredOptions.length, currentValue, isSearchable, creatingInline]);

  useEffect(() => {
    if (creatingInline) {
      requestAnimationFrame(() => createInputRef.current?.focus());
    }
  }, [creatingInline]);

  const handleSelect = (opt: ParsedOption) => {
    if (opt.disabled) return;
    onChange?.({ target: { value: opt.value } } as React.ChangeEvent<HTMLSelectElement>);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const commitCustomValue = (rawVal: string) => {
    const trimmed = rawVal.trim();
    if (!trimmed) return;
    addCustomItem(trimmed);
    onCreateOption?.(trimmed);
    onChange?.({ target: { value: trimmed } } as React.ChangeEvent<HTMLSelectElement>);
    setCreatingInline(false);
    setInlineDraft('');
    setOpen(false);
    triggerRef.current?.focus();
  };

  const showClear = Boolean(clearable && currentValue && !disabled);

  return (
    <div className="vet-input-clear-wrap" style={style}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        className={`vet-select-trigger ${open ? 'vet-select-trigger-open' : ''} ${className}`.trim()}
        style={{ paddingRight: showClear ? 58 : 12 }}
        onClick={() => {
          if (!disabled) setOpen((prev) => !prev);
        }}
      >
        <span className="vet-select-label">{selectedOption?.label ?? 'Vyberte…'}</span>
        <ChevronDown
          size={16}
          strokeWidth={1.8}
          className={`vet-select-chevron ${open ? 'vet-select-chevron-open' : ''}`}
        />
      </button>

      {showClear && (
        <button
          type="button"
          className="vet-input-clear-btn vet-select-clear-btn"
          aria-label="Zrušit výběr"
          title="Zrušit výběr"
          onClick={(e) => {
            e.stopPropagation();
            onChange?.({ target: { value: '' } } as React.ChangeEvent<HTMLSelectElement>);
            triggerRef.current?.focus();
          }}
        >
          <X size={14} strokeWidth={2} />
        </button>
      )}

      {open &&
        typeof document !== 'undefined' &&
        (() => {
          const menuBody = (
            <>
              {isMobilePicker && (
                <>
                  <div className="vet-select-sheet-handle" aria-hidden="true">
                    <span />
                  </div>
                  <div className="vet-select-sheet-header">
                    <strong>{ariaLabel || 'Vyberte možnost'}</strong>
                    <button
                      type="button"
                      className="vet-drawer-close"
                      aria-label="Zavřít výběr"
                      onClick={() => setOpen(false)}
                    >
                      <X size={18} strokeWidth={2} />
                    </button>
                  </div>
                </>
              )}

              {isSearchable && (
                <div className="vet-popover-search">
                  <span className="vet-popover-search-icon">
                    <Search size={14} strokeWidth={1.8} />
                  </span>
                  <input
                    ref={searchInputRef}
                    type="text"
                    className="vet-popover-search-input"
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setHighlightedIdx(0);
                      highlightedIdxRef.current = 0;
                    }}
                    placeholder={searchPlaceholder}
                  />
                </div>
              )}

              <div className="vet-popover-list">
                {filteredOptions.length === 0 ? (
                  <div
                    style={{
                      padding: '16px 12px',
                      fontSize: 14,
                      color: 'var(--vet-text-muted)',
                      textAlign: 'center',
                    }}
                  >
                    Nic nenalezeno
                  </div>
                ) : (
                  filteredOptions.map((opt, idx) => {
                    const isSelected = opt.value === currentValue;
                    const isHighlighted = idx === highlightedIdx;
                    return (
                      <button
                        key={`${opt.value}-${idx}`}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        disabled={opt.disabled}
                        className={`vet-select-option ${
                          isSelected ? 'vet-select-option-selected' : ''
                        } ${isHighlighted ? 'vet-select-option-highlighted' : ''}`}
                        onClick={() => handleSelect(opt)}
                      >
                        <span className="vet-select-option-content">
                          <span className="vet-select-option-label">{opt.label}</span>
                          {opt.rightLabel && (
                            <span className="vet-select-option-sub">{opt.rightLabel}</span>
                          )}
                        </span>
                        {isSelected && (
                          <span className="vet-select-option-check">
                            <Check size={15} strokeWidth={2.4} />
                          </span>
                        )}
                      </button>
                    );
                  })
                )}
              </div>

              {hasFooter && (
                <div className="vet-popover-footer">
                  {allowCreate && (
                    <>
                      {query.trim() && !hasExactMatch ? (
                        <button
                          type="button"
                          className="vet-popover-add-btn"
                          onClick={() => commitCustomValue(query)}
                        >
                          <Plus size={15} strokeWidth={2.2} />
                          <span>
                            {createLabel} „{query.trim()}“
                          </span>
                        </button>
                      ) : creatingInline ? (
                        <div className="vet-popover-inline-create">
                          <input
                            ref={createInputRef}
                            type="text"
                            className="vet-input"
                            style={{ height: 32, fontSize: 13.5, borderRadius: 8 }}
                            value={inlineDraft}
                            placeholder="Nová položka…"
                            onChange={(e) => setInlineDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                e.stopPropagation();
                                commitCustomValue(inlineDraft);
                              } else if (e.key === 'Escape') {
                                e.preventDefault();
                                e.stopPropagation();
                                setCreatingInline(false);
                                setInlineDraft('');
                              }
                            }}
                          />
                          <button
                            type="button"
                            className="vet-btn vet-btn-primary vet-btn-sm"
                            onClick={() => commitCustomValue(inlineDraft)}
                          >
                            {createLabel}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="vet-popover-add-btn"
                          onClick={() => {
                            setInlineDraft('');
                            setCreatingInline(true);
                          }}
                        >
                          <Plus size={15} strokeWidth={2.2} />
                          <span>{createLabel}</span>
                        </button>
                      )}
                    </>
                  )}

                  {onCreateAction && (
                    <button
                      type="button"
                      className="vet-popover-add-btn"
                      onClick={() => {
                        setOpen(false);
                        onCreateAction();
                      }}
                    >
                      <Plus size={15} strokeWidth={2.2} />
                      <span>{createActionLabel ?? 'Přidat'}</span>
                    </button>
                  )}
                </div>
              )}
            </>
          );

          if (isMobilePicker) {
            return createPortal(
              <div className="vet-select-sheet-backdrop">
                <div ref={menuRef} role="listbox" className="vet-popover-menu vet-select-sheet">
                  {menuBody}
                </div>
              </div>,
              document.body
            );
          }

          return createPortal(
            <div
              ref={menuRef}
              role="listbox"
              className="vet-popover-menu"
              style={{
                position: 'fixed',
                top: coords.top,
                left: coords.left,
                width: coords.width,
                zIndex: 2000,
              }}
            >
              {menuBody}
            </div>,
            document.body
          );
        })()}
    </div>
  );
};

export const AutocompleteInput: React.FC<{
  value: string;
  onChange: (value: string) => void;
  onSelect?: (option: AutocompleteOption) => void;
  onClear?: () => void;
  options?: AutocompleteOption[];
  loadOptions?: (query: string) => Promise<AutocompleteOption[]>;
  allowCreate?: boolean;
  listKey?: string;
  createLabel?: string;
  onCreateOption?: (val: string) => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  debounceMs?: number;
  minQueryLength?: number;
  className?: string;
  style?: React.CSSProperties;
}> = ({
  value,
  onChange,
  onSelect,
  onClear,
  options = [],
  loadOptions,
  allowCreate = true,
  listKey,
  createLabel = 'Přidat',
  onCreateOption,
  placeholder,
  required,
  disabled,
  debounceMs = 180,
  minQueryLength = 2,
  className = '',
  style,
}) => {
  const [customItems, addCustomItem] = useCustomList(listKey);
  const [open, setOpen] = useState(false);
  const [asyncOptions, setAsyncOptions] = useState<AutocompleteOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [creatingInline, setCreatingInline] = useState(false);
  const [inlineDraft, setInlineDraft] = useState('');
  const [coords, setCoords] = useState({ top: 0, left: 0, width: 260 });
  const [highlightedIdx, setHighlightedIdx] = useState(-1);

  const highlightedIdxRef = useRef(-1);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const createInputRef = useRef<HTMLInputElement | null>(null);
  const reqIdRef = useRef(0);

  const allStaticOptions = useMemo(() => {
    const customOpts: AutocompleteOption[] = customItems.map((c) => ({
      value: c,
      label: c,
      badge: 'Vlastní',
    }));
    const seen = new Set(customOpts.map((o) => normalizeSearch(o.value)));
    const rest = options.filter((o) => !seen.has(normalizeSearch(o.value)));
    return [...customOpts, ...rest];
  }, [customItems, options]);

  const localFiltered = useMemo(() => {
    const q = normalizeSearch(value.trim());
    if (!q) return allStaticOptions;
    return allStaticOptions.filter((o) => {
      const hay = normalizeSearch(`${o.label ?? o.value} ${o.subtitle ?? ''}`);
      return hay.includes(q);
    });
  }, [allStaticOptions, value]);

  const displayedOptions = useMemo(() => {
    if (!loadOptions || value.trim().length < minQueryLength) return localFiltered;
    const seen = new Set<string>();
    const merged: AutocompleteOption[] = [];
    for (const item of [...localFiltered, ...asyncOptions]) {
      const k = normalizeSearch(item.value);
      if (seen.has(k)) continue;
      seen.add(k);
      merged.push(item);
    }
    return merged;
  }, [asyncOptions, loadOptions, localFiltered, minQueryLength, value]);

  const hasExactMatch = useMemo(() => {
    const q = normalizeSearch(value.trim());
    if (!q) return true;
    return displayedOptions.some(
      (o) => normalizeSearch(o.value) === q || normalizeSearch(o.label ?? o.value) === q
    );
  }, [displayedOptions, value]);

  useEffect(() => {
    reqIdRef.current += 1;
    setAsyncOptions([]);
    setLoading(false);
  }, [loadOptions]);

  useEffect(() => {
    if (!open || !loadOptions) return;
    const trimmed = value.trim();
    if (trimmed.length < minQueryLength) {
      setAsyncOptions([]);
      setLoading(false);
      return;
    }
    const reqId = ++reqIdRef.current;
    setLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await loadOptions(trimmed);
        if (reqId === reqIdRef.current) {
          setAsyncOptions(res);
        }
      } catch {
        if (reqId === reqIdRef.current) {
          setAsyncOptions([]);
        }
      } finally {
        if (reqId === reqIdRef.current) {
          setLoading(false);
        }
      }
    }, debounceMs);
    return () => window.clearTimeout(timer);
  }, [debounceMs, loadOptions, minQueryLength, open, value]);

  const updateCoords = () => {
    if (!inputRef.current) return;
    const count = Math.max(1, displayedOptions.length);
    const footerExtra = allowCreate ? 46 : 0;
    const estHeight = Math.min(336, Math.max(88, count * 50 + 16 + footerExtra));
    setCoords(computePopoverCoords(inputRef.current, estHeight, 260, true));
  };

  useEffect(() => {
    highlightedIdxRef.current = highlightedIdx;
  }, [highlightedIdx]);

  useEffect(() => {
    if (!open) {
      setCreatingInline(false);
      setInlineDraft('');
      return;
    }
    updateCoords();
    const handleDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (wrapRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      const activeEl = document.activeElement;
      if (activeEl !== inputRef.current && activeEl !== createInputRef.current) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (creatingInline) {
          setCreatingInline(false);
          setInlineDraft('');
          inputRef.current?.focus();
          return;
        }
        setOpen(false);
      } else if (creatingInline && activeEl === createInputRef.current) {
        return;
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightedIdx((prev) => {
          const next = Math.min(displayedOptions.length - 1, prev + 1);
          highlightedIdxRef.current = next;
          return next;
        });
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightedIdx((prev) => {
          const next = Math.max(0, prev - 1);
          highlightedIdxRef.current = next;
          return next;
        });
      } else if (e.key === 'Enter' && highlightedIdxRef.current >= 0) {
        const opt = displayedOptions[highlightedIdxRef.current];
        if (opt) {
          e.preventDefault();
          handlePick(opt);
        }
      }
    };
    const handleReposition = () => updateCoords();

    document.addEventListener('mousedown', handleDown);
    document.addEventListener('keydown', handleKey, true);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      document.removeEventListener('mousedown', handleDown);
      document.removeEventListener('keydown', handleKey, true);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open, displayedOptions.length, creatingInline]);

  useEffect(() => {
    if (creatingInline) {
      requestAnimationFrame(() => createInputRef.current?.focus());
    }
  }, [creatingInline]);

  const handlePick = (opt: AutocompleteOption) => {
    onChange(opt.value);
    onSelect?.(opt);
    setOpen(false);
    setHighlightedIdx(-1);
  };

  const commitCustomValue = (rawVal: string) => {
    const trimmed = rawVal.trim();
    if (!trimmed) return;
    addCustomItem(trimmed);
    onCreateOption?.(trimmed);
    const createdOpt: AutocompleteOption = { value: trimmed, label: trimmed, badge: 'Vlastní' };
    onChange(trimmed);
    onSelect?.(createdOpt);
    setCreatingInline(false);
    setInlineDraft('');
    setOpen(false);
  };

  const showClear = Boolean(value.length > 0 && !disabled);
  const showPopover = open && (displayedOptions.length > 0 || loading || allowCreate);

  return (
    <div ref={wrapRef} className="vet-input-clear-wrap" style={style}>
      <input
        ref={inputRef}
        type="text"
        value={value}
        required={required}
        disabled={disabled}
        placeholder={placeholder}
        className={`vet-input ${showClear ? 'vet-input-with-clear' : ''} ${className}`.trim()}
        aria-autocomplete="list"
        aria-expanded={showPopover}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setHighlightedIdx(-1);
        }}
      />

      {showClear && (
        <button
          type="button"
          className="vet-input-clear-btn"
          aria-label="Vymazat pole"
          title="Vymazat a vybrat jinou možnost"
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onChange('');
            onClear?.();
            setHighlightedIdx(-1);
            setOpen(true);
            inputRef.current?.focus();
          }}
        >
          <X size={14} strokeWidth={2} />
        </button>
      )}

      {showPopover &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            className="vet-popover-menu"
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              width: coords.width,
              zIndex: 2000,
            }}
          >
            {loading && displayedOptions.length === 0 ? (
              <div
                style={{
                  padding: '10px 12px',
                  fontSize: 13.5,
                  color: 'var(--vet-text-muted)',
                }}
              >
                Vyhledávám návrhy…
              </div>
            ) : displayedOptions.length === 0 ? (
              <div
                style={{
                  padding: '10px 12px',
                  fontSize: 13.5,
                  color: 'var(--vet-text-muted)',
                }}
              >
                Žádná existující položka neodpovídá
              </div>
            ) : (
              <div className="vet-popover-list">
                {displayedOptions.map((opt, idx) => (
                  <button
                    key={`${opt.value}-${idx}`}
                    type="button"
                    role="option"
                    aria-selected={opt.value === value}
                    className={`vet-autocomplete-item ${
                      idx === highlightedIdx ? 'vet-autocomplete-item-highlighted' : ''
                    }`}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handlePick(opt);
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className="vet-autocomplete-title">{opt.label ?? opt.value}</div>
                      {opt.subtitle && <div className="vet-autocomplete-sub">{opt.subtitle}</div>}
                    </div>
                    {opt.badge && (
                      <span className="vet-badge vet-badge-neutral" style={{ flexShrink: 0 }}>
                        {opt.badge}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}

            {allowCreate && (
              <div className="vet-popover-footer">
                {value.trim() && !hasExactMatch ? (
                  <button
                    type="button"
                    className="vet-popover-add-btn"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      commitCustomValue(value);
                    }}
                  >
                    <Plus size={15} strokeWidth={2.2} />
                    <span>
                      {createLabel} „{value.trim()}“
                    </span>
                  </button>
                ) : creatingInline ? (
                  <div className="vet-popover-inline-create">
                    <input
                      ref={createInputRef}
                      type="text"
                      className="vet-input"
                      style={{ height: 32, fontSize: 13.5, borderRadius: 8 }}
                      value={inlineDraft}
                      placeholder="Nová položka…"
                      onChange={(e) => setInlineDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          e.stopPropagation();
                          commitCustomValue(inlineDraft);
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          e.stopPropagation();
                          setCreatingInline(false);
                          setInlineDraft('');
                          inputRef.current?.focus();
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="vet-btn vet-btn-primary vet-btn-sm"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        commitCustomValue(inlineDraft);
                      }}
                    >
                      {createLabel}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="vet-popover-add-btn"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setInlineDraft('');
                      setCreatingInline(true);
                    }}
                  >
                    <Plus size={15} strokeWidth={2.2} />
                    <span>{createLabel}</span>
                  </button>
                )}
              </div>
            )}
          </div>,
          document.body
        )}
    </div>
  );
};

export const Switch: React.FC<{
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
}> = ({ checked, onChange, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    className={`vet-switch ${checked ? 'vet-switch-checked' : ''}`}
    onClick={() => onChange(!checked)}
  >
    <span className="vet-switch-track">
      <span className="vet-switch-thumb" />
    </span>
    <span>{label}</span>
  </button>
);

const CZECH_MONTHS = [
  'Leden',
  'Únor',
  'Březen',
  'Duben',
  'Květen',
  'Červen',
  'Červenec',
  'Srpen',
  'Září',
  'Říjen',
  'Listopad',
  'Prosinec',
];

const CZECH_WEEKDAYS = ['Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'];

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function toIsoDate(year: number, monthIdx: number, day: number): string {
  return `${year}-${pad2(monthIdx + 1)}-${pad2(day)}`;
}

function parseIsoDate(iso: string): { year: number; monthIdx: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const monthIdx = Number(m[2]) - 1;
  const day = Number(m[3]);
  if (monthIdx < 0 || monthIdx > 11 || day < 1 || day > 31) return null;
  return { year, monthIdx, day };
}

export const DatePicker: React.FC<{
  value: string;
  onChange: (isoDate: string) => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  style?: React.CSSProperties;
}> = ({
  value,
  onChange,
  placeholder = 'Vyberte datum…',
  required = false,
  disabled = false,
  className = '',
  style,
}) => {
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const parsedValue = parseIsoDate(value);
  const initialRef = parsedValue ?? parseIsoDate(todayIso)!;

  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(initialRef.year);
  const [viewMonth, setViewMonth] = useState(initialRef.monthIdx);
  const [coords, setCoords] = useState({ top: 0, left: 0, width: 308 });

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const p = parseIsoDate(value);
    if (p) {
      setViewYear(p.year);
      setViewMonth(p.monthIdx);
    }
  }, [value]);

  const updateCoords = () => {
    if (!triggerRef.current) return;
    setCoords(computePopoverCoords(triggerRef.current, 344, 308, false));
  };

  useEffect(() => {
    if (!open) return;
    updateCoords();
    const handleDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || popRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const handleReposition = () => updateCoords();

    document.addEventListener('mousedown', handleDown);
    document.addEventListener('keydown', handleKey, true);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      document.removeEventListener('mousedown', handleDown);
      document.removeEventListener('keydown', handleKey, true);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open]);

  const goPrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const firstDayOfMonth = new Date(viewYear, viewMonth, 1);
  const startOffset = (firstDayOfMonth.getDay() + 6) % 7;
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

  const cells: Array<{ day: number | null; iso: string | null }> = [];
  for (let i = 0; i < startOffset; i++) {
    cells.push({ day: null, iso: null });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({ day: d, iso: toIsoDate(viewYear, viewMonth, d) });
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={`vet-select-trigger ${open ? 'vet-select-trigger-open' : ''} ${className}`.trim()}
        style={style}
        onClick={() => {
          if (!disabled) setOpen((v) => !v);
        }}
      >
        <span
          className="vet-select-label tabular-nums"
          style={{ color: value ? 'var(--vet-text)' : 'var(--vet-text-muted)' }}
        >
          {value ? formatDateCz(value) : placeholder}
        </span>
        <Calendar size={16} strokeWidth={1.75} style={{ color: 'var(--vet-text-muted)', flexShrink: 0 }} />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popRef}
            role="dialog"
            aria-label="Výběr data"
            className="vet-datepicker-popover"
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              width: 308,
              zIndex: 2000,
            }}
          >
            <div className="vet-datepicker-header">
              <button
                type="button"
                className="vet-datepicker-nav-btn"
                onClick={goPrevMonth}
                aria-label="Předchozí měsíc"
              >
                <ChevronLeft size={16} />
              </button>
              <strong className="vet-heading" style={{ fontSize: 15, fontWeight: 600 }}>
                {CZECH_MONTHS[viewMonth]} {viewYear}
              </strong>
              <button
                type="button"
                className="vet-datepicker-nav-btn"
                onClick={goNextMonth}
                aria-label="Další měsíc"
              >
                <ChevronRight size={16} />
              </button>
            </div>

            <div className="vet-cal-weekdays">
              {CZECH_WEEKDAYS.map((wd) => (
                <div key={wd} className="vet-cal-weekday">
                  {wd}
                </div>
              ))}
            </div>

            <div className="vet-cal-grid">
              {cells.map((cell, idx) => {
                if (!cell.day || !cell.iso) {
                  return <div key={`empty-${idx}`} />;
                }
                const isSelected = cell.iso === value.slice(0, 10);
                const isToday = cell.iso === todayIso;
                return (
                  <button
                    key={cell.iso}
                    type="button"
                    className={`vet-cal-day tabular-nums ${
                      isSelected ? 'vet-cal-day-selected' : ''
                    } ${isToday ? 'vet-cal-day-today' : ''}`}
                    onClick={() => {
                      onChange(cell.iso!);
                      setOpen(false);
                    }}
                  >
                    {cell.day}
                  </button>
                );
              })}
            </div>

            <div className="vet-datepicker-footer">
              <button
                type="button"
                className="vet-btn vet-btn-tertiary vet-btn-sm"
                onClick={() => {
                  onChange(todayIso);
                  setOpen(false);
                }}
              >
                Dnes
              </button>
              {!required && value && (
                <button
                  type="button"
                  className="vet-btn vet-btn-tertiary vet-btn-sm"
                  onClick={() => {
                    onChange('');
                    setOpen(false);
                  }}
                >
                  Vymazat
                </button>
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
};

export const FormSection: React.FC<{
  title?: string;
  description?: string;
  children: React.ReactNode;
}> = ({ children }) => <div className="vet-form-section">{children}</div>;
