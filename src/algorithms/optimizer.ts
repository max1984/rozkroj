import type { CuttingAlgorithm, PieceDefinition, CuttingSettings, MaterialStock, OffcutItem, SheetSize, LayoutResult, SheetLayout, PlacedPiece, FreeRect, MaterialUsage, CutLine } from '../types';
import { findBestPlacement, placePiece, type FitRule } from './maxRects';
import { findGuillotinePlacement, guillotineCuts, placeGuillotine } from './guillotine';
import { disjointRects } from './disjointRects';
import { MAX_PIECES_FOR_RETRIES, MIN_OFFCUT_AREA, RETRY_WORK, SHUFFLED_TRIES } from '../constants/defaults';

interface PieceInstance {
  definitionId: string;
  instanceIndex: number;
  width: number;
  height: number;
  rotationAllowed: boolean;
  priority: boolean;
}

function expandPieces(pieces: PieceDefinition[]): PieceInstance[] {
  const instances: PieceInstance[] = [];
  for (const p of pieces) {
    for (let i = 0; i < p.quantity; i++) {
      instances.push({
        definitionId: p.id,
        instanceIndex: i,
        width: p.width,
        height: p.height,
        rotationAllowed: p.rotationAllowed && p.grain === 'none',
        priority: p.priority,
      });
    }
  }
  return instances;
}

type PieceOrder = (p: PieceInstance) => number;

const byArea: PieceOrder = p => p.width * p.height;
const byLongerSide: PieceOrder = p => Math.max(p.width, p.height);
const byShorterSide: PieceOrder = p => Math.min(p.width, p.height);
const byWidth: PieceOrder = p => p.width;
const byHeight: PieceOrder = p => p.height;

/** Biggest first by the given measure; priority pieces always go before all others. */
function sortInstances(instances: PieceInstance[], order: PieceOrder): PieceInstance[] {
  // Measured before sorting: a shuffled order draws random numbers on first use, and which pairs a browser
  // compares first is up to the browser, so drawing in the comparator could give each one its own plan.
  const size = new Map(instances.map(p => [p, order(p)]));
  return instances.toSorted((a, b) => {
    if (a.priority !== b.priority) return a.priority ? -1 : 1;
    return size.get(b)! - size.get(a)! || byArea(b) - byArea(a);
  });
}

interface Strategy {
  order: PieceOrder;
  rule: FitRule;
}

// No single order or fit rule packs every job best, so packMaterial tries these in turn.
// The first one is the default: another is used only when it really saves a sheet.
const ORDERS: PieceOrder[] = [byArea, byLongerSide, byShorterSide, byWidth, byHeight];
const RULES: FitRule[] = ['shortSide', 'longSide', 'area'];
const STRATEGIES: Strategy[] = RULES.flatMap(rule => ORDERS.map(order => ({ order, rule })));

/**
 * More strategies: the same orders with every piece type moved up or down a little. Seeded, so the
 * same project always gets the same plan. Identical pieces move together, which keeps them side by side.
 */
function* shuffledStrategies(count: number): Generator<Strategy> {
  let seed = 1;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let i = 0; i < count; i++) {
    const { order, rule } = STRATEGIES[i % STRATEGIES.length];
    const nudge = new Map<string, number>();
    yield {
      rule,
      order: p => {
        if (!nudge.has(p.definitionId)) nudge.set(p.definitionId, 0.7 + 0.6 * random());
        return order(p) * nudge.get(p.definitionId)!;
      },
    };
  }
}

// Every placement reserves `piece + kerf` so neighbouring pieces stay a saw blade apart, but a
// piece that ends exactly at the far edge of the usable area needs no cut there. Extending the
// initial free rect by one kerf past that edge lets such a piece fit (e.g. a 2800 mm shelf on a
// 2800 mm sheet) without ever letting a piece itself cross the edge, since its own kerf slack is
// the only thing that can land in the extension. clipFreeRects trims it back off for display.
function initFreeRects(size: SheetSize, trim: number, kerf: number): FreeRect[] {
  const usableW = size.width - trim * 2;
  const usableH = size.height - trim * 2;
  return [{ x: trim, y: trim, width: usableW + kerf, height: usableH + kerf }];
}

function clipFreeRects(freeRects: FreeRect[], size: SheetSize, trim: number): FreeRect[] {
  const maxX = size.width - trim;
  const maxY = size.height - trim;
  return freeRects
    .map(r => ({ ...r, width: Math.min(r.width, maxX - r.x), height: Math.min(r.height, maxY - r.y) }))
    .filter(r => r.width > 0 && r.height > 0);
}

