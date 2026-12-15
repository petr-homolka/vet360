import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  GripVertical,
  Home,
  Minus,
  Navigation,
  Plus,
  Trash2,
  User,
} from 'lucide-react';
import type { Client, Patient } from '@vet360/shared-domain';
import type { OptimizedRouteStop } from './types.js';

export interface ScheduledRouteStopRow extends OptimizedRouteStop {
  arrivalTime: string;
  departureTime: string;
  durationMin: number;
}

const DURATION_OPTIONS = [15, 30, 45, 60, 75, 90, 105, 120, 150, 180, 240];
const FEE_SHARE_OPTIONS = [100, 50, 33, 25, 0];

function formatMinutesLabel(mins: number): string {
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `${h} h ${m} min` : `${h} h`;
}

interface BrevoMenuSelectProps {
  value: number;
  options: Array<{ value: number; label: string }>;
  onChange: (value: number) => void;
  ariaLabel: string;
  variant?: 'stepper-center' | 'standalone';
  minWidth?: number;
}

const BrevoMenuSelect: React.FC<BrevoMenuSelectProps> = ({
  value,
  options,
  onChange,
  ariaLabel,
  variant = 'standalone',
  minWidth = 108,
}) => {
  const [open, setOpen] = useState(false);
  const [hoveredVal, setHoveredVal] = useState<number | null>(null);
  const [menuPos, setMenuPos] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    minWidth: number;
  } | null>(null);

  const wrapRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const selectedLabel = options.find((o) => o.value === value)?.label ?? String(value);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        (wrapRef.current && wrapRef.current.contains(target)) ||
        (menuRef.current && menuRef.current.contains(target))
      ) {
        return;
      }
      setOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };

    const handleViewportChange = (e: Event) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) {
        return;
      }
      setOpen(false);
    };

    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleViewportChange, true);
    window.addEventListener('resize', handleViewportChange);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleViewportChange, true);
      window.removeEventListener('resize', handleViewportChange);
    };
  }, [open]);

  const toggleOpen = () => {
    if (open) {
      setOpen(false);
      return;
    }
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      const spaceBelow = window.innerHeight - rect.bottom;
      const openAbove = spaceBelow < 268 && rect.top > 268;
      const resolvedWidth = Math.max(rect.width, minWidth);
      const left = Math.max(
        8,
        Math.min(rect.left, window.innerWidth - resolvedWidth - 12)
      );
      setMenuPos({
        top: openAbove ? undefined : rect.bottom + 6,
        bottom: openAbove ? window.innerHeight - rect.top + 6 : undefined,
        left,
        minWidth: resolvedWidth,
      });
    }
    setOpen(true);
  };

  return (
    <div
      ref={wrapRef}
      style={{
        display: 'inline-flex',
        height: variant === 'stepper-center' ? '100%' : 36,
        position: 'relative',
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={toggleOpen}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
          height: '100%',
          minWidth,
          padding: variant === 'stepper-center' ? '0 8px 0 10px' : '0 10px 0 12px',
          border:
            variant === 'stepper-center'
              ? 'none'
              : `1px solid ${open ? 'var(--vet-iris)' : 'var(--vet-border)'}`,
          borderRadius: variant === 'stepper-center' ? 0 : 10,
          background: open ? '#f6f5ff' : variant === 'stepper-center' ? 'transparent' : 'var(--vet-surface)',
          color: open ? 'var(--vet-iris)' : 'var(--vet-text)',
          fontFamily: 'inherit',
          fontSize: 14,
          fontWeight: 600,
          lineHeight: 1,
          whiteSpace: 'nowrap',
          cursor: 'pointer',
          outline: 'none',
        }}
      >
        <span style={{ flex: 1, textAlign: 'center', lineHeight: 1 }}>{selectedLabel}</span>
        <ChevronDown
          size={14}
          strokeWidth={2}
          style={{
            flexShrink: 0,
            color: open ? 'var(--vet-iris)' : 'var(--vet-text-muted)',
            transform: open ? 'rotate(180deg)' : 'rotate(0deg)',
            transition: 'transform 160ms ease',
          }}
        />
      </button>

      {open && menuPos && (
        <div
          ref={menuRef}
          role="listbox"
          aria-label={ariaLabel}
          style={{
            position: 'fixed',
            top: menuPos.top,
            bottom: menuPos.bottom,
            left: menuPos.left,
            minWidth: menuPos.minWidth,
            maxHeight: 260,
            overflowY: 'auto',
            padding: 6,
            borderRadius: 12,
            border: '1px solid var(--vet-border)',
            background: '#ffffff',
            boxShadow: '0 10px 28px rgba(28, 28, 28, 0.12)',
            zIndex: 1300,
          }}
        >
          {options.map((opt) => {
            const active = opt.value === value;
            const hovered = hoveredVal === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={active}
                onMouseEnter={() => setHoveredVal(opt.value)}
                onMouseLeave={() => setHoveredVal(null)}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                style={{
                  width: '100%',
                  height: 36,
                  padding: '0 10px',
                  border: 'none',
                  borderRadius: 8,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  background: active ? 'var(--vet-iris-soft)' : hovered ? '#f5f5f5' : 'transparent',
                  color: active ? 'var(--vet-iris)' : 'var(--vet-text)',
                  fontFamily: 'inherit',
                  fontSize: 14,
                  fontWeight: active ? 600 : 500,
                  lineHeight: 1,
                  whiteSpace: 'nowrap',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <span>{opt.label}</span>
                {active && <Check size={14} strokeWidth={2.4} style={{ flexShrink: 0 }} />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

export interface RouteStopTableProps {
  rows: ScheduledRouteStopRow[];
  returnLeg?: {
    km: number;
    minutes: number;
    arrivalTime: string;
    baseLabel: string;
  };
  speciesDisplayMode: 'names' | 'icons';
  travelFeeMode: 'base100' | 'custom';
  stopFeeShares: Record<string, number>;
  getVisitedPatients: (stop: OptimizedRouteStop) => Patient[];
  getSpeciesIcon: (patient: Patient) => string;
  shortSpecies: (speciesName: string) => string;
  clientMap: Map<string, Client>;
  onChangeDuration: (stopId: string, minutes: number) => void;
  onChangeFeeShare: (stopId: string, percent: number) => void;
  onReorderStops: (orderedIds: string[]) => void;
  onRemoveClient: (clientId: string) => void;
  onFocusStop?: (stop: ScheduledRouteStopRow) => void;
  onInspectClient?: (client: Client, stop: OptimizedRouteStop) => void;
  onOpenClient?: (client: Client) => void;
}

export const RouteStopTable: React.FC<RouteStopTableProps> = ({
  rows,
  returnLeg,
  speciesDisplayMode,
  travelFeeMode,
  stopFeeShares,
  getVisitedPatients,
  getSpeciesIcon,
  shortSpecies,
  clientMap,
  onChangeDuration,
  onChangeFeeShare,
  onReorderStops,
  onRemoveClient,
  onFocusStop,
  onInspectClient,
  onOpenClient,
}) => {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [previewOrder, setPreviewOrder] = useState<string[] | null>(null);

  const rowRefs = useRef<Map<string, HTMLTableRowElement>>(new Map());
  const prevTopsRef = useRef<Map<string, number>>(new Map());
  const dragStateRef = useRef<{
    id: string;
    startY: number;
    started: boolean;
    initialOrder: string[];
    currentOrder: string[];
  } | null>(null);

  const orderedRows = useMemo(() => {
    if (!previewOrder) return rows;
    const byId = new Map(rows.map((r) => [r.id, r]));
    const next: ScheduledRouteStopRow[] = [];
    for (const id of previewOrder) {
      const r = byId.get(id);
      if (r) next.push(r);
    }
    for (const r of rows) {
      if (!previewOrder.includes(r.id)) next.push(r);
    }
    return next;
  }, [previewOrder, rows]);

  const snapshotTops = () => {
    const map = new Map<string, number>();
    for (const [id, el] of rowRefs.current.entries()) {
      map.set(id, el.getBoundingClientRect().top);
    }
    prevTopsRef.current = map;
  };

  useLayoutEffect(() => {
    const prevTops = prevTopsRef.current;
    if (prevTops.size === 0) return;

    for (const [id, el] of rowRefs.current.entries()) {
      const oldTop = prevTops.get(id);
      if (oldTop === undefined) continue;
      const newTop = el.getBoundingClientRect().top;
      const deltaY = oldTop - newTop;
      if (Math.abs(deltaY) < 1) continue;

      el.style.transition = 'none';
      el.style.transform = `translateY(${deltaY}px)`;
      // Force layout before animating to natural slot
      void el.getBoundingClientRect();
      requestAnimationFrame(() => {
        el.style.transition = 'transform 200ms cubic-bezier(0.2, 0.8, 0.2, 1)';
        el.style.transform = 'translateY(0)';
        window.setTimeout(() => {
          el.style.transition = '';
          el.style.transform = '';
        }, 220);
      });
    }
    prevTopsRef.current = new Map();
  }, [orderedRows]);

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const drag = dragStateRef.current;
      if (!drag) return;

      if (!drag.started) {
        if (Math.abs(e.clientY - drag.startY) < 4) return;
        drag.started = true;
        setDraggingId(drag.id);
        setPreviewOrder(drag.currentOrder);
      }

      const activeIdx = drag.currentOrder.indexOf(drag.id);
      if (activeIdx === -1) return;

      let nextIdx = activeIdx;
      // Check upward swaps
      while (nextIdx > 0) {
        const prevId = drag.currentOrder[nextIdx - 1];
        const prevEl = rowRefs.current.get(prevId);
        if (!prevEl) break;
        const rect = prevEl.getBoundingClientRect();
        if (e.clientY < rect.top + rect.height / 2) {
          nextIdx -= 1;
        } else {
          break;
        }
      }
      // Check downward swaps
      while (nextIdx < drag.currentOrder.length - 1) {
        const nextId = drag.currentOrder[nextIdx + 1];
        const nextEl = rowRefs.current.get(nextId);
        if (!nextEl) break;
        const rect = nextEl.getBoundingClientRect();
        if (e.clientY > rect.top + rect.height / 2) {
          nextIdx += 1;
        } else {
          break;
        }
      }

      if (nextIdx !== activeIdx) {
        snapshotTops();
        const updated = [...drag.currentOrder];
        const [moved] = updated.splice(activeIdx, 1);
        updated.splice(nextIdx, 0, moved);
        drag.currentOrder = updated;
        setPreviewOrder(updated);
      }
    };

    const handlePointerUp = () => {
      const drag = dragStateRef.current;
      if (!drag) return;
      const changed =
        drag.started &&
        drag.currentOrder.some((id, idx) => id !== drag.initialOrder[idx]);
      const finalOrder = drag.currentOrder;
      dragStateRef.current = null;
      setDraggingId(null);
      setPreviewOrder(null);
      if (changed) {
        onReorderStops(finalOrder);
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [onReorderStops]);

  const startDrag = (e: React.PointerEvent<HTMLElement>, rowId: string) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, select, input, a, option, label, [role="listbox"], [role="option"]')) return;

    const currentIds = rows.map((r) => r.id);
    const fromHandle = Boolean(target?.closest('[data-drag-handle="true"]'));
    dragStateRef.current = {
      id: rowId,
      startY: e.clientY,
      started: fromHandle,
      initialOrder: currentIds,
      currentOrder: currentIds,
    };
    if (fromHandle) {
      setDraggingId(rowId);
      setPreviewOrder(currentIds);
    }
  };

  return (
    <div
      style={{
        width: '100%',
        overflowX: 'auto',
        border: '1px solid var(--vet-border)',
        borderRadius: 16,
        background: 'var(--vet-surface)',
      }}
    >
      <table
        style={{
          width: '100%',
          borderCollapse: 'collapse',
          tableLayout: 'fixed',
          minWidth: 880,
          fontSize: 'var(--vet-font-size-base)',
          lineHeight: 1.5,
          color: 'var(--vet-text)',
          userSelect: draggingId ? 'none' : undefined,
        }}
      >
        <thead>
          <tr
            style={{
              height: 64,
              borderBottom: '1px solid var(--vet-border)',
              background: 'var(--vet-surface)',
              textAlign: 'left',
              color: 'var(--vet-text-muted)',
              fontSize: 14,
              fontWeight: 600,
            }}
          >
            <th style={{ width: 68, padding: '0 8px 0 14px' }}>#</th>
            <th style={{ width: 142, padding: '0 10px' }}>Čas</th>
            <th style={{ width: 'auto', padding: '0 14px' }}>Zastávka</th>
            <th style={{ width: 84, padding: '0 10px', textAlign: 'left' }}>Úsek</th>
            <th style={{ width: 204, padding: '0 10px' }}>Návštěva</th>
            <th style={{ width: 158, padding: '0 10px' }}>Výjezdné</th>
            <th style={{ width: 120, padding: '0 16px 0 10px', textAlign: 'right' }}>Akce</th>
          </tr>
        </thead>
        <tbody>
          {orderedRows.map((s, visualIdx) => {
            const isDragging = draggingId === s.id;
            const visitedPatients = getVisitedPatients(s);
            const clientObj = s.clientId ? clientMap.get(s.clientId) : undefined;
            const feeShare = stopFeeShares[s.id] ?? 100;
            const selectOptions = DURATION_OPTIONS.includes(s.durationMin)
              ? DURATION_OPTIONS
              : [...DURATION_OPTIONS, s.durationMin].sort((a, b) => a - b);

            return (
              <tr
                key={s.id}
                ref={(el) => {
                  if (el) rowRefs.current.set(s.id, el);
                  else rowRefs.current.delete(s.id);
                }}
                className="vet-route-stop-row"
                onPointerDown={(e) => startDrag(e, s.id)}
                data-stop-id={s.id}
                style={{
                  borderBottom:
                    visualIdx === orderedRows.length - 1 && !returnLeg
                      ? 'none'
                      : '1px solid var(--vet-border-subtle)',
                  background: isDragging ? '#f6f5ff' : 'var(--vet-surface)',
                  boxShadow: isDragging
                    ? '0 10px 26px rgba(99, 88, 222, 0.2)'
                    : 'none',
                  outline: isDragging ? '1.5px solid #6358de' : 'none',
                  position: isDragging ? 'relative' : 'static',
                  zIndex: isDragging ? 5 : 1,
                  cursor: draggingId ? 'grabbing' : 'grab',
                }}
              >
                {/* 1. Compact # + drag grip */}
                <td style={{ padding: '12px 10px 12px 14px', verticalAlign: 'middle' }}>
                  <div
                    data-drag-handle="true"
                    title="Přetažením myší změníte pořadí zastávky"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      cursor: isDragging ? 'grabbing' : 'grab',
                      color: isDragging ? 'var(--vet-iris)' : '#9ca3af',
                    }}
                  >
                    <GripVertical size={16} />
                    <strong style={{ color: 'var(--vet-text)', fontVariantNumeric: 'tabular-nums' }}>
                      {visualIdx + 1}.
                    </strong>
                  </div>
                </td>

                {/* 2. Cascading arrival - departure + drive */}
                <td style={{ padding: '12px', verticalAlign: 'middle' }}>
                  <div style={{ whiteSpace: 'nowrap', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                    {s.arrivalTime} – {s.departureTime}
                  </div>
                  {s.travelMinutesFromPrev > 0 && (
                    <div style={{ fontSize: 13, color: 'var(--vet-text-muted)', lineHeight: 1.3 }}>
                      +{s.travelMinutesFromPrev} min jízda
                    </div>
                  )}
                </td>

                {/* 3. Wide multi-line Stop + scheduled animals (no stop-type pill clutter) */}
                <td style={{ padding: '12px 16px', verticalAlign: 'middle' }}>
                  <div>
                    <strong style={{ fontSize: 16, lineHeight: 1.35 }}>{s.label}</strong>
                  </div>

                  {visitedPatients.length > 0 && speciesDisplayMode === 'names' && (
                    <div style={{ fontSize: 14, color: 'var(--vet-text-muted)', marginTop: 3 }}>
                      {visitedPatients
                        .map((p) => `${p.name} (${shortSpecies(p.speciesName)})`)
                        .join(', ')}
                    </div>
                  )}

                  {visitedPatients.length > 0 && speciesDisplayMode === 'icons' && (
                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: '4px 12px',
                        alignItems: 'center',
                        marginTop: 4,
                      }}
                    >
                      {visitedPatients.map((p) => (
                        <span
                          key={p.id}
                          title={`${p.name} — ${p.speciesName}`}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            fontSize: 14.5,
                            color: 'var(--vet-text-muted)',
                          }}
                        >
                          <span
                            style={{ fontSize: 22, lineHeight: 1 }}
                            role="img"
                            aria-label={p.speciesName}
                          >
                            {getSpeciesIcon(p)}
                          </span>
                          <span>{p.name}</span>
                        </span>
                      ))}
                    </div>
                  )}

                  {visitedPatients.length === 0 && s.stopType !== 'private' && (
                    <div style={{ fontSize: 13.5, color: 'var(--vet-text-subtle)', marginTop: 2 }}>
                      Bez pacienta v kalendáři
                    </div>
                  )}
                </td>

                {/* 4. Distance leg */}
                <td
                  style={{
                    padding: '12px 10px',
                    verticalAlign: 'middle',
                    textAlign: 'left',
                    whiteSpace: 'nowrap',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {s.distanceKmFromPrev} km
                </td>

                {/* 5. 15-min stepper + Brevo dropdown */}
                <td style={{ padding: '12px', verticalAlign: 'middle' }}>
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      border: '1px solid var(--vet-border)',
                      borderRadius: 10,
                      background: 'var(--vet-surface)',
                      height: 36,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <button
                      type="button"
                      disabled={s.durationMin <= 15}
                      aria-label={`Zkrátit návštěvu ${s.label} o 15 minut`}
                      title="-15 min"
                      onClick={() => onChangeDuration(s.id, Math.max(15, s.durationMin - 15))}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: 30,
                        height: '100%',
                        padding: 0,
                        lineHeight: 1,
                        flexShrink: 0,
                        border: 'none',
                        borderRight: '1px solid var(--vet-border-subtle)',
                        borderRadius: '9px 0 0 9px',
                        background: 'transparent',
                        color: s.durationMin <= 15 ? 'var(--vet-text-subtle)' : 'var(--vet-text)',
                        cursor: s.durationMin <= 15 ? 'not-allowed' : 'pointer',
                      }}
                    >
                      <Minus size={14} strokeWidth={2.2} />
                    </button>
                    <BrevoMenuSelect
                      variant="stepper-center"
                      minWidth={108}
                      ariaLabel={`Délka návštěvy ${s.label}`}
                      value={s.durationMin}
                      options={selectOptions.map((m) => ({
                        value: m,
                        label: formatMinutesLabel(m),
                      }))}
                      onChange={(m) => onChangeDuration(s.id, m)}
                    />
                    <button
                      type="button"
                      disabled={s.durationMin >= 480}
                      aria-label={`Prodloužit návštěvu ${s.label} o 15 minut`}
                      title="+15 min"
                      onClick={() => onChangeDuration(s.id, Math.min(480, s.durationMin + 15))}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: 30,
                        height: '100%',
                        padding: 0,
                        lineHeight: 1,
                        flexShrink: 0,
                        border: 'none',
                        borderLeft: '1px solid var(--vet-border-subtle)',
                        borderRadius: '0 9px 9px 0',
                        background: 'transparent',
                        color: s.durationMin >= 480 ? 'var(--vet-text-subtle)' : 'var(--vet-text)',
                        cursor: s.durationMin >= 480 ? 'not-allowed' : 'pointer',
                      }}
                    >
                      <Plus size={14} strokeWidth={2.2} />
                    </button>
                  </div>
                </td>

                {/* 6. Travel fee billing mode */}
                <td style={{ padding: '12px', verticalAlign: 'middle' }}>
                  {s.stopType === 'private' ? (
                    <span style={{ color: 'var(--vet-text-muted)' }}>—</span>
                  ) : travelFeeMode === 'base100' ? (
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 14.5 }}>100 %</div>
                      <div style={{ fontSize: 12.5, color: 'var(--vet-text-muted)', lineHeight: 1.3 }}>
                        ze základny ({s.distanceFromBaseKm ?? s.distanceKmFromPrev} km)
                      </div>
                    </div>
                  ) : (
                    <BrevoMenuSelect
                      variant="standalone"
                      minWidth={92}
                      ariaLabel={`Podíl výjezdného ${s.label}`}
                      value={feeShare}
                      options={FEE_SHARE_OPTIONS.map((pct) => ({
                        value: pct,
                        label: `${pct} %`,
                      }))}
                      onChange={(pct) => onChangeFeeShare(s.id, pct)}
                    />
                  )}
                </td>

                {/* 7. Action icon buttons */}
                <td style={{ padding: '12px 16px 12px 12px', verticalAlign: 'middle' }}>
                  <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'flex-end', gap: 6, width: '100%' }}>
                    <button
                      type="button"
                      title="Zaměřit na mapě a navigace"
                      aria-label={`Zaměřit zastávku ${s.label} na mapě`}
                      onClick={() => onFocusStop?.(s)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: 32,
                        height: 32,
                        borderRadius: 8,
                        border: '1px solid var(--vet-border)',
                        background: 'var(--vet-surface)',
                        color: 'var(--vet-text)',
                        cursor: 'pointer',
                      }}
                    >
                      <Navigation size={15} />
                    </button>
                    {s.clientId && clientObj && (onInspectClient || onOpenClient) && (
                      <button
                        type="button"
                        title="Rychlý souhrn klienta"
                        aria-label={`Zobrazit souhrn klienta ${s.label}`}
                        onClick={() =>
                          onInspectClient
                            ? onInspectClient(clientObj, s)
                            : onOpenClient?.(clientObj)
                        }
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          width: 32,
                          height: 32,
                          borderRadius: 8,
                          border: '1px solid var(--vet-border)',
                          background: 'var(--vet-surface)',
                          color: 'var(--vet-text)',
                          cursor: 'pointer',
                        }}
                      >
                        <User size={15} />
                      </button>
                    )}
                    {s.clientId && (
                      <button
                        type="button"
                        title="Odebrat z trasy"
                        aria-label={`Odebrat ${s.label} z trasy`}
                        onClick={() => onRemoveClient(s.clientId!)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          width: 32,
                          height: 32,
                          borderRadius: 8,
                          border: '1px solid var(--vet-border)',
                          background: 'var(--vet-surface)',
                          color: '#cf1a3b',
                          cursor: 'pointer',
                        }}
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
          {returnLeg && orderedRows.length > 0 && (
            <tr
              data-return-row="true"
              style={{
                background: '#f8fbf9',
                borderTop: '1px solid var(--vet-border)',
              }}
            >
              <td style={{ padding: '12px 10px 12px 14px', verticalAlign: 'middle' }}>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#0b996f',
                  }}
                  title="Návrat domů / ukončení okruhu"
                >
                  <Home size={16} />
                </span>
              </td>
              <td style={{ padding: '12px', verticalAlign: 'middle' }}>
                <div style={{ whiteSpace: 'nowrap', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                  {returnLeg.arrivalTime}
                </div>
                {returnLeg.minutes > 0 && (
                  <div style={{ fontSize: 13, color: 'var(--vet-text-muted)', lineHeight: 1.3 }}>
                    +{returnLeg.minutes} min návrat
                  </div>
                )}
              </td>
              <td style={{ padding: '12px 16px', verticalAlign: 'middle' }}>
                <div style={{ fontWeight: 600, fontSize: 15.5, color: '#0b996f' }}>
                  {returnLeg.baseLabel}
                </div>
                <div style={{ fontSize: 13, color: 'var(--vet-text-muted)', marginTop: 2 }}>
                  Návrat domů (ukončení okruhu)
                </div>
              </td>
              <td
                style={{
                  padding: '12px 10px',
                  verticalAlign: 'middle',
                  textAlign: 'left',
                  whiteSpace: 'nowrap',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {returnLeg.km} km
              </td>
              <td style={{ padding: '12px', verticalAlign: 'middle', color: 'var(--vet-text-muted)' }}>
                —
              </td>
              <td style={{ padding: '12px', verticalAlign: 'middle', color: 'var(--vet-text-muted)' }}>
                —
              </td>
              <td style={{ padding: '12px 16px 12px 12px', verticalAlign: 'middle' }} />
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
};
