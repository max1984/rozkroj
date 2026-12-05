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
