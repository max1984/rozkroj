import { describe, it, expect } from 'vitest';
import { disjointRects, subtractRect } from './disjointRects';
import { runOptimizer } from './optimizer';
import type { FreeRect } from '../types';

const area = (r: FreeRect) => r.width * r.height;

function overlaps(a: FreeRect, b: FreeRect) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

describe('subtractRect', () => {
  it('returns the rectangle unchanged when there is no overlap', () => {
    const a = { x: 0, y: 0, width: 10, height: 10 };
    expect(subtractRect(a, { x: 10, y: 0, width: 5, height: 5 })).toEqual([a]);
  });

  it('removes a shared corner and keeps the longer strip whole', () => {
    // bottom strip 0..100 × 50..60 minus the right strip's corner 80..100 × 0..60
    const parts = subtractRect({ x: 0, y: 50, width: 100, height: 10 }, { x: 80, y: 0, width: 20, height: 60 });
    expect(parts).toEqual([{ x: 0, y: 50, width: 80, height: 10 }]);
  });

  it('covers exactly the area outside the subtracted rectangle', () => {
    const a = { x: 0, y: 0, width: 10, height: 10 };
    const parts = subtractRect(a, { x: 3, y: 4, width: 2, height: 3 });
    expect(parts.reduce((s, r) => s + area(r), 0)).toBe(100 - 6);
    for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) expect(overlaps(parts[i], parts[j])).toBe(false);
  });
});

describe('disjointRects', () => {
  it('turns the MaxRects L-shape (right strip + bottom strip) into two separate pieces', () => {
    const right = { x: 1586, y: 0, width: 1214, height: 2070 };
    const bottom = { x: 0, y: 870, width: 2800, height: 1200 };
    const result = disjointRects([right, bottom]);
    expect(result).toHaveLength(2);
    expect(overlaps(result[0], result[1])).toBe(false);
    // Together they cover the L exactly once: no material counted twice.
    expect(result.reduce((s, r) => s + area(r), 0)).toBe(area(right) + area(bottom) - 1214 * 1200);
  });

  it('drops pieces smaller than the minimum area', () => {
    expect(disjointRects([{ x: 0, y: 0, width: 5, height: 5 }], 100)).toEqual([]);
  });

  it('never returns overlapping offcuts from a real MaxRects layout', () => {
    // One piece in the corner leaves MaxRects with an overlapping right strip and bottom strip.
    const result = runOptimizer(
      [{
        id: 'p1', name: 'A', materialId: 'm1', width: 1586, height: 870, quantity: 1, grain: 'none',
        rotationAllowed: false, priority: false, edgeBanding: { top: false, right: false, bottom: false, left: false }, color: '#000',
      }],
      [{ id: 'm1', name: 'Płyta', color: '#222', size: { label: 'S', width: 2800, height: 2070 }, pricePerSheet: 100 }],
      [],
      { sawKerf: 0, freshEdge: false, freshEdgeTrim: 0 },
      'maxrects',
    );
    const free = result.sheets[0].freeRects;
    expect(free.length).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < free.length; i++) {
      for (let j = i + 1; j < free.length; j++) expect(overlaps(free[i], free[j])).toBe(false);
    }
    // Free area equals the sheet minus the piece: nothing counted twice, nothing lost.
    expect(free.reduce((s, r) => s + area(r), 0)).toBe(2800 * 2070 - 1586 * 870);
  });
});