function usableArea(size: SheetSize, trim: number): number {
  const usableW = size.width - trim * 2;
  const usableH = size.height - trim * 2;
  return usableW * usableH;
}

export function runOptimizer(
  pieces: PieceDefinition[],
  materials: MaterialStock[],
  offcutStock: OffcutItem[],
  settings: CuttingSettings,
  algorithm: CuttingAlgorithm
): LayoutResult {
  if (pieces.length === 0 || materials.length === 0) {
    return { sheets: [], unplacedPieces: [], totalWastePercent: 0, materialUsage: [], totalCost: 0, computedAt: Date.now() };
  }

  const allSheets: SheetLayout[] = [];
  const allUnplaced: { definitionId: string; instanceIndex: number }[] = [];
  let globalSheetIndex = 0;

  for (const material of materials) {
    const piecesForMaterial = pieces.filter(p => p.materialId === material.id);
    if (piecesForMaterial.length === 0) continue;

    const offcutsForMaterial = offcutStock.filter(o => o.materialId === material.id);

    const { sheets, unplaced, nextIndex } = packMaterial(
      piecesForMaterial,
      material,
      offcutsForMaterial,
      settings,
      algorithm,
      globalSheetIndex
    );
    allSheets.push(...sheets);
    allUnplaced.push(...unplaced);
    globalSheetIndex = nextIndex;
  }

  const totalUsable = allSheets.reduce((s, sh) => s + sh.usableArea, 0);
  const totalWasted = allSheets.reduce((s, sh) => s + sh.wastedArea, 0);

  const materialUsage: MaterialUsage[] = materials
    .map(m => {
      // Only freshly-cut sheets count against cost — offcuts are already-owned scrap.
      const sheetCount = allSheets.filter(s => s.materialId === m.id && !s.sourceOffcutId).length;
      return { materialId: m.id, sheetCount, cost: sheetCount * m.pricePerSheet };
    })
    .filter(u => u.sheetCount > 0);

  const totalCost = materialUsage.reduce((s, u) => s + u.cost, 0);

  return {
    sheets: allSheets,
    unplacedPieces: allUnplaced,
    totalWastePercent: totalUsable > 0 ? Math.round((totalWasted / totalUsable) * 100) : 0,
    materialUsage,
    totalCost,
    computedAt: Date.now(),
  };
}

interface Bin {
  size: SheetSize;
  trim: number;
  sourceOffcutId?: string;
}

/** Whether an (empty) offcut is big enough to hold this piece at all, in either orientation if rotation is allowed. */
function offcutFits(o: OffcutItem, inst: PieceInstance, kerf: number): boolean {
  // The free area of an offcut extends one kerf past its edge (see initFreeRects), so the
  // piece alone has to fit — no cut is needed along the offcut's own far edges.
  const ow = o.width + kerf;
  const oh = o.height + kerf;
  const w = inst.width + kerf;
  const h = inst.height + kerf;
  if (ow >= w && oh >= h) return true;
  return inst.rotationAllowed && ow >= h && oh >= w;
}

/**
 * Offcuts are tried first (smallest-fitting first, to use up scraps before larger stock), then
 * fresh full sheets. Each call picks a bin for a specific piece instance — an offcut too small
 * for THIS instance is left in the pool rather than discarded, since a later, smaller instance
 * may still fit it. Without this, pieces are processed largest-first, so the very offcut most
 * likely to be "skipped for now" (a small one) was also the one most likely to actually fit a
 * piece that only came up later — and it was gone forever by then.
 */
function makeBinSupplier(material: MaterialStock, offcuts: OffcutItem[], settings: CuttingSettings) {
  const available = offcuts.toSorted((a, b) => a.width * a.height - b.width * b.height);
  return (inst: PieceInstance): Bin => {
    const idx = available.findIndex(o => offcutFits(o, inst, settings.sawKerf));
    if (idx !== -1) {
      const o = available.splice(idx, 1)[0];
      return { size: { label: o.label, width: o.width, height: o.height }, trim: 0, sourceOffcutId: o.id };
    }
    return { size: material.size, trim: settings.freshEdge ? settings.freshEdgeTrim : 0 };
  };
}

interface OpenBin {
  bin: Bin;
  freeRects: FreeRect[];
  placed: PlacedPiece[];
  sheetIndex: number;
  cuts: CutLine[];
}

