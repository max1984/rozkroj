import Papa from 'papaparse';
import type { Language } from '../i18n';
import type { PieceDefinition, MaterialStock } from '../types';
import { decodeCsv, detectUnitFromHeaders, findColumn, headerDelimiter, parseDimension, parseGrain, quantityText } from './csvFormat';
import { getPieceColor } from './colors';
import { parsePositiveInt } from './validation';
import { MAX_PIECE_QUANTITY } from '../constants/defaults';
import { nanoid } from 'nanoid';

/**
 * Neutralizes CSV/formula injection: spreadsheet apps (Excel, Sheets) treat a
 * cell starting with =, +, -, @, tab, or CR as a formula, which lets a
 * crafted piece/material name (e.g. from a shared project file) run
 * arbitrary commands when the exported CSV is later opened by someone else.
 * Prefixing with a single quote forces it to be read as literal text.
 */
export function sanitizeCsvField(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

/**
 * Inverse of sanitizeCsvField. exportCsv prefixes a Name/Material cell that
 * starts with =, +, -, @, tab or CR with a protective `'`, so a spreadsheet
 * app treats it as literal text instead of a formula — but importCsv read
 * those two cells straight off the parsed row with no matching un-prefix
 * step. Re-importing the app's own exported CSV (or a CSV merged/re-saved by
 * a spreadsheet app, which preserves a leading literal quote character as
 * plain text rather than stripping it) permanently baked that `'` into the
 * piece's Name forever after, and for Material, broke the exact-name lookup
 * in `byName` entirely — the material's actual stored name never had the
 * quote, so a perfectly valid Material cell like "'-18mm MDF" (round-tripped
 * from a material named "-18mm MDF") silently counted as unmatched and fell
 * back to the default material instead.
 */
export function desanitizeCsvField(value: string): string {
  return /^'[=+\-@\t\r]/.test(value) ? value.slice(1) : value;
}

export function edgesToString(p: PieceDefinition): string {
  const edges: string[] = [];
  if (p.edgeBanding.top) edges.push('top');
  if (p.edgeBanding.right) edges.push('right');
  if (p.edgeBanding.bottom) edges.push('bottom');
  if (p.edgeBanding.left) edges.push('left');
  return edges.join('+');
}

export function edgesFromString(value: string | undefined): PieceDefinition['edgeBanding'] {
  const set = new Set((value ?? '').toLowerCase().split('+').map(s => s.trim()));
  return { top: set.has('top'), right: set.has('right'), bottom: set.has('bottom'), left: set.has('left') };
}

/**
 * Excel splits a CSV into columns by the system's list separator, which is a semicolon where
 * the comma is the decimal mark (Polish, German). The byte order mark tells it the file is UTF-8.
 */
export function exportCsv(pieces: PieceDefinition[], materials: MaterialStock[], unit: 'mm' | 'inch', language: Language = 'en'): void {
  const materialMap = new Map(materials.map(m => [m.id, m.name]));
  const decimalComma = language !== 'en';
  const size = (mm: number) => {
    const text = unit === 'inch' ? (mm / 25.4).toFixed(4) : String(mm);
    return decimalComma ? text.replace('.', ',') : text;
  };
  const rows = pieces.map(p => ({
    Name: sanitizeCsvField(p.name),
    Material: sanitizeCsvField(materialMap.get(p.materialId) ?? ''),
    [`Width (${unit})`]: size(p.width),
    [`Height (${unit})`]: size(p.height),
    Quantity: p.quantity,
    Grain: p.grain,
    RotationAllowed: p.rotationAllowed,
    Priority: p.priority,
    EdgeBanding: edgesToString(p),
  }));
  const csv = `\uFEFF${Papa.unparse(rows, { delimiter: decimalComma ? ';' : ',' })}`;
  const blob = new Blob([csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'cut-list.csv';
  a.click();
  // Some browsers (older Firefox/Safari) read the blob asynchronously after
  // the click, so revoking the URL synchronously right after can race the
  // read and silently abort the download — defer it a tick instead.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function importCsv(
  file: File,
  unit: 'mm' | 'inch',
  existingCount: number,
  materials: MaterialStock[],
  onDone: (pieces: PieceDefinition[], unmatchedMaterialCount: number, invalidDimensionCount: number, invalidGrainCount: number, excessiveQuantityCount: number) => void,
  onError: (msg: string) => void,
  parseErrorMessage: string
): void {
  const defaultMaterialId = materials[0]?.id ?? '';
  const byName = new Map(materials.map(m => [m.name.toLowerCase(), m.id]));

  const readRows = (bytes: Uint8Array) => {
    try {
      const text = decodeCsv(bytes);
      // 'greedy' also skips the rows of bare separators Excel leaves below a table.
      const result = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: 'greedy', delimiter: headerDelimiter(text) });
      const { fields, delimiter } = result.meta;
      const csvUnit = detectUnitFromHeaders(fields, unit);
      const nameField = findColumn(fields, 'name') ?? '';
      const materialField = findColumn(fields, 'material') ?? '';
      const widthField = findColumn(fields, 'width') ?? '';
      const heightField = findColumn(fields, 'height') ?? '';
      const quantityField = findColumn(fields, 'quantity') ?? '';
      const grainField = findColumn(fields, 'grain') ?? '';
      let unmatchedMaterialCount = 0;
      let invalidDimensionCount = 0;
      let invalidGrainCount = 0;
      let excessiveQuantityCount = 0;
      const pieces: PieceDefinition[] = [];
      result.data.forEach((row, i) => {
        const name = desanitizeCsvField(row[nameField] || '') || `Piece ${existingCount + i + 1}`;
        const width = parseDimension(row[widthField], csvUnit, delimiter);
        const height = parseDimension(row[heightField], csvUnit, delimiter);
        // A non-numeric or zero/negative cell would otherwise silently become a
        // piece the optimizer can never place, with no indication to the user
        // that the row was dropped (NaN/0 comparisons in the packer are just
        // always false, so the piece vanishes from the layout instead of erroring).
        if (width === null || height === null) {
          invalidDimensionCount++;
          return;
        }
        const materialCell = desanitizeCsvField(row[materialField] || '').trim();
        const matchedId = byName.get(materialCell.toLowerCase());
        // A non-empty Material cell that matches nothing (typo, or a name
        // from a different project) would otherwise silently land on
        // whatever material happens to be first, with no indication to
        // the user that the assignment didn't actually come from the file.
        if (materialCell && !matchedId) unmatchedMaterialCount++;
        const materialId = matchedId ?? defaultMaterialId;
        // An unknown word falls back to "none", but is counted so the user hears about it.
        const grain = parseGrain(row[grainField]);
        if (grain === null) invalidGrainCount++;
        pieces.push({
          id: nanoid(),
          name,
          materialId,
          width,
          height,
          // Same rule as the manual add-piece form: a non-integer or missing
          // cell used to reach parseInt() directly, which produced NaN (not
          // the same gap as a missing column, which legitimately defaults to 1).
          // A WILDLY excessive one (typo'd extra digit, hand-edited/foreign
          // export) is clamped rather than dropped to 1 like a genuinely
          // unparseable cell — the row still gets a usable, placeable
          // quantity instead of losing almost all of it — but still counted
          // so the user knows the file asked for more than this clamp allows
          // (expandPieces() in optimizer.ts loops `quantity` times per piece;
          // unclamped, a huge value freezes the tab trying to pack it).
          quantity: (() => {
            const n = parsePositiveInt(quantityText(row[quantityField]));
            if (n !== null && n > MAX_PIECE_QUANTITY) {
              excessiveQuantityCount++;
              return MAX_PIECE_QUANTITY;
            }
            return n ?? 1;
          })(),
          grain: grain ?? 'none',
          rotationAllowed: row['RotationAllowed']?.toLowerCase() !== 'false',
          priority: row['Priority']?.toLowerCase() === 'true',
          edgeBanding: edgesFromString(row['EdgeBanding']),
          color: getPieceColor(existingCount + i),
        });
      });
      onDone(pieces, unmatchedMaterialCount, invalidDimensionCount, invalidGrainCount, excessiveQuantityCount);
    } catch {
      onError(parseErrorMessage);
    }
  };

  const reader = new FileReader();
  reader.onload = () => readRows(new Uint8Array(reader.result as ArrayBuffer));
  // Shown to the user as a plain alert() (see PieceList.tsx), so never the raw browser message.
  reader.onerror = () => onError(parseErrorMessage);
  reader.readAsArrayBuffer(file);
}
