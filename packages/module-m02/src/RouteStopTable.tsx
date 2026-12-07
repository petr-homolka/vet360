import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { GripVertical, Navigation, Trash2, User } from 'lucide-react';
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

export interface RouteStopTableProps {
  rows: ScheduledRouteStopRow[];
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
  onOpenClient?: (client: Client) => void;
}

export const RouteStopTable: React.FC<RouteStopTableProps> = ({
  rows,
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
    if (target?.closest('button, select, input, a, option, label')) return;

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
            <th style={{ width: 78, padding: '0 10px', textAlign: 'right' }}>Úsek</th>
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
                onPointerDown={(e) => startDrag(e, s.id)}
                data-stop-id={s.id}
                style={{
                  borderBottom:
                    visualIdx === orderedRows.length - 1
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
                      color: isDragging ? '#6358de' : '#9ca3af',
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

                {/* 3. Wide multi-line Stop + inline type badge + scheduled animals */}
                <td style={{ padding: '12px 16px', verticalAlign: 'middle' }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      flexWrap: 'wrap',
                    }}
                  >
                    <strong style={{ fontSize: 16, lineHeight: 1.35 }}>{s.label}</strong>
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        padding: '2px 8px',
                        borderRadius: 999,
                        fontSize: 12,
                        fontWeight: 600,
                        lineHeight: 1.3,
                        background: s.stopType === 'private' ? '#fff7ed' : '#efeefc',
                        color: s.stopType === 'private' ? '#b45309' : '#6358de',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {s.stopType === 'private' ? 'Soukromé' : 'Výjezd'}
                    </span>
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
                    padding: '12px',
                    verticalAlign: 'middle',
                    textAlign: 'right',
                    whiteSpace: 'nowrap',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {s.distanceKmFromPrev} km
                </td>

                {/* 5. 15-min stepper + dropdown */}
                <td style={{ padding: '12px', verticalAlign: 'middle' }}>
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      border: '1px solid var(--vet-border)',
                      borderRadius: 10,
                      background: 'var(--vet-surface)',
                      overflow: 'hidden',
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
                        width: 28,
                        height: '100%',
                        flexShrink: 0,
                        border: 'none',
                        borderRight: '1px solid var(--vet-border-subtle)',
                        background: 'transparent',
                        color: s.durationMin <= 15 ? 'var(--vet-text-subtle)' : 'var(--vet-text)',
                        fontSize: 16,
                        fontWeight: 600,
                        cursor: s.durationMin <= 15 ? 'not-allowed' : 'pointer',
                      }}
                    >
                      −
                    </button>
                    <select
                      aria-label={`Délka návštěvy ${s.label}`}
                      value={s.durationMin}
                      onChange={(e) => onChangeDuration(s.id, Number(e.target.value))}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: 'var(--vet-text)',
                        fontFamily: 'inherit',
                        fontSize: 14,
                        fontWeight: 600,
                        padding: '0 6px',
                        height: '100%',
                        minWidth: 104,
                        whiteSpace: 'nowrap',
                        cursor: 'pointer',
                        outline: 'none',
                      }}
                    >
                      {selectOptions.map((m) => (
                        <option key={m} value={m}>
                          {formatMinutesLabel(m)}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={s.durationMin >= 480}
                      aria-label={`Prodloužit návštěvu ${s.label} o 15 minut`}
                      title="+15 min"
                      onClick={() => onChangeDuration(s.id, Math.min(480, s.durationMin + 15))}
                      style={{
                        width: 28,
                        height: '100%',
                        flexShrink: 0,
                        border: 'none',
                        borderLeft: '1px solid var(--vet-border-subtle)',
                        background: 'transparent',
                        color: s.durationMin >= 480 ? 'var(--vet-text-subtle)' : 'var(--vet-text)',
                        fontSize: 16,
                        fontWeight: 600,
                        cursor: s.durationMin >= 480 ? 'not-allowed' : 'pointer',
                      }}
                    >
                      +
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
                    <select
                      aria-label={`Podíl výjezdného ${s.label}`}
                      value={feeShare}
                      onChange={(e) => onChangeFeeShare(s.id, Number(e.target.value))}
                      style={{
                        height: 36,
                        padding: '0 8px',
                        borderRadius: 10,
                        border: '1px solid var(--vet-border)',
                        background: 'var(--vet-surface)',
                        color: 'var(--vet-text)',
                        fontFamily: 'inherit',
                        fontSize: 14,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      {FEE_SHARE_OPTIONS.map((pct) => (
                        <option key={pct} value={pct}>
                          {pct} %
                        </option>
                      ))}
                    </select>
                  )}
                </td>

                {/* 7. Action icon buttons */}
                <td style={{ padding: '12px 16px 12px 12px', verticalAlign: 'middle' }}>
                  <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'flex-end', gap: 6, width: '100%' }}>
                    <a
                      href={`https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Navigovat na místo"
                      aria-label={`Navigovat na ${s.label}`}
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
                        textDecoration: 'none',
                      }}
                    >
                      <Navigation size={15} />
                    </a>
                    {s.clientId && clientObj && onOpenClient && (
                      <button
                        type="button"
                        title="Otevřít kartu klienta"
                        aria-label={`Otevřít kartu klienta ${s.label}`}
                        onClick={() => onOpenClient(clientObj)}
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
        </tbody>
      </table>
    </div>
  );
};