interface Packing {
  sheets: SheetLayout[];
  unplaced: { definitionId: string; instanceIndex: number }[];
  nextIndex: number;
}

const freshSheets = (p: Packing) => p.sheets.filter(s => !s.sourceOffcutId).length;

/** How many more packings a job can afford: MaxRects slows down with the square of the pieces on one sheet. */
function retriesFor(pieceCount: number, sheetCount: number): number {
  if (sheetCount === 0 || pieceCount > MAX_PIECES_FOR_RETRIES) return 0;
  return Math.floor(RETRY_WORK / (pieceCount * (pieceCount / sheetCount) ** 2));
}

function packMaterial(
  pieces: PieceDefinition[],
  material: MaterialStock,
  offcuts: OffcutItem[],
  settings: CuttingSettings,
  algorithm: CuttingAlgorithm,
  startSheetIndex: number
): Packing {
  const instances = expandPieces(pieces);
  const pack = (strategy: Strategy) =>
    packWith(strategy, instances, material, offcuts, settings, algorithm, startSheetIndex);

  let best = pack(STRATEGIES[0]);
  const retries = retriesFor(instances.length, best.sheets.length);
  if (retries === 0) return best;

  // Fewer sheets than this cannot hold the pieces, whatever the order.
  const placedArea = best.sheets.reduce((sum, s) => sum + s.usableArea - s.wastedArea, 0);
  const offcutArea = offcuts.reduce((sum, o) => sum + o.width * o.height, 0);
  const sheetArea = usableArea(material.size, settings.freshEdge ? settings.freshEdgeTrim : 0);
  const fewestSheets = Math.max(0, Math.ceil((placedArea - offcutArea) / sheetArea));

  // Row-by-row cutting takes the first free spot, so there only the order matters, not the fit rule.
  const fixed = STRATEGIES.slice(1).filter(s => algorithm !== 'easycut' || s.rule === 'shortSide');
  for (const strategy of [...fixed, ...shuffledStrategies(SHUFFLED_TRIES)].slice(0, retries)) {
    if (best.unplaced.length === 0 && freshSheets(best) <= fewestSheets) break;
    const candidate = pack(strategy);
    const saved = best.unplaced.length - candidate.unplaced.length || freshSheets(best) - freshSheets(candidate);
    if (saved > 0) best = candidate;
  }
  return best;
}

