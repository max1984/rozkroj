// Shared by SheetCanvas's blueprint grid lines and its bottom ruler ticks —
// both must use the SAME step for a given sheet width, or the ruler ends up
// showing tick marks (and labels) that don't line up with any grid line.
// They used to compute this independently (grid: 2 tiers off sheetWidth
// alone; ruler: 3 tiers, also off sheetWidth alone) and drifted apart for
// any sheet/offcut ≤1000mm wide, where the grid only drew lines every 100mm
// while the ruler ticked every 50mm.
// In inch mode the step is a whole number of inches, so the ruler reads 0", 12", 24" and not millimeters.
export function gridIntervalMm(sheetWidthMm: number, unit: 'mm' | 'inch' = 'mm'): number {
  if (unit === 'inch') return (sheetWidthMm > 2000 ? 12 : sheetWidthMm > 1000 ? 6 : 2) * 25.4;
  if (sheetWidthMm > 2000) return 200;
  if (sheetWidthMm > 1000) return 100;
  return 50;
}
