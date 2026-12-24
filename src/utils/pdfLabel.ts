/** Text width in mm at a given font size in points. */
export type MeasureText = (text: string, fontSize: number) => number;

export interface FittedLabel {
  lines: string[];
  fontSize: number;
  /** Text runs bottom to top, for pieces that are tall and narrow on the page. */
  vertical: boolean;
}

const FONT_SIZES = [7, 6.5, 6, 5.5, 5, 4.5]; // pt; anything smaller can't be read on paper
const MM_PER_PT = 25.4 / 72;
const PADDING = 0.8; // mm on each side

/** Distance between the lines of a label, in mm. */
export function lineHeightMm(fontSize: number): number {
  return fontSize * MM_PER_PT * 1.15;
}

function shorten(text: string, fits: (s: string) => boolean): string | null {
  for (let n = text.length - 1; n >= 3; n--) {
    const short = `${text.slice(0, n).trimEnd()}…`;
    if (fits(short)) return short;
  }
  return null;
}

/**
 * Fits a piece's name and size into its rectangle on the page. Tried in turn: both in full (side by side only when
 * two lines don't fit), then a shortened name with the full size, then the size alone. The size is never cut,
 * because "5 1/2 × 23 1/" reads like a real measurement. Returns null when not even the size fits.
 */
export function fitPdfLabel(name: string, dims: string, w: number, h: number, measure: MeasureText): FittedLabel | null {
  const directions = [{ along: w, across: h, vertical: false }, { along: h, across: w, vertical: true }];
  const place = (make: (fits: (s: string, size: number) => boolean, size: number, rows: number) => string[] | null) => {
    for (const fontSize of FONT_SIZES) {
      for (const { along, across, vertical } of directions) {
        const rows = Math.floor((across - PADDING) / lineHeightMm(fontSize));
        if (rows < 1) continue;
        const lines = make((s, size) => measure(s, size) <= along - 2 * PADDING, fontSize, rows);
        if (lines) return { lines, fontSize, vertical };
      }
    }
    return null;
  };

  return (
    place((fits, size, rows) => {
      if (rows >= 2) return fits(name, size) && fits(dims, size) ? [name, dims] : null;
      return fits(`${name}  ${dims}`, size) ? [`${name}  ${dims}`] : null;
    }) ??
    place((fits, size, rows) => {
      if (!fits(dims, size)) return null;
      if (rows >= 2) {
        const short = shorten(name, s => fits(s, size));
        return short ? [short, dims] : null;
      }
      const short = shorten(name, s => fits(`${s}  ${dims}`, size));
      return short ? [`${short}  ${dims}`] : null;
    }) ??
    place((fits, size) => (fits(dims, size) ? [dims] : null))
  );
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PlacedLabel extends FittedLabel {
  /** Middle of the label on the page. */
  cx: number;
  cy: number;
}

export function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** The longest stretch between `from` and `to` that none of the intervals covers. */
function longestGap(from: number, to: number, taken: [number, number][]): [number, number] {
  let best: [number, number] = [from, from];
  let start = from;
  for (const [a, b] of [...taken.toSorted((p, q) => p[0] - q[0]), [to, to]]) {
    if (Math.min(a, to) - start > best[1] - best[0]) best = [start, Math.min(a, to)];
    start = Math.max(start, b);
  }
  return best;
}

/**
 * Puts a label in the middle of a piece, or beside the cut numbers that would cover it: "45 × 215" with a number
 * over its last digit reads "45 × 21". `fit` is fitPdfLabel for one piece, taking the room available.
 */
export function placePdfLabel(
  piece: Box, cutNumbers: Box[], fit: (w: number, h: number) => FittedLabel | null, measure: MeasureText
): PlacedLabel | null {
  const inside = (room: Box): PlacedLabel | null => {
    const label = fit(room.w, room.h);
    return label && { ...label, cx: room.x + room.w / 2, cy: room.y + room.h / 2 };
  };
  const centered = inside(piece);
  if (!centered) return null;
  const { lines, fontSize, vertical, cx, cy } = centered;
  const along = Math.max(...lines.map(line => measure(line, fontSize)));
  const across = lines.length * lineHeightMm(fontSize);
  const [w, h] = vertical ? [across, along] : [along, across];
  const inTheWay = cutNumbers.filter(n => overlaps(n, piece));
  if (!inTheWay.some(n => overlaps(n, { x: cx - w / 2, y: cy - h / 2, w, h }))) return centered;

  const [x1, x2] = longestGap(piece.x, piece.x + piece.w, inTheWay.map(n => [n.x, n.x + n.w]));
  const [y1, y2] = longestGap(piece.y, piece.y + piece.h, inTheWay.map(n => [n.y, n.y + n.h]));
  const beside = [
    inside({ x: piece.x, y: y1, w: piece.w, h: y2 - y1 }),
    inside({ x: x1, y: piece.y, w: x2 - x1, h: piece.h }),
  ].filter(label => label !== null);
  const text = (label: PlacedLabel) => label.lines.join('').trim().length;
  return beside.toSorted((a, b) => text(b) - text(a) || b.fontSize - a.fontSize)[0] ?? null;
}
