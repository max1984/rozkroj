import type { FreeRect } from '../types';
import type { Rect } from '../utils/geometry';

interface Placement {
  x: number;
  y: number;
  rotated: boolean;
  score: number;
}

/** How to choose between the free rects a piece fits into: by the smallest shorter leftover side, longer one, or area. */
export type FitRule = 'shortSide' | 'longSide' | 'area';

export function fitScore(fr: FreeRect, w: number, h: number, rule: FitRule): number {
  if (rule === 'area') return fr.width * fr.height - w * h;
  const leftoverH = fr.width - w;
  const leftoverV = fr.height - h;
  return rule === 'shortSide' ? Math.min(leftoverH, leftoverV) : Math.max(leftoverH, leftoverV);
}

function splitFreeRect(fr: FreeRect, placed: Rect): FreeRect[] {
  const result: FreeRect[] = [];
  if (placed.x < fr.x + fr.width && placed.x + placed.width > fr.x) {
    if (placed.y > fr.y) {
      result.push({ x: fr.x, y: fr.y, width: fr.width, height: placed.y - fr.y });
    }
    if (placed.y + placed.height < fr.y + fr.height) {
      result.push({ x: fr.x, y: placed.y + placed.height, width: fr.width, height: fr.y + fr.height - (placed.y + placed.height) });
    }
  }
  if (placed.y < fr.y + fr.height && placed.y + placed.height > fr.y) {
    if (placed.x > fr.x) {
      result.push({ x: fr.x, y: fr.y, width: placed.x - fr.x, height: fr.height });
    }
    if (placed.x + placed.width < fr.x + fr.width) {
      result.push({ x: placed.x + placed.width, y: fr.y, width: fr.x + fr.width - (placed.x + placed.width), height: fr.height });
    }
  }
  return result;
}

function isContained(a: FreeRect, b: FreeRect): boolean {
  return b.x <= a.x && b.y <= a.y &&
    b.x + b.width >= a.x + a.width &&
    b.y + b.height >= a.y + a.height;
}

// Splitting the same overlap region from two different parent free rects can
// legitimately produce two EQUAL leftover rects (a well-known MaxRects
// characteristic, not a bug in splitFreeRect itself) — isContained(a, b) is
// true in BOTH directions for a pair of equal rects, so filtering "drop a if
// some OTHER rect contains it" dropped every copy, each one seeing the other
// as its container, and silently lost that free area from the sheet even
// though nothing actually overlapped it. When a and b mutually contain each
// other (i.e. are equal), only the later one (by index) is dropped, keeping
// exactly one copy; a rect strictly contained in a bigger one is still always
// dropped regardless of index.
function pruneFreeRects(freeRects: FreeRect[]): FreeRect[] {
  return freeRects.filter((a, i) =>
    !freeRects.some((b, j) => i !== j && isContained(a, b) && (!isContained(b, a) || i > j))
  );
}

export function findBestPlacement(
  freeRects: FreeRect[],
  pieceW: number,
  pieceH: number,
  rotationAllowed: boolean,
  sawKerf: number,
  rule: FitRule = 'shortSide'
): Placement | null {
  let best: Placement | null = null;

  const tryPlace = (w: number, h: number, rotated: boolean) => {
    for (const fr of freeRects) {
      if (fr.width >= w && fr.height >= h) {
        const score = fitScore(fr, w, h, rule);
        if (best === null || score < best.score) {
          best = { x: fr.x, y: fr.y, rotated, score };
        }
      }
    }
  };

  const ew = pieceW + sawKerf;
  const eh = pieceH + sawKerf;
  tryPlace(ew, eh, false);
  if (rotationAllowed && pieceW !== pieceH) {
    tryPlace(eh, ew, true);
  }

  return best;
}

export function placePiece(
  freeRects: FreeRect[],
  x: number,
  y: number,
  w: number,
  h: number
): FreeRect[] {
  const placed: Rect = { x, y, width: w, height: h };
  const newFreeRects: FreeRect[] = [];

  for (const fr of freeRects) {
    const frRect: Rect = { x: fr.x, y: fr.y, width: fr.width, height: fr.height };
    const overlapsX = placed.x < frRect.x + frRect.width && placed.x + placed.width > frRect.x;
    const overlapsY = placed.y < frRect.y + frRect.height && placed.y + placed.height > frRect.y;
    if (overlapsX && overlapsY) {
      newFreeRects.push(...splitFreeRect(fr, placed));
    } else {
      newFreeRects.push(fr);
    }
  }

  return pruneFreeRects(newFreeRects);
}
