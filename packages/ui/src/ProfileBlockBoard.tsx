import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { GripVertical, RotateCcw } from 'lucide-react';
import { Button } from './components.js';

export type ProfileBlockWidth = 'narrow' | 'half' | 'full';

export interface ProfileBlockDef {
  id: string;
  title: string;
  defaultWidth: ProfileBlockWidth;
  headerAction?: React.ReactNode;
  tone?: 'default' | 'cream';
  content: React.ReactNode;
}

interface StoredBoardLayout {
  order?: string[];
  widths?: Record<string, ProfileBlockWidth>;
}

const WIDTH_OPTIONS: Array<{ id: ProfileBlockWidth; label: string; title: string }> = [
  { id: 'narrow', label: '1/3', title: 'Úzký blok (1/3 šířky)' },
  { id: 'half', label: '1/2', title: 'Poloviční blok (1/2 šířky)' },
  { id: 'full', label: 'Plná', title: 'Plná šířka řádku' },
];

function isValidWidth(val: unknown): val is ProfileBlockWidth {
  return val === 'narrow' || val === 'half' || val === 'full';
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

export const ProfileBlockBoard: React.FC<{
  storageKey: string;
  blocks: ProfileBlockDef[];
}> = ({ storageKey, blocks }) => {
  const [savedOrder, setSavedOrder] = useState<string[] | null>(() => {
    const stored = loadStoredLayout(storageKey);
    return Array.isArray(stored.order) ? stored.order : null;
  });
  const [widths, setWidths] = useState<Record<string, ProfileBlockWidth>>(() => {
    const stored = loadStoredLayout(storageKey);
    if (!stored.widths || typeof stored.widths !== 'object') return {};
    const clean: Record<string, ProfileBlockWidth> = {};
    for (const [k, v] of Object.entries(stored.widths)) {
      if (isValidWidth(v)) clean[k] = v;
    }
    return clean;
  });

  // Reload stored customization cleanly if storageKey changes (e.g. navigating Client <-> Patient)
  useEffect(() => {
    const stored = loadStoredLayout(storageKey);
    setSavedOrder(Array.isArray(stored.order) ? stored.order : null);
    const clean: Record<string, ProfileBlockWidth> = {};
    if (stored.widths && typeof stored.widths === 'object') {
      for (const [k, v] of Object.entries(stored.widths)) {
        if (isValidWidth(v)) clean[k] = v;
      }
    }
    setWidths(clean);
  }, [storageKey]);

  // Persist order + widths
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!savedOrder && Object.keys(widths).length === 0) {
      window.localStorage.removeItem(storageKey);
      return;
    }
    window.localStorage.setItem(
      storageKey,
      JSON.stringify({
        order: savedOrder ?? undefined,
        widths,
      })
    );
  }, [savedOrder, storageKey, widths]);

  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [previewOrder, setPreviewOrder] = useState<string[] | null>(null);

  const cardRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const prevRectsRef = useRef<Map<string, { left: number; top: number }>>(new Map());
  const dragStateRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    started: boolean;
    initialOrder: string[];
    currentOrder: string[];
  } | null>(null);

  const orderedBlocks = useMemo(() => {
    const baseOrder = previewOrder ?? savedOrder;
    if (!baseOrder || baseOrder.length === 0) return blocks;
    const byId = new Map(blocks.map((b) => [b.id, b]));
    const next: ProfileBlockDef[] = [];
    for (const id of baseOrder) {
      const b = byId.get(id);
      if (b) next.push(b);
    }
    for (const b of blocks) {
      if (!baseOrder.includes(b.id)) next.push(b);
    }
    return next;
  }, [blocks, previewOrder, savedOrder]);

  const snapshotRects = () => {
    const map = new Map<string, { left: number; top: number }>();
    for (const [id, el] of cardRefs.current.entries()) {
      const rect = el.getBoundingClientRect();
      map.set(id, { left: rect.left, top: rect.top });
    }
    prevRectsRef.current = map;
  };

  useLayoutEffect(() => {
    const prev = prevRectsRef.current;
    if (prev.size === 0) return;

    for (const [id, el] of cardRefs.current.entries()) {
      const oldPos = prev.get(id);
      if (!oldPos) continue;
      const newRect = el.getBoundingClientRect();
      const dx = oldPos.left - newRect.left;
      const dy = oldPos.top - newRect.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;

      el.style.transition = 'none';
      el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
      void el.getBoundingClientRect();
      requestAnimationFrame(() => {
        el.style.transition = 'transform 240ms cubic-bezier(0.2, 0.8, 0.2, 1)';
        el.style.transform = 'translate3d(0, 0, 0)';
        window.setTimeout(() => {
          el.style.transition = '';
          el.style.transform = '';
        }, 260);
      });
    }
    prevRectsRef.current = new Map();
  }, [orderedBlocks, widths]);

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const drag = dragStateRef.current;
      if (!drag) return;

      if (!drag.started) {
        if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 4) return;
        drag.started = true;
        setDraggingId(drag.id);
        setPreviewOrder(drag.currentOrder);
      }

      const activeIdx = drag.currentOrder.indexOf(drag.id);
      if (activeIdx === -1) return;

      // Find which other card's bounding box contains the pointer
      let hoveredId: string | null = null;
      for (const candidateId of drag.currentOrder) {
        if (candidateId === drag.id) continue;
        const el = cardRefs.current.get(candidateId);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (
          e.clientX >= rect.left &&
          e.clientX <= rect.right &&
          e.clientY >= rect.top &&
          e.clientY <= rect.bottom
        ) {
          hoveredId = candidateId;
          break;
        }
      }

      if (hoveredId) {
        const targetIdx = drag.currentOrder.indexOf(hoveredId);
        if (targetIdx !== -1 && targetIdx !== activeIdx) {
          snapshotRects();
          const updated = [...drag.currentOrder];
          const [moved] = updated.splice(activeIdx, 1);
          updated.splice(targetIdx, 0, moved);
          drag.currentOrder = updated;
          setPreviewOrder(updated);
        }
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
        setSavedOrder(finalOrder);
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
  }, []);

  const startCardDrag = (e: React.PointerEvent<HTMLElement>, blockId: string) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, textarea, select, [role="button"], [role="option"]')) {
      return;
    }
    const currentIds = orderedBlocks.map((b) => b.id);
    const fromGrip = Boolean(target?.closest('[data-block-drag-handle="true"]'));
    dragStateRef.current = {
      id: blockId,
      startX: e.clientX,
      startY: e.clientY,
      started: fromGrip,
      initialOrder: currentIds,
      currentOrder: currentIds,
    };
    if (fromGrip) {
      setDraggingId(blockId);
      setPreviewOrder(currentIds);
    }
  };

  const handleSetWidth = (blockId: string, nextWidth: ProfileBlockWidth) => {
    snapshotRects();
    setWidths((prev) => ({ ...prev, [blockId]: nextWidth }));
  };

  const defaultIds = blocks.map((b) => b.id);
  const isCustomized =
    Boolean(
      savedOrder &&
        orderedBlocks.some((b, idx) => b.id !== defaultIds[idx])
    ) ||
    blocks.some((b) => widths[b.id] !== undefined && widths[b.id] !== b.defaultWidth);

  const resetLayout = () => {
    snapshotRects();
    setSavedOrder(null);
    setWidths({});
  };

  return (
    <div className="vet-bento-canvas">
      <div className="vet-bento-toolbar">
        <span className="vet-bento-hint">
          Přetažením za úchyt změníte pořadí · šířku bloku přepnete vpravo
        </span>
        {isCustomized && (
          <Button type="button" size="sm" variant="secondary" onClick={resetLayout}>
            <RotateCcw size={14} /> Obnovit výchozí rozložení
          </Button>
        )}
      </div>

      <div
        className="vet-bento-grid"
        style={{ userSelect: draggingId ? 'none' : undefined }}
      >
        {orderedBlocks.map((block) => {
          const effectiveWidth = widths[block.id] ?? block.defaultWidth;
          const spanClass =
            effectiveWidth === 'full'
              ? 'vet-bento-span-full'
              : effectiveWidth === 'narrow'
                ? 'vet-bento-span-narrow'
                : 'vet-bento-span-half';
          const isDragging = draggingId === block.id;

          return (
            <section
              key={block.id}
              ref={(el) => {
                if (el) cardRefs.current.set(block.id, el as HTMLDivElement);
                else cardRefs.current.delete(block.id);
              }}
              data-block-id={block.id}
              className={`vet-bento-card ${spanClass} ${
                block.tone === 'cream' ? 'vet-bento-card-cream' : ''
              } ${isDragging ? 'vet-bento-card-dragging' : ''}`.trim()}
            >
              <div
                className="vet-bento-card-header"
                onPointerDown={(e) => startCardDrag(e, block.id)}
              >
                <div
                  className="vet-bento-drag-handle"
                  data-block-drag-handle="true"
                  title="Přetažením přesunete blok"
                >
                  <GripVertical size={16} className="vet-bento-drag-grip" />
                  <h3 className="vet-bento-card-title">{block.title}</h3>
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
                </div>
              </div>

              <div>{block.content}</div>
            </section>
          );
        })}
      </div>
    </div>
  );
};
