import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Check, GripVertical, Plus, RotateCcw, X } from 'lucide-react';
import { Button } from './components.js';

export type ProfileBlockWidth = 'q1' | 'q2' | 'q3' | 'q4';

export interface ProfileBlockDef {
  id: string;
  title: string;
  defaultWidth: ProfileBlockWidth;
  defaultHidden?: boolean;
  removable?: boolean;
  badge?: string;
  description?: string;
  headerAction?: React.ReactNode;
  tone?: 'default' | 'cream';
  content: React.ReactNode;
}

interface StoredBoardLayout {
  order?: string[];
  widths?: Record<string, string>;
  hiddenIds?: string[];
}

const WIDTH_OPTIONS: Array<{ id: ProfileBlockWidth; label: string; title: string }> = [
  { id: 'q1', label: '1/4', title: 'Čtvrtinová šířka (1/4)' },
  { id: 'q2', label: '2/4', title: 'Poloviční šířka (2/4)' },
  { id: 'q3', label: '3/4', title: 'Tříčtvrtinová šířka (3/4)' },
  { id: 'q4', label: '4/4', title: 'Plná šířka (4/4)' },
];

function normalizeWidth(val: unknown): ProfileBlockWidth | null {
  if (val === 'q1' || val === 'narrow') return 'q1';
  if (val === 'q2' || val === 'half') return 'q2';
  if (val === 'q3') return 'q3';
  if (val === 'q4' || val === 'full') return 'q4';
  return null;
}

