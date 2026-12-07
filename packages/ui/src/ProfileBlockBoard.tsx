import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Check, GripVertical, Plus, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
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

export interface BentoItemRectInput {
  id: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
  span: number;
}

export interface BentoDropResult {
  nextOrder: string[];
  nextColStart: number | undefined;
}

interface StoredBoardLayout {
  order?: string[];
  widths?: Record<string, string>;
  hiddenIds?: string[];
  colStarts?: Record<string, number>;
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

export function widthToSpan(w: ProfileBlockWidth): number {
  if (w === 'q1') return 1;
  if (w === 'q2') return 2;
  if (w === 'q3') return 3;
  return 4;
}

function clampNum(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function sanitizeColStarts(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object') return {};
  const clean: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 4) {
      clean[k] = v;
    }
  }
  return clean;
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

/**
 * Computes the next visual order and optional CSS grid column-start for a dragged Bento card,
 * supporting drops onto empty grid tracks (including the rightmost 4th column).
 */
export function computeBentoDropTarget(params: {
  currentOrder: string[];
  dragId: string;
  dragSpan: number;
  pointerX: number;
  pointerY: number;
  gridRect: { left: number; width: number };
  itemRects: BentoItemRectInput[];
  columns: number;
  currentColStart?: number;
}): BentoDropResult {
  const {
    currentOrder,
    dragId,
    dragSpan,
    pointerX,
    pointerY,
    gridRect,
    itemRects,
    columns,
    currentColStart,
  } = params;

  if (gridRect.width <= 0 || columns <= 0 || itemRects.length === 0) {
    return { nextOrder: currentOrder, nextColStart: currentColStart };
  }

  const clampedSpan = clampNum(dragSpan, 1, columns);
  const colStep = gridRect.width / columns;
  const hoverCol = clampNum(Math.floor((pointerX - gridRect.left) / colStep) + 1, 1, columns);
  const clampedHoverStart = clampNum(hoverCol, 1, Math.max(1, columns - clampedSpan + 1));

  type EnrichedItem = BentoItemRectInput & {
    colStart: number;
    colEnd: number;
  };

  const enriched: EnrichedItem[] = itemRects.map((item) => {
    const span = clampNum(item.span, 1, columns);
    const colStart = clampNum(
      Math.round((item.left - gridRect.left) / colStep) + 1,
      1,
      Math.max(1, columns - span + 1)
    );
    const colEnd = clampNum(colStart + span - 1, colStart, columns);
    return { ...item, span, colStart, colEnd };
  });

  enriched.sort((a, b) => (Math.abs(a.top - b.top) <= 18 ? a.left - b.left : a.top - b.top));

  interface VisualRow {
    top: number;
    bottom: number;
    items: EnrichedItem[];
  }

  const rows: VisualRow[] = [];
  for (const item of enriched) {
    const last = rows[rows.length - 1];
    if (!last || Math.abs(item.top - last.top) > 18) {
      rows.push({ top: item.top, bottom: item.bottom, items: [item] });
    } else {
      last.items.push(item);
      last.bottom = Math.max(last.bottom, item.bottom);
    }
  }

  for (const row of rows) {
    row.items.sort((a, b) => a.left - b.left);
  }

  const othersOrder = currentOrder.filter((id) => id !== dragId);

  if (pointerY < rows[0].top - 9) {
    return {
      nextOrder: [dragId, ...othersOrder],
      nextColStart: columns === 4 && clampedHoverStart > 1 ? clampedHoverStart : undefined,
    };
  }

  if (pointerY > rows[rows.length - 1].bottom + 9) {
    return {
      nextOrder: [...othersOrder, dragId],
      nextColStart: columns === 4 && clampedHoverStart > 1 ? clampedHoverStart : undefined,
    };
  }

  let targetRowIndex = rows.findIndex(
    (row) => pointerY >= row.top - 9 && pointerY <= row.bottom + 9
  );
  if (targetRowIndex === -1) {
    let bestDist = Infinity;
    rows.forEach((row, idx) => {
      const dist = Math.min(Math.abs(pointerY - row.top), Math.abs(pointerY - row.bottom));
      if (dist < bestDist) {
        bestDist = dist;
        targetRowIndex = idx;
      }
    });
  }
  if (targetRowIndex === -1) targetRowIndex = 0;

  const targetRow = rows[targetRowIndex];
  const stationaryInRow = targetRow.items.filter((it) => it.id !== dragId);
  const dragInSameRow = targetRow.items.find((it) => it.id === dragId);

  if (stationaryInRow.length === 0) {
    return {
      nextOrder: currentOrder,
      nextColStart: columns === 4 && clampedHoverStart > 1 ? clampedHoverStart : undefined,
    };
  }

  let beforeItem: EnrichedItem | undefined;
  let afterItem: EnrichedItem | undefined;

  for (const item of stationaryInRow) {
    const centerX = (item.left + item.right) / 2;
    const deadzone = (item.right - item.left) * 0.1;
    let goBefore: boolean;
    if (pointerX < centerX - deadzone) {
      goBefore = true;
    } else if (pointerX > centerX + deadzone) {
      goBefore = false;
    } else if (dragInSameRow) {
      goBefore = dragInSameRow.left < item.left;
    } else {
      goBefore = pointerX < centerX;
    }

    if (goBefore) {
      beforeItem = item;
      break;
    } else {
      afterItem = item;
    }
  }

  let insertIdx: number;
  if (beforeItem) {
    const idx = othersOrder.indexOf(beforeItem.id);
    insertIdx = idx === -1 ? othersOrder.length : idx;
  } else if (afterItem) {
    const idx = othersOrder.indexOf(afterItem.id);
    insertIdx = idx === -1 ? othersOrder.length : idx + 1;
  } else {
    insertIdx = othersOrder.length;
  }

  const nextOrder = [...othersOrder];
  nextOrder.splice(insertIdx, 0, dragId);

  let nextColStart: number | undefined;
  if (columns === 4) {
    if (beforeItem && !afterItem && targetRowIndex > 0) {
      const prevRowItems = rows[targetRowIndex - 1].items.filter((it) => it.id !== dragId);
      const prevRowMaxColEnd =
        prevRowItems.length > 0 ? Math.max(...prevRowItems.map((it) => it.colEnd)) : 4;
      if (4 - prevRowMaxColEnd >= clampedSpan) {
        nextColStart = clampedHoverStart;
      } else if (
        clampedHoverStart > 1 &&
        clampedHoverStart + clampedSpan - 1 < beforeItem.colStart
      ) {
        nextColStart = clampedHoverStart;
      }
    } else if (afterItem) {
      const naturalCol = afterItem.colEnd + 1;
      if (
        naturalCol + clampedSpan - 1 <= columns &&
        !beforeItem &&
        clampedHoverStart > naturalCol
      ) {
        nextColStart = clampedHoverStart;
      }
    }
  }

  return { nextOrder, nextColStart };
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

  const [colStarts, setColStarts] = useState<Record<string, number>>(() =>
    sanitizeColStarts(loadStoredLayout(storageKey).colStarts)
  );

  const [hiddenIds, setHiddenIds] = useState<string[]>(() => {
    const stored = loadStoredLayout(storageKey);
    if (Array.isArray(stored.hiddenIds)) return stored.hiddenIds;
    return getDefaultHiddenSet(blocks);
  });

  const [editMode, setEditMode] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerWrapRef = useRef<HTMLDivElement | null>(null);

  const exitEditMode = () => {
    setPickerOpen(false);
    setEditMode(false);
    dragStateRef.current = null;
    pendingOverlayPosRef.current = null;
    setDragOverlay(null);
    setPreviewOrder(null);
    setPreviewColStarts(null);
  };

  useEffect(() => {
    if (!editMode || pickerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        exitEditMode();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [editMode, pickerOpen]);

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
    setColStarts(sanitizeColStarts(stored.colStarts));
    setHiddenIds(
      Array.isArray(stored.hiddenIds) ? stored.hiddenIds : getDefaultHiddenSet(blocks)
    );
    setPickerOpen(false);
    setEditMode(false);
  }, [storageKey]);

  // Persist order + widths + hiddenIds + colStarts
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const hiddenMatchesDefault =
      hiddenIds.length === defaultHiddenIds.length &&
      hiddenIds.every((id) => defaultHiddenIds.includes(id));

    if (
      !savedOrder &&
      Object.keys(widths).length === 0 &&
      Object.keys(colStarts).length === 0 &&
      hiddenMatchesDefault
    ) {
      window.localStorage.removeItem(storageKey);
      return;
    }
    window.localStorage.setItem(
      storageKey,
      JSON.stringify({
        order: savedOrder ?? undefined,
        widths,
        colStarts: Object.keys(colStarts).length > 0 ? colStarts : undefined,
        hiddenIds,
      })
    );
  }, [colStarts, defaultHiddenIds, hiddenIds, savedOrder, storageKey, widths]);

  const [dragOverlay, setDragOverlay] = useState<DragOverlayGeometry | null>(null);
  const [previewOrder, setPreviewOrder] = useState<string[] | null>(null);
  const [previewColStarts, setPreviewColStarts] = useState<Record<string, number> | null>(null);

  const gridRef = useRef<HTMLDivElement | null>(null);
  const placeholderRef = useRef<HTMLDivElement | null>(null);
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
    dragSpan: number;
    started: boolean;
    lastSwapAt: number;
    initialOrder: string[];
    currentOrder: string[];
    initialColStarts: Record<string, number>;
    currentColStarts: Record<string, number>;
  } | null>(null);

  const hiddenSet = useMemo(() => new Set(hiddenIds), [hiddenIds]);

  const visibleBlocks = useMemo(
    () => blocks.filter((b) => !hiddenSet.has(b.id)),
    [blocks, hiddenSet]
  );

  const blockSpanMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const b of blocks) {
      map.set(b.id, widthToSpan(widths[b.id] ?? b.defaultWidth));
    }
    return map;
  }, [blocks, widths]);
  const blockSpanMapRef = useRef(blockSpanMap);
  blockSpanMapRef.current = blockSpanMap;

  const effectiveColStarts = previewColStarts ?? colStarts;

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
  }, [orderedVisibleBlocks, widths, effectiveColStarts, dragOverlay]);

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

    const getGridColumnsCount = (gridEl: HTMLDivElement): number => {
      if (typeof window !== 'undefined') {
        const computed = window.getComputedStyle(gridEl).gridTemplateColumns.trim();
        if (computed && computed !== 'none') {
          const trackCount = computed.split(/\s+/).length;
          if (trackCount === 1 || trackCount === 2 || trackCount === 4) {
            return trackCount;
          }
        }
        if (window.innerWidth <= 720) return 1;
        if (window.innerWidth <= 1180) return 2;
      }
      return 4;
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
        setPreviewColStarts(drag.currentColStarts);
        return;
      }

      pendingOverlayPosRef.current = {
        x: e.clientX - drag.offsetX,
        y: e.clientY - drag.offsetY,
      };
      if (rafIdRef.current === null) {
        rafIdRef.current = requestAnimationFrame(applyFloatingTransform);
      }

      const now = performance.now();
      if (now - drag.lastSwapAt < 160) return;

      const gridEl = gridRef.current;
      if (!gridEl) return;
      const gridRect = gridEl.getBoundingClientRect();
      const columns = getGridColumnsCount(gridEl);

      const itemRects: BentoItemRectInput[] = [];
      for (const id of drag.currentOrder) {
        const el = id === drag.id ? placeholderRef.current : cardRefs.current.get(id);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        itemRects.push({
          id,
          left: r.left,
          right: r.right,
          top: r.top,
          bottom: r.bottom,
          span: blockSpanMapRef.current.get(id) ?? 2,
        });
      }

      if (itemRects.length === 0) return;

      const { nextOrder, nextColStart } = computeBentoDropTarget({
        currentOrder: drag.currentOrder,
        dragId: drag.id,
        dragSpan: drag.dragSpan,
        pointerX: e.clientX,
        pointerY: e.clientY,
        gridRect: { left: gridRect.left, width: gridRect.width },
        itemRects,
        columns,
        currentColStart: drag.currentColStarts[drag.id],
      });

      const orderChanged =
        nextOrder.length !== drag.currentOrder.length ||
        nextOrder.some((id, idx) => id !== drag.currentOrder[idx]);
      const colStartChanged = drag.currentColStarts[drag.id] !== nextColStart;

      if (orderChanged || colStartChanged) {
        snapshotRects(drag.id);
        drag.lastSwapAt = now;
        if (orderChanged) {
          drag.currentOrder = nextOrder;
          setPreviewOrder(nextOrder);
        }
        if (colStartChanged) {
          const updatedColStarts = { ...drag.currentColStarts };
          if (nextColStart === undefined) {
            delete updatedColStarts[drag.id];
          } else {
            updatedColStarts[drag.id] = nextColStart;
          }
          drag.currentColStarts = updatedColStarts;
          setPreviewColStarts(updatedColStarts);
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
        snapshotRects(null);
      }
      const orderChanged =
        drag.started &&
        (drag.currentOrder.length !== drag.initialOrder.length ||
          drag.currentOrder.some((id, idx) => id !== drag.initialOrder[idx]));

      const allColKeys = new Set([
        ...Object.keys(drag.initialColStarts),
        ...Object.keys(drag.currentColStarts),
      ]);
      const colStartsChanged =
        drag.started &&
        Array.from(allColKeys).some(
          (k) => drag.initialColStarts[k] !== drag.currentColStarts[k]
        );

      const finalOrder = drag.currentOrder;
      const finalColStarts = drag.currentColStarts;
      dragStateRef.current = null;
      pendingOverlayPosRef.current = null;
      setDragOverlay(null);
      setPreviewOrder(null);
      setPreviewColStarts(null);

      if (orderChanged) {
        setSavedOrder((prevSaved) => {
          const visibleSet = new Set(finalOrder);
          const remaining = (prevSaved ?? []).filter((id) => !visibleSet.has(id));
          return [...finalOrder, ...remaining];
        });
      }
      if (colStartsChanged) {
        setColStarts(finalColStarts);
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
    spanClass: string,
    dragSpan: number
  ) => {
    if (!editMode || e.button !== 0) return;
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
      dragSpan,
      started: fromGrip,
      lastSwapAt: 0,
      initialOrder: currentIds,
      currentOrder: currentIds,
      initialColStarts: colStarts,
      currentColStarts: colStarts,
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
      setPreviewColStarts(colStarts);
    }
  };

  const handleSetWidth = (blockId: string, nextWidth: ProfileBlockWidth) => {
    snapshotRects(null);
    setWidths((prev) => ({ ...prev, [blockId]: nextWidth }));
    setColStarts((prev) => {
      const existing = prev[blockId];
      if (existing === undefined) return prev;
      const nextSpan = widthToSpan(nextWidth);
      const next = { ...prev };
      if (nextSpan === 4) {
        delete next[blockId];
        return next;
      }
      const maxStart = 5 - nextSpan;
      if (existing > maxStart) {
        if (maxStart <= 1) delete next[blockId];
        else next[blockId] = maxStart;
      }
      return next;
    });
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
    Object.keys(colStarts).length > 0 ||
    Boolean(
      savedOrder &&
        orderedVisibleBlocks.some((b, idx) => b.id !== defaultVisibleIds[idx])
    ) ||
    blocks.some((b) => widths[b.id] !== undefined && widths[b.id] !== b.defaultWidth);

  const resetLayout = () => {
    snapshotRects(null);
    setSavedOrder(null);
    setWidths({});
    setColStarts({});
    setHiddenIds(defaultHiddenIds);
    setPickerOpen(false);
  };

  const availableOptionalCount = blocks.filter(
    (b) => (b.removable !== false || b.defaultHidden) && hiddenSet.has(b.id)
  ).length;

  return (
    <div className={`vet-bento-canvas ${editMode ? 'vet-bento-canvas-editing' : ''}`.trim()}>
      {!editMode ? (
        <div className="vet-bento-toolbar vet-bento-toolbar-view">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => setEditMode(true)}
          >
            <SlidersHorizontal size={14} /> Upravit rozložení
          </Button>
        </div>
      ) : (
        <div className="vet-bento-toolbar">
          <span className="vet-bento-hint">
            <span className="vet-bento-edit-pill">Úprava rozložení</span> · přetáhněte karty nebo změňte jejich šířku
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
                <RotateCcw size={14} /> Obnovit výchozí
              </Button>
            )}

            <Button type="button" size="sm" variant="primary" onClick={exitEditMode}>
              <Check size={14} /> Hotovo
            </Button>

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
      )}

      <div
        ref={gridRef}
        className="vet-bento-grid"
        style={{ userSelect: dragOverlay ? 'none' : undefined }}
      >
        {orderedVisibleBlocks.map((block) => {
          const effectiveWidth = widths[block.id] ?? block.defaultWidth;
          const spanClass = getSpanClass(effectiveWidth);
          const dragSpan = widthToSpan(effectiveWidth);
          const effectiveColStart = effectiveColStarts[block.id];
          const isFloating = dragOverlay?.id === block.id;
          const overlayPos = isFloating ? pendingOverlayPosRef.current : null;

          const colStartStyle =
            effectiveColStart !== undefined
              ? ({ '--vet-col-start': String(effectiveColStart) } as React.CSSProperties)
              : undefined;

          return (
            <React.Fragment key={block.id}>
              {isFloating && (
                <div
                  ref={placeholderRef}
                  className={`vet-bento-placeholder ${spanClass}`}
                  style={{
                    height: dragOverlay.height,
                    ...(colStartStyle ?? {}),
                  }}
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
                    : colStartStyle
                }
              >
                <div
                  className={`vet-bento-card-header ${
                    editMode ? '' : 'vet-bento-card-header-static'
                  }`.trim()}
                  onPointerDown={
                    editMode ? (e) => startCardDrag(e, block.id, spanClass, dragSpan) : undefined
                  }
                >
                  {editMode ? (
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
                  ) : (
                    <span className="vet-bento-card-title-wrap">
                      <h3 className="vet-bento-card-title">{block.title}</h3>
                      {block.badge && (
                        <span className="vet-bento-kpi-badge">{block.badge}</span>
                      )}
                    </span>
                  )}

                  {(editMode || block.headerAction) && (
                    <div className="vet-bento-header-controls">
                      {block.headerAction}
                      {editMode && (
                        <>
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
                        </>
                      )}
                    </div>
                  )}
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
