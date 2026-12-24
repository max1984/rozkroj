import { describe, expect, it, vi } from 'vitest';
import { runOptimizer } from './optimizer';
import type { CuttingSettings, MaterialStock, OffcutItem, PieceDefinition, SheetSize } from '../types';

const NO_TRIM_SETTINGS: CuttingSettings = { sawKerf: 0, freshEdge: false, freshEdgeTrim: 0 };

function size(width: number, height: number, label = 'Sheet'): SheetSize {
  return { label, width, height };
}

function material(overrides: Partial<MaterialStock> = {}): MaterialStock {
  return {
    id: 'm1',
    name: 'Plywood',
    color: '#222222',
    size: size(1000, 1000),
    pricePerSheet: 100,
    ...overrides,
  };
}

function piece(overrides: Partial<PieceDefinition> = {}): PieceDefinition {
  return {
    id: 'p1',
    name: 'Piece',
    materialId: 'm1',
    width: 400,
    height: 300,
    quantity: 1,
    grain: 'none',
    rotationAllowed: true,
    priority: false,
    edgeBanding: { top: false, right: false, bottom: false, left: false },
    color: '#000000',
    ...overrides,
  };
}

describe('runOptimizer', () => {
  it('returns an empty result when there are no pieces', () => {
    const result = runOptimizer([], [material()], [], NO_TRIM_SETTINGS, 'maxrects');
    expect(result).toMatchObject({ sheets: [], unplacedPieces: [], totalWastePercent: 0, materialUsage: [], totalCost: 0 });
  });

  it('returns an empty result when there are no materials', () => {
    const result = runOptimizer([piece()], [], [], NO_TRIM_SETTINGS, 'maxrects');
    expect(result).toMatchObject({ sheets: [], unplacedPieces: [], materialUsage: [], totalCost: 0 });
  });

  it('places a piece that fits and reports waste and cost for the sheet', () => {
    const mat = material({ size: size(1000, 1000), pricePerSheet: 100 });
    const result = runOptimizer([piece({ materialId: mat.id, width: 400, height: 300 })], [mat], [], NO_TRIM_SETTINGS, 'maxrects');

    expect(result.sheets).toHaveLength(1);
    expect(result.sheets[0].placedPieces).toHaveLength(1);
    expect(result.unplacedPieces).toEqual([]);
    // usableArea 1,000,000; placed area 120,000 -> wasted 880,000 -> 88%
    expect(result.totalWastePercent).toBe(88);
    expect(result.materialUsage).toEqual([{ materialId: mat.id, sheetCount: 1, cost: 100 }]);
    expect(result.totalCost).toBe(100);
  });

  it('marks a piece too large for the sheet as unplaced, without creating a phantom sheet', () => {
    const mat = material({ size: size(500, 500) });
    const result = runOptimizer([piece({ materialId: mat.id, width: 600, height: 600 })], [mat], [], NO_TRIM_SETTINGS, 'maxrects');

    expect(result.sheets).toEqual([]);
    expect(result.unplacedPieces).toEqual([{ definitionId: 'p1', instanceIndex: 0 }]);
    expect(result.materialUsage).toEqual([]);
  });

  it('marks a piece too large for the sheet as unplaced under the easycut algorithm too', () => {
    // Mirrors the maxrects test above — tryPlaceEasycut's own "nothing fits" return
    // was never exercised by any existing easycut test, which only placed pieces
    // that DO fit.
    const mat = material({ size: size(500, 500) });
    const result = runOptimizer([piece({ materialId: mat.id, width: 600, height: 600 })], [mat], [], NO_TRIM_SETTINGS, 'easycut');

    expect(result.sheets).toEqual([]);
    expect(result.unplacedPieces).toEqual([{ definitionId: 'p1', instanceIndex: 0 }]);
    expect(result.materialUsage).toEqual([]);
  });

  it('skips a material whose only piece has quantity 0, without creating a phantom sheet', () => {
    // A piece DEFINITION with quantity 0 still passes runOptimizer's per-material
    // "any pieces at all" filter (it's a real row, just temporarily zeroed out in
    // the UI), so packMaterial is still called for that material — it must notice
    // expandPieces() produced zero instances and bail out before touching any bin.
    const mat = material();
    const result = runOptimizer([piece({ materialId: mat.id, quantity: 0 })], [mat], [], NO_TRIM_SETTINGS, 'maxrects');

    expect(result.sheets).toEqual([]);
    expect(result.unplacedPieces).toEqual([]);
    expect(result.materialUsage).toEqual([]);
  });

  it('spills extra pieces onto a second sheet once the first is full', () => {
    const mat = material({ size: size(500, 500) });
    // Three 400x400 pieces: only one fits per 500x500 sheet.
    const result = runOptimizer(
      [piece({ materialId: mat.id, width: 400, height: 400, quantity: 3 })],
      [mat],
      [],
      NO_TRIM_SETTINGS,
      'maxrects'
    );

    expect(result.sheets).toHaveLength(3);
    expect(result.sheets.every(s => s.placedPieces.length === 1)).toBe(true);
    expect(result.sheets.map(s => s.sheetIndex)).toEqual([0, 1, 2]);
    expect(result.materialUsage).toEqual([{ materialId: mat.id, sheetCount: 3, cost: 300 }]);
  });

  it.each(['maxrects', 'easycut'] as const)(
    'reuses leftover space on an earlier open sheet instead of always opening a new one (%s)',
    algorithm => {
      // Two 700x300 pieces each leave exactly a 300x300 gap on a 1000x300 sheet (one piece per
      // sheet, since a second 700-wide piece can't share a sheet with the first). The two
      // 300x300 pieces that come after should each drop into one of those two leftover gaps -
      // not spill onto a third, mostly-empty sheet just because the sheets that have room were
      // already closed.
      const mat = material({ id: 'm1', size: size(1000, 300), pricePerSheet: 100 });
      const pieces = [
        piece({ id: 'big', materialId: 'm1', width: 700, height: 300, quantity: 2, rotationAllowed: false }),
        piece({ id: 'small', materialId: 'm1', width: 300, height: 300, quantity: 2, rotationAllowed: false }),
      ];
      const result = runOptimizer(pieces, [mat], [], NO_TRIM_SETTINGS, algorithm);

      expect(result.unplacedPieces).toEqual([]);
      expect(result.sheets).toHaveLength(2);
      for (const sheet of result.sheets) {
        expect(sheet.placedPieces).toHaveLength(2);
        expect(sheet.wastedArea).toBe(0);
      }
      expect(result.materialUsage).toEqual([{ materialId: 'm1', sheetCount: 2, cost: 200 }]);
    }
  );

  describe('trying several packing orders', () => {
    // Each job fits on one 1000×1000 sheet, but not when packed simply from the largest piece down.
    it.each([
      ['maxrects', [[700, 300, 2], [800, 200, 3], [400, 100, 1]]],
      ['guillotine', [[400, 200, 2], [400, 300, 2], [100, 800, 1]]],
      ['easycut', [[200, 300, 3], [500, 300, 2], [500, 900, 1]]],
    ] as const)('finds the one-sheet plan with %s', (algorithm, sizes) => {
      const pieces = sizes.map(([width, height, quantity], i) => piece({ id: `p${i}`, width, height, quantity }));
      const result = runOptimizer(pieces, [material()], [], NO_TRIM_SETTINGS, algorithm);
      expect(result.sheets).toHaveLength(1);
      expect(result.unplacedPieces).toEqual([]);
      expect(result.totalCost).toBe(100);
    });

    it('gives the same plan for the same project every time', () => {
      const pieces = Array.from({ length: 12 }, (_, i) =>
        piece({ id: `p${i}`, width: 210 + ((i * 137) % 390), height: 180 + ((i * 211) % 410), quantity: 1 + (i % 3) }));
      const plan = () => runOptimizer(pieces, [material()], [], NO_TRIM_SETTINGS, 'maxrects').sheets;
      expect(plan()).toEqual(plan());
    });

    it('gives the same plan whichever pairs the browser compares first when sorting', () => {
      const pieces = [[500, 400, 2], [150, 150, 1], [200, 600, 2], [500, 450, 1]].map(([width, height, quantity], i) =>
        piece({ id: `p${i}`, width, height, quantity }));
      const plan = () => runOptimizer(pieces, [material()], [], NO_TRIM_SETTINGS, 'maxrects').sheets;
      const usual = plan();
      const native = Array.prototype.toSorted;
      const spy = vi.spyOn(Array.prototype, 'toSorted').mockImplementation(function (this: unknown[], compare) {
        for (let i = this.length - 1; i > 0; i--) compare?.(this[i], this[i - 1]);
        return native.call(this, compare);
      });
      const other = plan();
      spy.mockRestore();
      expect(other).toEqual(usual);
    });

    it('still places priority pieces first when another order saves a sheet', () => {
      const pieces = [
        piece({ id: 'big', width: 700, height: 300, quantity: 2 }),
        piece({ id: 'long', width: 800, height: 200, quantity: 3 }),
        piece({ id: 'urgent', width: 400, height: 100, priority: true }),
        piece({ id: 'more', width: 900, height: 900, quantity: 2 }),
      ];
      const { sheets } = runOptimizer(pieces, [material()], [], NO_TRIM_SETTINGS, 'maxrects');
      expect(sheets).toHaveLength(3); // four when packed from the largest piece down
      expect(sheets[0].placedPieces[0].definitionId).toBe('urgent');
    });
  });

  it('uses an offcut before cutting a fresh sheet, and excludes offcuts from cost', () => {
    const mat = material({ id: 'm1', size: size(1000, 1000), pricePerSheet: 100 });
    const offcuts: OffcutItem[] = [{ id: 'o1', materialId: 'm1', width: 500, height: 500, label: 'Scrap' }];
    const result = runOptimizer(
      [piece({ materialId: 'm1', width: 400, height: 400 })],
      [mat],
      offcuts,
      NO_TRIM_SETTINGS,
      'maxrects'
    );

    expect(result.sheets).toHaveLength(1);
    expect(result.sheets[0].sourceOffcutId).toBe('o1');
    expect(result.sheets[0].width).toBe(500);
    // Offcut sheets are already-owned scrap and must not be billed.
    expect(result.materialUsage).toEqual([]);
    expect(result.totalCost).toBe(0);
  });

  it('skips an offcut too small for a piece without logging it as a used sheet', () => {
    const mat = material({ id: 'm1', size: size(1000, 1000), pricePerSheet: 100 });
    const offcuts: OffcutItem[] = [{ id: 'o1', materialId: 'm1', width: 300, height: 300, label: 'Scrap' }];
    const result = runOptimizer(
      [piece({ materialId: 'm1', width: 600, height: 600 })],
      [mat],
      offcuts,
      NO_TRIM_SETTINGS,
      'maxrects'
    );

    expect(result.sheets).toHaveLength(1);
    expect(result.sheets[0].sourceOffcutId).toBeUndefined();
    expect(result.materialUsage).toEqual([{ materialId: 'm1', sheetCount: 1, cost: 100 }]);
  });

  it('keeps an offcut available for a later, smaller piece even after an earlier, bigger piece skipped it', () => {
    // Pieces are processed largest-first. The 600x600 piece can't use the
    // 300x300 offcut and goes to a fresh 600x600 sheet instead, filling it
    // completely. The offcut must still be available afterwards for the
    // 250x250 piece that comes next — not discarded just because the first
    // piece that happened to need a new bin couldn't use it.
    const mat = material({ id: 'm1', size: size(600, 600), pricePerSheet: 100 });
    const offcuts: OffcutItem[] = [{ id: 'o1', materialId: 'm1', width: 300, height: 300, label: 'Scrap' }];
    const result = runOptimizer(
      [
        piece({ id: 'big', materialId: 'm1', width: 600, height: 600, quantity: 1 }),
        piece({ id: 'small', materialId: 'm1', width: 250, height: 250, quantity: 1 }),
      ],
      [mat],
      offcuts,
      NO_TRIM_SETTINGS,
      'maxrects'
    );

    expect(result.unplacedPieces).toEqual([]);
    expect(result.sheets).toHaveLength(2);
    const offcutSheet = result.sheets.find(s => s.sourceOffcutId === 'o1');
    expect(offcutSheet).toBeDefined();
    expect(offcutSheet?.placedPieces[0].definitionId).toBe('small');
    // Only the fresh sheet (for the big piece) is billed — the offcut sheet is free.
    expect(result.materialUsage).toEqual([{ materialId: 'm1', sheetCount: 1, cost: 100 }]);
  });

  it('packs pieces for each material onto that material\'s own sheets', () => {
    const matA = material({ id: 'ma', size: size(500, 500) });
    const matB = material({ id: 'mb', size: size(500, 500) });
    const pieces = [
      piece({ id: 'pa', materialId: 'ma', width: 400, height: 400 }),
      piece({ id: 'pb', materialId: 'mb', width: 400, height: 400 }),
    ];

    const result = runOptimizer(pieces, [matA, matB], [], NO_TRIM_SETTINGS, 'maxrects');

    expect(result.sheets).toHaveLength(2);
    expect(result.sheets.map(s => s.materialId).sort()).toEqual(['ma', 'mb']);
    expect(result.sheets.map(s => s.sheetIndex)).toEqual([0, 1]);
  });

  it('rotates a piece to make it fit when rotation is allowed and grain is none', () => {
    const mat = material({ size: size(500, 300) });
    // Fits only rotated: unrotated needs 250x450 (450 > 300 sheet height).
    const result = runOptimizer(
      [piece({ materialId: mat.id, width: 250, height: 450, grain: 'none', rotationAllowed: true })],
      [mat],
      [],
      NO_TRIM_SETTINGS,
      'maxrects'
    );

    expect(result.unplacedPieces).toEqual([]);
    expect(result.sheets[0].placedPieces[0].rotated).toBe(true);
  });

  it('does not rotate a grained piece even when rotationAllowed is true, leaving it unplaced if it only fits rotated', () => {
    const mat = material({ size: size(500, 300) });
    const result = runOptimizer(
      [piece({ materialId: mat.id, width: 250, height: 450, grain: 'vertical', rotationAllowed: true })],
      [mat],
      [],
      NO_TRIM_SETTINGS,
      'maxrects'
    );

    expect(result.sheets).toEqual([]);
    expect(result.unplacedPieces).toEqual([{ definitionId: 'p1', instanceIndex: 0 }]);
  });

  it('places a fitting piece with the easycut algorithm', () => {
    const mat = material({ size: size(1000, 1000) });
    const result = runOptimizer([piece({ materialId: mat.id, width: 400, height: 300 })], [mat], [], NO_TRIM_SETTINGS, 'easycut');

    expect(result.sheets).toHaveLength(1);
    expect(result.sheets[0].placedPieces).toHaveLength(1);
    expect(result.unplacedPieces).toEqual([]);
  });

  it('shrinks the usable area by the fresh-edge trim on each side of a freshly cut sheet', () => {
    const mat = material({ size: size(1000, 1000) });
    const settings: CuttingSettings = { sawKerf: 0, freshEdge: true, freshEdgeTrim: 50 };
    const result = runOptimizer([piece({ materialId: mat.id, width: 100, height: 100 })], [mat], [], settings, 'maxrects');

    // (1000 - 2*50) * (1000 - 2*50) = 900 * 900 = 810,000
    expect(result.sheets[0].usableArea).toBe(810000);
  });

  describe('saw kerf at the sheet edge', () => {
    const KERF: CuttingSettings = { sawKerf: 4, freshEdge: false, freshEdgeTrim: 0 };

    it.each(['maxrects', 'easycut'] as const)('places a piece exactly as large as the sheet (%s)', algorithm => {
      const mat = material({ size: size(2800, 2070) });
      const result = runOptimizer([piece({ materialId: mat.id, width: 2800, height: 2070 })], [mat], [], KERF, algorithm);

      expect(result.unplacedPieces).toEqual([]);
      expect(result.sheets).toHaveLength(1);
      expect(result.sheets[0].placedPieces[0]).toMatchObject({ x: 0, y: 0, width: 2800, height: 2070 });
      expect(result.sheets[0].freeRects).toEqual([]);
    });

    it('fits two pieces separated by one kerf across the full sheet width', () => {
      const mat = material({ size: size(1004, 500) });
      const result = runOptimizer([piece({ materialId: mat.id, width: 500, height: 500, quantity: 2, rotationAllowed: false })], [mat], [], KERF, 'maxrects');

      expect(result.unplacedPieces).toEqual([]);
      expect(result.sheets).toHaveLength(1);
      const xs = result.sheets[0].placedPieces.map(p => p.x).sort((a, b) => a - b);
      expect(xs).toEqual([0, 504]);
    });

    it('still keeps a kerf between pieces, spilling to a second sheet when it does not fit', () => {
      const mat = material({ size: size(1003, 500) });
      const result = runOptimizer([piece({ materialId: mat.id, width: 500, height: 500, quantity: 2, rotationAllowed: false })], [mat], [], KERF, 'maxrects');

      expect(result.sheets).toHaveLength(2);
    });

    it('fits a piece exactly as large as the usable area inside the fresh-edge trim', () => {
      const mat = material({ size: size(1000, 1000) });
      const settings: CuttingSettings = { sawKerf: 4, freshEdge: true, freshEdgeTrim: 10 };
      const result = runOptimizer([piece({ materialId: mat.id, width: 980, height: 980 })], [mat], [], settings, 'maxrects');

      expect(result.unplacedPieces).toEqual([]);
      expect(result.sheets[0].placedPieces[0]).toMatchObject({ x: 10, y: 10 });
    });

    it('uses an offcut that exactly matches the piece instead of a fresh sheet', () => {
      const mat = material({ size: size(2800, 2070) });
      const offcut: OffcutItem = { id: 'o1', materialId: mat.id, label: 'Scrap', width: 600, height: 400 };
      const result = runOptimizer([piece({ materialId: mat.id, width: 600, height: 400 })], [mat], [offcut], KERF, 'maxrects');

      expect(result.sheets).toHaveLength(1);
      expect(result.sheets[0].sourceOffcutId).toBe('o1');
      expect(result.materialUsage).toEqual([]);
    });

    it('never reports a free rect reaching past the sheet edge', () => {
      const mat = material({ size: size(1000, 1000) });
      const result = runOptimizer([piece({ materialId: mat.id, width: 400, height: 300 })], [mat], [], KERF, 'maxrects');

      for (const r of result.sheets[0].freeRects) {
        expect(r.x + r.width).toBeLessThanOrEqual(1000);
        expect(r.y + r.height).toBeLessThanOrEqual(1000);
      }
    });
  });
});
