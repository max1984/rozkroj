export interface PlacedPiece {
  definitionId: string;
  instanceIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
  rotated: boolean;
  sheetIndex: number;
}

/** One straight saw cut on a sheet, in sheet coordinates (mm). */
export interface CutLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface FreeRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SheetLayout {
  sheetIndex: number;
  materialId: string;
  sourceOffcutId?: string;
  width: number;
  height: number;
  placedPieces: PlacedPiece[];
  freeRects: FreeRect[];
  /** Guillotine algorithm only: saw cuts in the order they can be made. */
  cuts?: CutLine[];
  usableArea: number;
  wastedArea: number;
  wastePercent: number;
}

export interface MaterialUsage {
  materialId: string;
  sheetCount: number;
  cost: number;
}

export interface LayoutResult {
  sheets: SheetLayout[];
  unplacedPieces: { definitionId: string; instanceIndex: number }[];
  totalWastePercent: number;
  materialUsage: MaterialUsage[];
  totalCost: number;
  computedAt: number;
}
