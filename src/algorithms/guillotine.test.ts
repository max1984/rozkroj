import { describe, expect, it } from 'vitest';
import { findGuillotinePlacement, placeGuillotine } from './guillotine';
import { runOptimizer } from './optimizer';
import type { CuttingSettings, FreeRect, MaterialStock, PieceDefinition } from '../types';

interface Box { x: number; y: number; width: number; height: number }

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

function anyOverlap(boxes: Box[]): boolean {
  return boxes.some((a, i) => boxes.some((b, j) => i < j && overlaps(a, b)));
}

/** True when the boxes can be separated by recursive straight edge-to-edge cuts. */
function isGuillotineCuttable(boxes: Box[]): boolean {
  if (boxes.length <= 1) return true;
  for (const axis of ['x', 'y'] as const) {
    const size = axis === 'x' ? 'width' : 'height';
    for (const b of boxes) {
      const cut = b[axis] + b[size];
      const before = boxes.filter(o => o[axis] + o[size] <= cut);
      const after = boxes.filter(o => o[axis] >= cut);
      if (before.length > 0 && after.length > 0 && before.length + after.length === boxes.length) {
        return isGuillotineCuttable(before) && isGuillotineCuttable(after);
      }
    }
  }
  return false;
}

function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

describe('placeGuillotine', () => {
  it('keeps the longer leftover whole: 900 mm beside vs 60 mm below → full-height strip on the right', () => {
    const next = placeGuillotine([{ x: 0, y: 0, width: 1000, height: 100 }], 0, 100, 40);
    expect(next).toEqual([
      { x: 100, y: 0, width: 900, height: 100 },
      { x: 0, y: 40, width: 100, height: 60 },
    ]);
  });

  it('cuts across the full width when the leftover beside the piece is the shorter one', () => {
    const next = placeGuillotine([{ x: 0, y: 0, width: 150, height: 1000 }], 0, 100, 40);
    expect(next).toEqual([
      { x: 100, y: 0, width: 50, height: 40 },
      { x: 0, y: 40, width: 150, height: 960 },
    ]);
  });

  it('keeps the full height on the right when the vertical leftover is the shorter one', () => {
    const next = placeGuillotine([{ x: 0, y: 0, width: 300, height: 1000 }], 0, 100, 900);
    expect(next).toEqual([
      { x: 100, y: 0, width: 200, height: 1000 },
      { x: 0, y: 900, width: 100, height: 100 },
    ]);
  });

  it('drops zero-area leftovers and leaves the other free rects untouched', () => {
    const other: FreeRect = { x: 500, y: 0, width: 50, height: 50 };
    const next = placeGuillotine([{ x: 0, y: 0, width: 100, height: 100 }, other], 0, 100, 100);
    expect(next).toEqual([other]);
  });
});

describe('findGuillotinePlacement', () => {
  it('returns null when nothing fits, in either orientation', () => {
    expect(findGuillotinePlacement([{ x: 0, y: 0, width: 100, height: 50 }], 120, 40, true, 0)).toBeNull();
  });

  it('rotates when only the rotated piece fits, and never when rotation is not allowed', () => {
    const rects = [{ x: 0, y: 0, width: 50, height: 200 }];
    expect(findGuillotinePlacement(rects, 150, 40, true, 0)).toEqual({ rectIndex: 0, x: 0, y: 0, rotated: true });
    expect(findGuillotinePlacement(rects, 150, 40, false, 0)).toBeNull();
  });

  it('includes the kerf in the fit check', () => {
    const rects = [{ x: 0, y: 0, width: 100, height: 100 }];
    expect(findGuillotinePlacement(rects, 97, 97, false, 3)).not.toBeNull();
    expect(findGuillotinePlacement(rects, 98, 97, false, 3)).toBeNull();
  });
});

describe('runOptimizer with the guillotine algorithm', () => {
  const settings: CuttingSettings = { sawKerf: 4, freshEdge: true, freshEdgeTrim: 10 };
  const mat: MaterialStock = { id: 'm1', name: 'Płyta', color: '#222', size: { label: 'S', width: 2800, height: 2070 }, pricePerSheet: 100 };

  function randomPieces(seed: number): PieceDefinition[] {
    const r = rng(seed);
    return Array.from({ length: 12 }, (_, i) => ({
      id: `p${i}`,
      name: `P${i}`,
      materialId: 'm1',
      width: 80 + Math.floor(r() * 900),
      height: 80 + Math.floor(r() * 700),
      quantity: 1 + Math.floor(r() * 3),
      grain: r() < 0.3 ? 'horizontal' : 'none',
      rotationAllowed: true,
      priority: false,
      edgeBanding: { top: false, right: false, bottom: false, left: false },
      color: '#000',
    }) as PieceDefinition);
  }

  it('produces non-overlapping, in-bounds, guillotine-cuttable layouts (200 random projects)', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const pieces = randomPieces(seed);
      const result = runOptimizer(pieces, [mat], [], settings, 'guillotine');
      const total = pieces.reduce((s, p) => s + p.quantity, 0);
      const placedCount = result.sheets.reduce((s, sh) => s + sh.placedPieces.length, 0);
      expect(placedCount + result.unplacedPieces.length).toBe(total);

      for (const sheet of result.sheets) {
        const trim = settings.freshEdgeTrim;
        const kerfBoxes = sheet.placedPieces.map(p => ({ x: p.x, y: p.y, width: p.width + settings.sawKerf, height: p.height + settings.sawKerf }));
        for (const p of sheet.placedPieces) {
          expect(p.x).toBeGreaterThanOrEqual(trim);
          expect(p.y).toBeGreaterThanOrEqual(trim);
          expect(p.x + p.width).toBeLessThanOrEqual(sheet.width - trim);
          expect(p.y + p.height).toBeLessThanOrEqual(sheet.height - trim);
        }
        expect(anyOverlap(kerfBoxes)).toBe(false);
        expect(anyOverlap(sheet.freeRects)).toBe(false);
        expect(isGuillotineCuttable(kerfBoxes)).toBe(true);
      }
    }
  });

  it('the cuttability check itself rejects a pinwheel layout', () => {
    const pinwheel: Box[] = [
      { x: 0, y: 0, width: 200, height: 100 },
      { x: 200, y: 0, width: 100, height: 200 },
      { x: 100, y: 200, width: 200, height: 100 },
      { x: 0, y: 100, width: 100, height: 200 },
      { x: 100, y: 100, width: 100, height: 100 },
    ];
    expect(isGuillotineCuttable(pinwheel)).toBe(false);
  });
});
