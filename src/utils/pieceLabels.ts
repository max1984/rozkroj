import type { GrainDirection } from '../types';
import { formatDisplay } from './units';

/** Size of a placed piece as shown on the canvas: "720 × 400" in mm, fractional inches otherwise. */
export function pieceDimsLabel(width: number, height: number, unit: 'mm' | 'inch'): string {
  if (unit === 'mm') return `${width} × ${height}`;
  return `${formatDisplay(width, unit)} × ${formatDisplay(height, unit)}`;
}

/** Grain direction as it lies on the sheet: a piece rotated 90° turns horizontal grain vertical and vice versa. */
export function effectiveGrain(grain: GrainDirection, rotated: boolean): GrainDirection {
  if (!rotated || grain === 'none') return grain;
  return grain === 'horizontal' ? 'vertical' : 'horizontal';
}

/** IBM Plex Mono advances 0.6 em per character; the rest is slack for glyphs from a fallback font (↻). */
const MONO_CHAR_EM = 0.62;
export const MIN_FONT_SIZE = 7;

/** Largest font size, up to `max`, at which a one-line monospace label fits `width`. Below 7 px the label gets an ellipsis instead. */
export function fitMonoFontSize(text: string, width: number, max: number): number {
  const fitting = width / (text.length * MONO_CHAR_EM);
  return Math.min(max, Math.max(MIN_FONT_SIZE, fitting));
}

/** Whether `text` fits `width` at `fontSize` without truncation — used to decide whether to add
 * more text (e.g. a size) rather than how big to draw what's already there. */
export function monoTextFits(text: string, fontSize: number, width: number): boolean {
  return text.length * MONO_CHAR_EM * fontSize <= width;
}
