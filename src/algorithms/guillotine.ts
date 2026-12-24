import type { CutLine, FreeRect } from '../types';
import { fitScore, type FitRule } from './maxRects';

// Guillotine packing: free rects never overlap, and every placement splits the rect it lands in
// with one straight edge-to-edge cut into two disjoint leftovers. Every resulting layout can
// therefore be cut on a panel/table saw with through-cuts only — unlike MaxRects, whose
// overlapping free rects allow "pinwheel" layouts no straight saw cut can separate.

export interface GuillotinePlacement {
  rectIndex: number;
  x: number;
  y: number;
  rotated: boolean;
}

/** The best fit over the (disjoint) free rects. `kerf` is added to both piece sides. */
export function findGuillotinePlacement(
  freeRects: FreeRect[],
  pieceW: number,
  pieceH: number,
  rotationAllowed: boolean,
  kerf: number,
  rule: FitRule = 'shortSide'
): GuillotinePlacement | null {
  let best: (GuillotinePlacement & { score: number }) | null = null;
  const tryFit = (w: number, h: number, rotated: boolean) => {
    freeRects.forEach((fr, rectIndex) => {
      if (fr.width < w || fr.height < h) return;
      const score = fitScore(fr, w, h, rule);
      if (best === null || score < best.score) {
        best = { rectIndex, x: fr.x, y: fr.y, rotated, score };
      }
    });
  };
  tryFit(pieceW + kerf, pieceH + kerf, false);
  if (rotationAllowed && pieceW !== pieceH) {
    tryFit(pieceH + kerf, pieceW + kerf, true);
  }
  if (best === null) return null;
  const { rectIndex, x, y, rotated } = best;
  return { rectIndex, x, y, rotated };
}

/** The first cut runs across the whole free rect, along the axis of the shorter leftover. */
function firstCutIsHorizontal(fr: FreeRect, w: number, h: number): boolean {
  return fr.width - w < fr.height - h;
}

/**
 * Saw cuts that free a w×h block (kerf included) from the top-left of `fr`, in the order
 * they are made: first the edge-to-edge cut across the whole rect, then the shorter cut
 * that separates the block from its strip. Lines sit in the middle of the kerf. A cut is
 * left out when the block already reaches that edge of the rect.
 *
 * Collected in placement order these form a valid cutting sequence: a free rect only
 * exists once the cuts that created it have been made.
 */
export function guillotineCuts(fr: FreeRect, w: number, h: number, kerf: number): CutLine[] {
  const cutX = fr.x + w - kerf / 2;
  const cutY = fr.y + h - kerf / 2;
  const needVertical = fr.width - w > 0;
  const needHorizontal = fr.height - h > 0;
  const cuts: CutLine[] = [];
  if (firstCutIsHorizontal(fr, w, h)) {
    if (needHorizontal) cuts.push({ x1: fr.x, y1: cutY, x2: fr.x + fr.width, y2: cutY });
    if (needVertical) cuts.push({ x1: cutX, y1: fr.y, x2: cutX, y2: fr.y + h });
  } else {
    if (needVertical) cuts.push({ x1: cutX, y1: fr.y, x2: cutX, y2: fr.y + fr.height });
    if (needHorizontal) cuts.push({ x1: fr.x, y1: cutY, x2: fr.x + w, y2: cutY });
  }
  return cuts;
}

/**
 * Places a w×h block (kerf already included) at the top-left of freeRects[rectIndex] and
 * replaces that rect with its two guillotine leftovers. The cut runs along the axis of the
 * SHORTER leftover, so the longer leftover stays one big, more reusable piece.
 */
export function placeGuillotine(freeRects: FreeRect[], rectIndex: number, w: number, h: number): FreeRect[] {
  const fr = freeRects[rectIndex];
  const leftoverW = fr.width - w;
  const leftoverH = fr.height - h;
  let right: FreeRect;
  let bottom: FreeRect;
  if (firstCutIsHorizontal(fr, w, h)) {
    // Horizontal cut across the full width: the bottom strip keeps the whole width.
    right = { x: fr.x + w, y: fr.y, width: leftoverW, height: h };
    bottom = { x: fr.x, y: fr.y + h, width: fr.width, height: leftoverH };
  } else {
    // Vertical cut across the full height: the right strip keeps the whole height.
    right = { x: fr.x + w, y: fr.y, width: leftoverW, height: fr.height };
    bottom = { x: fr.x, y: fr.y + h, width: w, height: leftoverH };
  }
  const result = freeRects.filter((_, i) => i !== rectIndex);
  for (const r of [right, bottom]) {
    if (r.width > 0 && r.height > 0) result.push(r);
  }
  return result;
}
