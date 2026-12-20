import { describe, expect, it } from 'vitest';
import { runOptimizer } from './optimizer';
import type { CuttingAlgorithm, CuttingSettings, MaterialStock, OffcutItem, PieceDefinition } from '../types';

// Property test over all three algorithms (the guillotine-only one in guillotine.test.ts
// also checks cuttability). Random projects mix two materials, offcuts, grain, rotation
// and kerf; every result must be a plan a workshop could actually cut.

interface Box { x: number; y: number; width: number; height: number }

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

const materials: MaterialStock[] = [
  { id: 'm1', name: 'Płyta', color: '#222', size: { label: 'S', width: 2800, height: 2070 }, pricePerSheet: 100 },
  { id: 'm2', name: 'HDF', color: '#999', size: { label: 'H', width: 1220, height: 610 }, pricePerSheet: 30 },
];

function randomProject(seed: number) {
  const r = rng(seed);
  const pieces: PieceDefinition[] = Array.from({ length: 4 + Math.floor(r() * 10) }, (_, i) => {
    const materialId = r() < 0.6 ? 'm1' : 'm2';
    const sheet = materials.find(m => m.id === materialId)!.size;
    // One piece in ten is near the sheet's own size (just fitting, fitting only rotated,
    // or too big), so the edge-trim and "unplaced" paths get exercised too.
    const near = r() < 0.1;
    const width = near ? Math.floor(sheet.width * (0.9 + r() * 0.15)) : 30 + Math.floor(r() * sheet.width / 2);
    const height = near ? Math.floor(sheet.height * (0.9 + r() * 0.15)) : 30 + Math.floor(r() * sheet.height / 2);
    const swap = near && r() < 0.3;
    return {
      id: `p${i}`,
      name: `P${i}`,
      materialId,
      width: swap ? height : width,
      height: swap ? width : height,
      quantity: Math.floor(r() * 4),
      grain: r() < 0.3 ? (r() < 0.5 ? 'horizontal' : 'vertical') : 'none',
      rotationAllowed: r() < 0.8,
      priority: r() < 0.2,
      edgeBanding: { top: false, right: false, bottom: false, left: false },
      color: '#000',
    } as PieceDefinition;
  });
  const offcuts: OffcutItem[] = Array.from({ length: Math.floor(r() * 3) }, (_, i) => ({
    id: `o${i}`,
    materialId: r() < 0.5 ? 'm1' : 'm2',
    width: 100 + Math.floor(r() * 900),
    height: 100 + Math.floor(r() * 600),
    label: `O${i}`,
  }));
  const settings: CuttingSettings = {
    sawKerf: Math.floor(r() * 5),
    freshEdge: r() < 0.7,
    freshEdgeTrim: Math.floor(r() * 15),
  };
  return { pieces, offcuts, settings };
}

describe.each<CuttingAlgorithm>(['maxrects', 'easycut', 'guillotine'])('runOptimizer (%s) on 300 random projects', (algorithm) => {
  it('places every instance once, on its own material, in bounds, kerf apart, never rotating grain', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const { pieces, offcuts, settings } = randomProject(seed);
      const result = runOptimizer(pieces, materials, offcuts, settings, algorithm);
      const ctx = `seed ${seed}`;
      const byId = new Map(pieces.map(p => [p.id, p]));

      // Each instance exactly once, placed or unplaced.
      const keys = [
        ...result.sheets.flatMap(s => s.placedPieces.map(p => `${p.definitionId}#${p.instanceIndex}`)),
        ...result.unplacedPieces.map(p => `${p.definitionId}#${p.instanceIndex}`),
      ];
      const expected = pieces.flatMap(p => Array.from({ length: p.quantity }, (_, i) => `${p.id}#${i}`));
      expect([...keys].sort(), ctx).toEqual([...expected].sort());

      // An offcut is used at most once and keeps its own size.
      const usedOffcuts = result.sheets.filter(s => s.sourceOffcutId).map(s => s.sourceOffcutId);
      expect(new Set(usedOffcuts).size, ctx).toBe(usedOffcuts.length);

      for (const sheet of result.sheets) {
        const offcut = offcuts.find(o => o.id === sheet.sourceOffcutId);
        if (sheet.sourceOffcutId) {
          expect(offcut?.materialId, ctx).toBe(sheet.materialId);
          expect([sheet.width, sheet.height], ctx).toEqual([offcut!.width, offcut!.height]);
        }
        const trim = !offcut && settings.freshEdge ? settings.freshEdgeTrim : 0;

        for (const p of sheet.placedPieces) {
          const def = byId.get(p.definitionId)!;
          expect(def.materialId, ctx).toBe(sheet.materialId);
          expect([p.width, p.height], ctx).toEqual(p.rotated ? [def.height, def.width] : [def.width, def.height]);
          if (p.rotated) expect(def.rotationAllowed && def.grain === 'none', ctx).toBe(true);
          expect(p.x, ctx).toBeGreaterThanOrEqual(trim);
          expect(p.y, ctx).toBeGreaterThanOrEqual(trim);
          expect(p.x + p.width, ctx).toBeLessThanOrEqual(sheet.width - trim);
          expect(p.y + p.height, ctx).toBeLessThanOrEqual(sheet.height - trim);
        }

        const kerfBoxes = sheet.placedPieces.map(p => ({ ...p, width: p.width + settings.sawKerf, height: p.height + settings.sawKerf }));
        kerfBoxes.forEach((a, i) => kerfBoxes.forEach((b, j) => {
          if (i < j) expect(overlaps(a, b), `${ctx}: pieces ${i} and ${j} closer than one kerf`).toBe(false);
        }));

        // Offered offcuts lie on the sheet and never over a piece.
        for (const fr of sheet.freeRects) {
          expect(fr.x >= 0 && fr.y >= 0 && fr.x + fr.width <= sheet.width && fr.y + fr.height <= sheet.height, ctx).toBe(true);
          for (const p of sheet.placedPieces) expect(overlaps(fr, p), `${ctx}: free rect over a piece`).toBe(false);
        }
      }

      // Unplaced only when the piece cannot fit on an empty fresh sheet in any allowed orientation.
      for (const u of result.unplacedPieces) {
        const def = byId.get(u.definitionId)!;
        const m = materials.find(x => x.id === def.materialId)!;
        const t = settings.freshEdge ? settings.freshEdgeTrim : 0;
        const W = m.size.width - 2 * t, H = m.size.height - 2 * t;
        const fits = (def.width <= W && def.height <= H) ||
          (def.rotationAllowed && def.grain === 'none' && def.height <= W && def.width <= H);
        expect(fits, `${ctx}: ${def.width}×${def.height} fits a fresh ${m.name} sheet but was left unplaced`).toBe(false);
      }

      // Cost counts fresh sheets only.
      const fresh = result.sheets.filter(s => !s.sourceOffcutId);
      const cost = materials.reduce((sum, m) => sum + fresh.filter(s => s.materialId === m.id).length * m.pricePerSheet, 0);
      expect(result.totalCost, ctx).toBe(cost);
    }
  });
});
