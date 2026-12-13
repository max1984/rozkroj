import type { FreeRect } from '../types';

const area = (r: FreeRect) => r.width * r.height;

function overlap(a: FreeRect, b: FreeRect) {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.width, b.x + b.width);
  const y2 = Math.min(a.y + a.height, b.y + b.height);
  return x1 < x2 && y1 < y2 ? { x1, y1, x2, y2 } : null;
}

/**
 * The part of `a` outside `b`, as up to four non-overlapping rectangles. Of the two ways to cut
 * it (full-height side strips, or full-width top/bottom strips) it keeps the one whose largest
 * piece is bigger, so an L-shaped remainder yields one long usable strip instead of two stubs.
 */
export function subtractRect(a: FreeRect, b: FreeRect): FreeRect[] {
  const o = overlap(a, b);
  if (!o) return [a];
  const ax2 = a.x + a.width;
  const ay2 = a.y + a.height;
  const sidesFirst: FreeRect[] = [
    { x: a.x, y: a.y, width: o.x1 - a.x, height: a.height },
    { x: o.x2, y: a.y, width: ax2 - o.x2, height: a.height },
    { x: o.x1, y: a.y, width: o.x2 - o.x1, height: o.y1 - a.y },
    { x: o.x1, y: o.y2, width: o.x2 - o.x1, height: ay2 - o.y2 },
  ];
  const topBottomFirst: FreeRect[] = [
    { x: a.x, y: a.y, width: a.width, height: o.y1 - a.y },
    { x: a.x, y: o.y2, width: a.width, height: ay2 - o.y2 },
    { x: a.x, y: o.y1, width: o.x1 - a.x, height: o.y2 - o.y1 },
    { x: o.x2, y: o.y1, width: ax2 - o.x2, height: o.y2 - o.y1 },
  ];
  const valid = (parts: FreeRect[]) => parts.filter(r => r.width > 0 && r.height > 0);
  const best = (parts: FreeRect[]) => Math.max(0, ...parts.map(area));
  const s = valid(sidesFirst);
  const t = valid(topBottomFirst);
  return best(s) >= best(t) ? s : t;
}

/**
 * MaxRects keeps overlapping free rectangles (the right strip and the bottom strip share the
 * corner), so saving all of them as offcuts would put the same material into stock twice.
 * Greedily keeps the largest rectangle, removes it from all the others and repeats, which gives
 * non-overlapping offcuts that favour large pieces. Pieces below `minArea` are dropped.
 */
export function disjointRects(rects: FreeRect[], minArea = 0): FreeRect[] {
  let pool = rects.filter(r => r.width > 0 && r.height > 0 && area(r) >= minArea);
  const result: FreeRect[] = [];
  while (pool.length > 0) {
    pool.sort((a, b) => area(b) - area(a) || a.y - b.y || a.x - b.x);
    const chosen = pool.shift()!;
    result.push(chosen);
    pool = pool.flatMap(r => subtractRect(r, chosen)).filter(r => area(r) >= minArea);
  }
  return result;
}