function loadStoredLayout(storageKey: string): StoredBoardLayout {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as StoredBoardLayout;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function getDefaultHiddenSet(blocks: ProfileBlockDef[]): string[] {
  return blocks.filter((b) => b.defaultHidden).map((b) => b.id);
}

interface DragOverlayGeometry {
  id: string;
  width: number;
  height: number;
  initialLeft: number;
  initialTop: number;
  spanClass: string;
}

export const ProfileBlockBoard: React.FC<{
  storageKey: string;
  blocks: ProfileBlockDef[];
}> = ({ storageKey, blocks }) => {
  const defaultHiddenIds = useMemo(() => getDefaultHiddenSet(blocks), [blocks]);

  const [savedOrder, setSavedOrder] = useState<string[] | null>(() => {
    const stored = loadStoredLayout(storageKey);
    return Array.isArray(stored.order) ? stored.order : null;
  });

  const [widths, setWidths] = useState<Record<string, ProfileBlockWidth>>(() => {
    const stored = loadStoredLayout(storageKey);
    if (!stored.widths || typeof stored.widths !== 'object') return {};
    const clean: Record<string, ProfileBlockWidth> = {};
    for (const [k, v] of Object.entries(stored.widths)) {
      const normalized = normalizeWidth(v);
      if (normalized) clean[k] = normalized;
    }
    return clean;
  });

  const [hiddenIds, setHiddenIds] = useState<string[]>(() => {
    const stored = loadStoredLayout(storageKey);
    if (Array.isArray(stored.hiddenIds)) return stored.hiddenIds;
    return getDefaultHiddenSet(blocks);
  });

  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerWrapRef = useRef<HTMLDivElement | null>(null);

  // Close picker popover on outside click / Escape
  useEffect(() => {
    if (!pickerOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (pickerWrapRef.current && !pickerWrapRef.current.contains(e.target as Node)) {
        setPickerOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPickerOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [pickerOpen]);

  // Reload stored customization cleanly if storageKey changes
  useEffect(() => {
    const stored = loadStoredLayout(storageKey);
    setSavedOrder(Array.isArray(stored.order) ? stored.order : null);
    const clean: Record<string, ProfileBlockWidth> = {};
    if (stored.widths && typeof stored.widths === 'object') {
      for (const [k, v] of Object.entries(stored.widths)) {
        const normalized = normalizeWidth(v);
        if (normalized) clean[k] = normalized;
      }
    }
    setWidths(clean);
    setHiddenIds(
      Array.isArray(stored.hiddenIds) ? stored.hiddenIds : getDefaultHiddenSet(blocks)
    );
    setPickerOpen(false);
  }, [storageKey]);

  // Persist order + widths + hiddenIds
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const hiddenMatchesDefault =
      hiddenIds.length === defaultHiddenIds.length &&
      hiddenIds.every((id) => defaultHiddenIds.includes(id));

    if (!savedOrder && Object.keys(widths).length === 0 && hiddenMatchesDefault) {
      window.localStorage.removeItem(storageKey);
      return;
    }
    window.localStorage.setItem(
      storageKey,
      JSON.stringify({
        order: savedOrder ?? undefined,
        widths,
        hiddenIds,
      })
    );
  }, [defaultHiddenIds, hiddenIds, savedOrder, storageKey, widths]);

  const [dragOverlay, setDragOverlay] = useState<DragOverlayGeometry | null>(null);
  const [previewOrder, setPreviewOrder] = useState<string[] | null>(null);

  const cardRefs = useRef<Map<string, HTMLElement>>(new Map());
  const prevRectsRef = useRef<Map<string, { left: number; top: number }>>(new Map());
  const pendingOverlayPosRef = useRef<{ x: number; y: number } | null>(null);
  const rafIdRef = useRef<number | null>(null);

  const dragStateRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    offsetX: number;
    offsetY: number;
    width: number;
    height: number;
    spanClass: string;
    started: boolean;
    lastSwapAt: number;
    initialOrder: string[];
    currentOrder: string[];
  } | null>(null);

  const hiddenSet = useMemo(() => new Set(hiddenIds), [hiddenIds]);

  const visibleBlocks = useMemo(
    () => blocks.filter((b) => !hiddenSet.has(b.id)),
    [blocks, hiddenSet]
  );

  const orderedVisibleBlocks = useMemo(() => {
    const baseOrder = previewOrder ?? savedOrder;
    if (!baseOrder || baseOrder.length === 0) return visibleBlocks;
    const byId = new Map(visibleBlocks.map((b) => [b.id, b]));
    const next: ProfileBlockDef[] = [];
    for (const id of baseOrder) {
      const b = byId.get(id);
      if (b) next.push(b);
    }
    for (const b of visibleBlocks) {
      if (!baseOrder.includes(b.id)) next.push(b);
    }
    return next;
  }, [previewOrder, savedOrder, visibleBlocks]);

  const snapshotRects = (excludeId?: string | null) => {
    const map = new Map<string, { left: number; top: number }>();
    for (const [id, el] of cardRefs.current.entries()) {
      if (excludeId && id === excludeId) continue;
      const rect = el.getBoundingClientRect();
      map.set(id, { left: rect.left, top: rect.top });
    }
    prevRectsRef.current = map;
  };

  useLayoutEffect(() => {
    const prev = prevRectsRef.current;
    if (prev.size === 0) return;

    const draggingId = dragOverlay?.id ?? null;
    for (const [id, el] of cardRefs.current.entries()) {
      if (draggingId && id === draggingId) continue;
      const oldPos = prev.get(id);
      if (!oldPos) continue;
      const newRect = el.getBoundingClientRect();
      const dx = oldPos.left - newRect.left;
      const dy = oldPos.top - newRect.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;

      if (typeof el.animate === 'function') {
        if (typeof el.getAnimations === 'function') {
          for (const anim of el.getAnimations()) {
            anim.cancel();
          }
        }
        el.animate(
          [
            { transform: `translate3d(${dx}px, ${dy}px, 0)` },
            { transform: 'translate3d(0, 0, 0)' },
          ],
          {
            duration: 280,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          }
        );
      }
    }
    prevRectsRef.current = new Map();
  }, [orderedVisibleBlocks, widths, dragOverlay]);

  useEffect(() => {
    const applyFloatingTransform = () => {
      rafIdRef.current = null;
      const drag = dragStateRef.current;
      const pos = pendingOverlayPosRef.current;
      if (!drag || !pos) return;
      const floatingEl = cardRefs.current.get(drag.id);
      if (!floatingEl) return;
      floatingEl.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0) scale(1.012)`;
    };

    const handlePointerMove = (e: PointerEvent) => {
      const drag = dragStateRef.current;
      if (!drag) return;

      if (!drag.started) {
        if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 5) return;
        const cardEl = cardRefs.current.get(drag.id);
        const rect = cardEl?.getBoundingClientRect();
        if (!rect) return;
        drag.started = true;
        drag.width = rect.width;
        drag.height = rect.height;
        drag.offsetX = drag.startX - rect.left;
        drag.offsetY = drag.startY - rect.top;
        pendingOverlayPosRef.current = {
          x: e.clientX - drag.offsetX,
          y: e.clientY - drag.offsetY,
        };
        setDragOverlay({
          id: drag.id,
          width: rect.width,
          height: rect.height,
          initialLeft: e.clientX - drag.offsetX,
          initialTop: e.clientY - drag.offsetY,
          spanClass: drag.spanClass,
        });
        setPreviewOrder(drag.currentOrder);
        return;
      }

      // Smooth 60 FPS GPU-accelerated transform update outside React render cycle
      pendingOverlayPosRef.current = {
        x: e.clientX - drag.offsetX,
        y: e.clientY - drag.offsetY,
      };
      if (rafIdRef.current === null) {
        rafIdRef.current = requestAnimationFrame(applyFloatingTransform);
      }

      // 180ms cooldown + 15% inner core hysteresis to completely prevent swap jitter
      const now = performance.now();
      if (now - drag.lastSwapAt < 180) return;

      const activeIdx = drag.currentOrder.indexOf(drag.id);
      if (activeIdx === -1) return;

      let hoveredId: string | null = null;
      for (const candidateId of drag.currentOrder) {
        if (candidateId === drag.id) continue;
        const el = cardRefs.current.get(candidateId);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        const padX = Math.min(28, rect.width * 0.15);
        const padY = Math.min(24, rect.height * 0.15);
        if (
          e.clientX >= rect.left + padX &&
          e.clientX <= rect.right - padX &&
          e.clientY >= rect.top + padY &&
          e.clientY <= rect.bottom - padY
        ) {
          hoveredId = candidateId;
          break;
        }
      }

      if (hoveredId) {
        const targetIdx = drag.currentOrder.indexOf(hoveredId);
        if (targetIdx !== -1 && targetIdx !== activeIdx) {
          snapshotRects(drag.id);
          const updated = [...drag.currentOrder];
          const [moved] = updated.splice(activeIdx, 1);
          updated.splice(targetIdx, 0, moved);
          drag.currentOrder = updated;
          drag.lastSwapAt = now;
          setPreviewOrder(updated);
        }
      }
    };

    const handlePointerUp = () => {
      const drag = dragStateRef.current;
      if (!drag) return;
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      if (drag.started) {
        // Snapshot every card INCLUDING the floating overlay so it smoothly glides into its dropped slot
        snapshotRects(null);
      }
      const changed =
        drag.started &&
        drag.currentOrder.some((id, idx) => id !== drag.initialOrder[idx]);
      const finalOrder = drag.currentOrder;
      dragStateRef.current = null;
      pendingOverlayPosRef.current = null;
      setDragOverlay(null);
      setPreviewOrder(null);
      if (changed) {
        setSavedOrder((prevSaved) => {
          // Preserve hidden IDs ordering gracefully
          const visibleSet = new Set(finalOrder);
          const remaining = (prevSaved ?? []).filter((id) => !visibleSet.has(id));
          return [...finalOrder, ...remaining];
        });
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      if (rafIdRef.current !== null) cancelAnimationFrame(rafIdRef.current);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, []);

  const getSpanClass = (w: ProfileBlockWidth) => {
    if (w === 'q1') return 'vet-bento-span-q1';
    if (w === 'q2') return 'vet-bento-span-q2';
    if (w === 'q3') return 'vet-bento-span-q3';
    return 'vet-bento-span-q4';
  };

  const startCardDrag = (
    e: React.PointerEvent<HTMLElement>,
    blockId: string,
    spanClass: string
  ) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, textarea, select, [role="button"], [role="option"]')) {
      return;
    }
    const cardEl = cardRefs.current.get(blockId);
    const rect = cardEl?.getBoundingClientRect();
    const currentIds = orderedVisibleBlocks.map((b) => b.id);
    const fromGrip = Boolean(target?.closest('[data-block-drag-handle="true"]'));

    dragStateRef.current = {
      id: blockId,
      startX: e.clientX,
      startY: e.clientY,
      offsetX: rect ? e.clientX - rect.left : 24,
      offsetY: rect ? e.clientY - rect.top : 16,
      width: rect?.width ?? 320,
      height: rect?.height ?? 180,
      spanClass,
      started: fromGrip,
      lastSwapAt: 0,
      initialOrder: currentIds,
      currentOrder: currentIds,
    };

    if (fromGrip && rect) {
      pendingOverlayPosRef.current = { x: rect.left, y: rect.top };
      setDragOverlay({
        id: blockId,
        width: rect.width,
        height: rect.height,
        initialLeft: rect.left,
        initialTop: rect.top,
        spanClass,
      });
      setPreviewOrder(currentIds);
    }
  };

  const handleSetWidth = (blockId: string, nextWidth: ProfileBlockWidth) => {
    snapshotRects(null);
    setWidths((prev) => ({ ...prev, [blockId]: nextWidth }));
  };

  const toggleBlockVisibility = (blockId: string) => {
    snapshotRects(null);
    setHiddenIds((prev) =>
      prev.includes(blockId)
        ? prev.filter((id) => id !== blockId)
        : [...prev, blockId]
    );
  };

  const defaultVisibleIds = blocks.filter((b) => !b.defaultHidden).map((b) => b.id);
  const hiddenDiffersFromDefault =
    hiddenIds.length !== defaultHiddenIds.length ||
    hiddenIds.some((id) => !defaultHiddenIds.includes(id));

  const isCustomized =
    hiddenDiffersFromDefault ||
    Boolean(
      savedOrder &&
        orderedVisibleBlocks.some((b, idx) => b.id !== defaultVisibleIds[idx])
    ) ||
    blocks.some((b) => widths[b.id] !== undefined && widths[b.id] !== b.defaultWidth);

  const resetLayout = () => {
    snapshotRects(null);
    setSavedOrder(null);
    setWidths({});
    setHiddenIds(defaultHiddenIds);
    setPickerOpen(false);
  };

  const availableOptionalCount = blocks.filter(
    (b) => (b.removable !== false || b.defaultHidden) && hiddenSet.has(b.id)
  ).length;

  return (
    <div className="vet-bento-canvas">
      <div className="vet-bento-toolbar">
        <span className="vet-bento-hint">
          Přetažením za úchyt změníte pořadí · velikost (1/4 až 4/4) přepnete vpravo
        </span>

        <div className="vet-bento-toolbar-actions" ref={pickerWrapRef}>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            aria-expanded={pickerOpen}
            onClick={() => setPickerOpen((prev) => !prev)}
          >
            <Plus size={14} /> Přidat kartu
            {availableOptionalCount > 0 ? ` (${availableOptionalCount})` : ''}
          </Button>

          {isCustomized && (
            <Button type="button" size="sm" variant="secondary" onClick={resetLayout}>
              <RotateCcw size={14} /> Obnovit výchozí rozložení
            </Button>
          )}

          {pickerOpen && (
            <div className="vet-bento-picker-popover" role="dialog" aria-label="Karty přehledu">
              <div className="vet-bento-picker-header">
                <span>Přidat nebo skrýt karty přehledu</span>
                <button
                  type="button"
                  className="vet-bento-remove-btn"
                  aria-label="Zavřít výběr karet"
                  onClick={() => setPickerOpen(false)}
                >
                  <X size={14} />
                </button>
              </div>
              <div className="vet-bento-picker-list">
                {blocks.map((block) => {
                  const isVisible = !hiddenSet.has(block.id);
                  const canToggle = block.removable !== false || Boolean(block.defaultHidden);
                  return (
                    <button
                      key={block.id}
                      type="button"
                      disabled={!canToggle}
                      className={`vet-bento-picker-item ${
                        isVisible ? 'vet-bento-picker-item-active' : ''
                      }`.trim()}
                      style={!canToggle ? { opacity: 0.65, cursor: 'default' } : undefined}
                      onClick={() => canToggle && toggleBlockVisibility(block.id)}
                    >
                      <div style={{ minWidth: 0, display: 'grid', gap: 2 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span style={{ fontSize: 13.5, fontWeight: 600, color: '#1b1b1b' }}>
                            {block.title}
                          </span>
                          {block.badge && (
                            <span className="vet-bento-kpi-badge">{block.badge}</span>
                          )}
                        </div>
                        {block.description && (
                          <span style={{ fontSize: 12, color: 'var(--vet-text-muted)' }}>
                            {block.description}
                          </span>
                        )}
                      </div>
                      <span
                        style={{
                          width: 20,
                          height: 20,
                          borderRadius: 6,
                          border: isVisible ? '1px solid #6358de' : '1px solid #d1d5db',
                          background: isVisible ? '#6358de' : '#ffffff',
                          color: '#ffffff',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                          marginTop: 2,
                        }}
                      >
                        {isVisible && <Check size={13} />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      <div
        className="vet-bento-grid"
        style={{ userSelect: dragOverlay ? 'none' : undefined }}
      >
        {orderedVisibleBlocks.map((block) => {
          const effectiveWidth = widths[block.id] ?? block.defaultWidth;
          const spanClass = getSpanClass(effectiveWidth);
          const isFloating = dragOverlay?.id === block.id;
          const overlayPos = isFloating ? pendingOverlayPosRef.current : null;

          return (
            <React.Fragment key={block.id}>
              {isFloating && (
                <div
                  className={`vet-bento-placeholder ${spanClass}`}
                  style={{ height: dragOverlay.height }}
                  aria-hidden="true"
                />
              )}

              <section
                ref={(el) => {
                  if (el) cardRefs.current.set(block.id, el);
                  else cardRefs.current.delete(block.id);
                }}
                data-block-id={block.id}
                className={`vet-bento-card ${spanClass} ${
                  block.tone === 'cream' ? 'vet-bento-card-cream' : ''
                } ${isFloating ? 'vet-bento-floating-overlay' : ''}`.trim()}
                style={
                  isFloating
                    ? {
                        width: dragOverlay.width,
                        height: dragOverlay.height,
                        transform: `translate3d(${overlayPos?.x ?? dragOverlay.initialLeft}px, ${
                          overlayPos?.y ?? dragOverlay.initialTop
                        }px, 0) scale(1.012)`,
                      }
                    : undefined
                }
              >
                <div
                  className="vet-bento-card-header"
                  onPointerDown={(e) => startCardDrag(e, block.id, spanClass)}
                >
                  <div
                    className="vet-bento-drag-handle"
                    data-block-drag-handle="true"
                    title="Přetažením přesunete blok"
                  >
                    <GripVertical size={16} className="vet-bento-drag-grip" />
                    <span className="vet-bento-card-title-wrap">
                      <h3 className="vet-bento-card-title">{block.title}</h3>
                      {block.badge && (
                        <span className="vet-bento-kpi-badge">{block.badge}</span>
                      )}
                    </span>
                  </div>

                  <div className="vet-bento-header-controls">
                    {block.headerAction}
                    <div
                      className="vet-bento-size-pill"
                      role="group"
                      aria-label={`Šířka bloku ${block.title}`}
                    >
                      {WIDTH_OPTIONS.map((opt) => {
                        const active = effectiveWidth === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            title={opt.title}
                            aria-pressed={active}
                            className={`vet-bento-size-btn ${
                              active ? 'vet-bento-size-btn-active' : ''
                            }`.trim()}
                            onClick={() => handleSetWidth(block.id, opt.id)}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                    {(block.removable !== false || block.defaultHidden) && (
                      <button
                        type="button"
                        className="vet-bento-remove-btn"
                        title={`Skrýt kartu ${block.title}`}
                        aria-label={`Skrýt kartu ${block.title}`}
                        onClick={() => toggleBlockVisibility(block.id)}
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>
                </div>

                <div>{block.content}</div>
              </section>
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
};
