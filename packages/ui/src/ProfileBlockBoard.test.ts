import { describe, expect, it } from 'vitest';
import { computeBentoDropTarget, type BentoItemRectInput } from './ProfileBlockBoard.js';

const GRID_RECT = { left: 0, width: 1000 };

// Realistic 4-column layout with 18px gap:
// Col 1: 0..236, Col 2: 254..490, Col 3: 509..745, Col 4: 764..1000
const BASE_ORDER = ['billing', 'patients', 'kpi_health', 'history', 'about'];

function makeBaseItems(): BentoItemRectInput[] {
  return [
    { id: 'billing', left: 0, right: 1000, top: 0, bottom: 120, span: 4 },
    { id: 'patients', left: 0, right: 490, top: 140, bottom: 420, span: 2 },
    { id: 'kpi_health', left: 509, right: 745, top: 140, bottom: 320, span: 1 },
    { id: 'history', left: 0, right: 490, top: 440, bottom: 720, span: 2 },
    { id: 'about', left: 509, right: 745, top: 440, bottom: 780, span: 1 },
  ];
}

describe('computeBentoDropTarget (4-column quarter Bento drag-and-drop)', () => {
  it('moves a 1/4 card from Row 3 Col 3 into empty Row 2 Col 4 naturally after kpi_health', () => {
    const res = computeBentoDropTarget({
      currentOrder: BASE_ORDER,
      dragId: 'about',
      dragSpan: 1,
      pointerX: 880,
      pointerY: 220,
      gridRect: GRID_RECT,
      itemRects: makeBaseItems(),
      columns: 4,
    });

    expect(res.nextOrder).toEqual(['billing', 'patients', 'kpi_health', 'about', 'history']);
    expect(res.nextColStart).toBeUndefined();
  });

  it('places a 1/4 card into empty Row 3 Col 4 right of a 2/4 card by setting colStart=4', () => {
    const res = computeBentoDropTarget({
      currentOrder: BASE_ORDER,
      dragId: 'about',
      dragSpan: 1,
      pointerX: 880,
      pointerY: 560,
      gridRect: GRID_RECT,
      itemRects: makeBaseItems(),
      columns: 4,
    });

    expect(res.nextOrder).toEqual(BASE_ORDER);
    expect(res.nextColStart).toBe(4);
  });

  it('clears colStart back to undefined when dragging from Row 3 Col 4 back to Col 3', () => {
    const items = makeBaseItems().map((it) =>
      it.id === 'about' ? { ...it, left: 764, right: 1000 } : it
    );
    const res = computeBentoDropTarget({
      currentOrder: BASE_ORDER,
      dragId: 'about',
      dragSpan: 1,
      pointerX: 620,
      pointerY: 560,
      gridRect: GRID_RECT,
      itemRects: items,
      columns: 4,
      currentColStart: 4,
    });

    expect(res.nextOrder).toEqual(BASE_ORDER);
    expect(res.nextColStart).toBeUndefined();
  });

  it('pins colStart=1 when dropping a 1/4 card left of Row 3 while Row 2 Col 4 is open', () => {
    const res = computeBentoDropTarget({
      currentOrder: BASE_ORDER,
      dragId: 'about',
      dragSpan: 1,
      pointerX: 110,
      pointerY: 560,
      gridRect: GRID_RECT,
      itemRects: makeBaseItems(),
      columns: 4,
    });

    expect(res.nextOrder).toEqual(['billing', 'patients', 'kpi_health', 'about', 'history']);
    expect(res.nextColStart).toBe(1);
  });

  it('inserts a 1/4 card before kpi_health when dropped onto the left half of kpi_health', () => {
    const res = computeBentoDropTarget({
      currentOrder: BASE_ORDER,
      dragId: 'about',
      dragSpan: 1,
      pointerX: 540,
      pointerY: 220,
      gridRect: GRID_RECT,
      itemRects: makeBaseItems(),
      columns: 4,
    });

    expect(res.nextOrder).toEqual(['billing', 'patients', 'about', 'kpi_health', 'history']);
    expect(res.nextColStart).toBeUndefined();
  });
});