function packWith(
  strategy: Strategy,
  allInstances: PieceInstance[],
  material: MaterialStock,
  offcuts: OffcutItem[],
  settings: CuttingSettings,
  algorithm: CuttingAlgorithm,
  startSheetIndex: number
): Packing {
  const instances = sortInstances(allInstances, strategy.order);
  const unplaced: { definitionId: string; instanceIndex: number }[] = [];
  const sheets: SheetLayout[] = [];

  if (instances.length === 0) {
    return { sheets, unplaced, nextIndex: startSheetIndex };
  }

  const nextBin = makeBinSupplier(material, offcuts, settings);

  // All sheets opened for this material stay open until the end, instead of being closed off
  // as soon as the next piece doesn't fit on them — see tryPlaceOnBin below.
  const openBins: OpenBin[] = [];
  let sheetIndex = startSheetIndex;

  const tryPlaceOnBin = (inst: PieceInstance, ob: OpenBin): boolean => {
    if (algorithm === 'easycut') {
      return tryPlaceEasycut(inst, ob.freeRects, ob.placed, settings, ob.sheetIndex);
    }
    if (algorithm === 'guillotine') {
      const g = findGuillotinePlacement(ob.freeRects, inst.width, inst.height, inst.rotationAllowed, settings.sawKerf, strategy.rule);
      if (!g) return false;
      const pw = g.rotated ? inst.height : inst.width;
      const ph = g.rotated ? inst.width : inst.height;
      const blockW = pw + settings.sawKerf;
      const blockH = ph + settings.sawKerf;
      ob.cuts.push(...guillotineCuts(ob.freeRects[g.rectIndex], blockW, blockH, settings.sawKerf));
      ob.freeRects = placeGuillotine(ob.freeRects, g.rectIndex, blockW, blockH);
      ob.placed.push({ definitionId: inst.definitionId, instanceIndex: inst.instanceIndex, x: g.x, y: g.y, width: pw, height: ph, rotated: g.rotated, sheetIndex: ob.sheetIndex });
      return true;
    }
    const best = findBestPlacement(ob.freeRects, inst.width, inst.height, inst.rotationAllowed, settings.sawKerf, strategy.rule);
    if (!best) return false;
    const pw = best.rotated ? inst.height : inst.width;
    const ph = best.rotated ? inst.width : inst.height;
    ob.freeRects = placePiece(ob.freeRects, best.x, best.y, pw + settings.sawKerf, ph + settings.sawKerf);
    ob.placed.push({ definitionId: inst.definitionId, instanceIndex: inst.instanceIndex, x: best.x, y: best.y, width: pw, height: ph, rotated: best.rotated, sheetIndex: ob.sheetIndex });
    return true;
  };

  for (const inst of instances) {
    // First-fit: try every already-open sheet (in the order they were opened) before cutting
    // or pulling a new one, so leftover space on earlier sheets gets reused by later, smaller
    // pieces instead of being abandoned forever (tryPlaceOnBin, above).
    const placedOnOpenBin = openBins.some(ob => tryPlaceOnBin(inst, ob));
    if (placedOnOpenBin) continue;

    // None of the open sheets fit it — pull a new bin sized for this instance (see
    // makeBinSupplier for why the instance matters for bin selection). An offcut bin is
    // pre-checked to fit by makeBinSupplier, so a failure here means the instance is simply
    // too large for the whole material and will never fit, however many bins we try.
    let opened: OpenBin | null = null;
    for (;;) {
      const bin = nextBin(inst);
      const ob: OpenBin = { bin, freeRects: initFreeRects(bin.size, bin.trim, settings.sawKerf), placed: [], sheetIndex: sheetIndex, cuts: [] };
      if (tryPlaceOnBin(inst, ob)) {
        sheetIndex++;
        opened = ob;
        break;
      }
      if (!bin.sourceOffcutId) {
        unplaced.push({ definitionId: inst.definitionId, instanceIndex: inst.instanceIndex });
        break;
      }
    }
    if (opened) openBins.push(opened);
  }

  // Every openBins entry was pushed only right after a successful placement (see above), so
  // ob.placed is never empty here.
  for (const ob of openBins) {
    const ua = usableArea(ob.bin.size, ob.bin.trim);
    const placedArea = ob.placed.reduce((sum, p) => sum + p.width * p.height, 0);
    const wasted = ua - placedArea;
    // Non-overlapping, so a saved offcut never counts the same material twice (MaxRects overlaps).
    const freeOffcuts = disjointRects(clipFreeRects(ob.freeRects, ob.bin.size, ob.bin.trim), MIN_OFFCUT_AREA);
    sheets.push({
      sheetIndex: ob.sheetIndex,
      materialId: material.id,
      sourceOffcutId: ob.bin.sourceOffcutId,
      width: ob.bin.size.width,
      height: ob.bin.size.height,
      placedPieces: [...ob.placed],
      freeRects: freeOffcuts,
      ...(algorithm === 'guillotine' ? { cuts: ob.cuts } : {}),
      usableArea: ua,
      wastedArea: Math.max(0, wasted),
      wastePercent: ua > 0 ? Math.round((Math.max(0, wasted) / ua) * 100) : 0,
    });
  }

  return { sheets, unplaced, nextIndex: sheetIndex };
}

function tryPlaceEasycut(
  inst: PieceInstance,
  freeRects: FreeRect[],
  placed: PlacedPiece[],
  settings: CuttingSettings,
  sheetIndex: number
): boolean {
  // Simple row-by-row: find first free rect that fits
  const kerf = settings.sawKerf;
  for (const fr of freeRects) {
    const fitsNormal = fr.width >= inst.width + kerf && fr.height >= inst.height + kerf;
    const fitsRotated = inst.rotationAllowed && fr.width >= inst.height + kerf && fr.height >= inst.width + kerf;
    if (fitsNormal || fitsRotated) {
      const rotated = !fitsNormal && fitsRotated;
      const pw = rotated ? inst.height : inst.width;
      const ph = rotated ? inst.width : inst.height;
      // Place at top-left of free rect
      const newFree = placePiece(freeRects, fr.x, fr.y, pw + kerf, ph + kerf);
      freeRects.splice(0, freeRects.length, ...newFree);
      placed.push({ definitionId: inst.definitionId, instanceIndex: inst.instanceIndex, x: fr.x, y: fr.y, width: pw, height: ph, rotated, sheetIndex });
      return true;
    }
  }
  return false;
}
