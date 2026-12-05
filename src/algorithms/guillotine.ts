import type { FreeRect } from '../types';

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

/** Best Short Side Fit over the (disjoint) free rects. `kerf` is added to both piece sides. */
export function findGuillotinePlacement(
  freeRects: FreeRect[],
  pieceW: number,
  pieceH: number,
  rotationAllowed: boolean,
  kerf: number
): GuillotinePlacement | null {
  let best: (GuillotinePlacement & { score: number }) | null = null;
  const tryFit = (w: number, h: number, rotated: boolean) => {
    freeRects.forEach((fr, rectIndex) => {
      if (fr.width < w || fr.height < h) return;
      const score = Math.min(fr.width - w, fr.height - h);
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
  if (leftoverW < leftoverH) {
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
