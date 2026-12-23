import { toMm } from './units';

/** Reading cut lists the way spreadsheets in Polish, German and English save them. */

export type CsvUnit = 'mm' | 'cm' | 'inch';
type Column = 'name' | 'material' | 'width' | 'height' | 'quantity' | 'grain';

/** Lower case without diacritics: „Szerokość” → "szerokosc". */
function fold(text: string): string {
  return text.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/ł/g, 'l').replace(/ß/g, 'ss');
}

/**
 * The file as text. Excel saves plain "CSV" in the Windows code page, not UTF-8, so „Półka”
 * arrives as bytes that are not valid UTF-8. Windows-1250 also has the German letters
 * at the same places as the Western code page.
 */
export function decodeCsv(bytes: Uint8Array): string {
  const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe;
  let text: string;
  try {
    text = new TextDecoder(utf16 ? 'utf-16le' : 'utf-8', { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder('windows-1250').decode(bytes);
  }
  // Excel's own hint line; it is not a header.
  return text.replace(/^sep=.\r?\n/i, '');
}

/** The separator, when the header settles it: decimal commas in the rows could mislead a guess. */
export function headerDelimiter(text: string): string {
  const header = text.slice(0, text.search(/[\r\n]|$/));
  return header.includes(';') ? ';' : header.includes('\t') ? '\t' : '';
}

const COLUMN_NAMES: Record<Column, RegExp[]> = {
  name: [/^(name|nazwa|element|formatka|part|label|bezeichnung|teil)\b/],
  material: [/^(material|plyta)/],
  width: [/width|^szer|^breite/],
  // A length only stands in when the file has no height: "length × width" lists are common.
  height: [/height|^wys|^hohe/, /^(length|dlug|lange)/],
  quantity: [/^(quantity|qty|ilosc|liczba|szt|menge|anzahl|stuck)/],
  grain: [/^(grain|sloj|usloj|kierunek (usloj|sloj)|maserung|faserrichtung)/],
};

export function findColumn(fields: string[] | undefined, column: Column): string | undefined {
  for (const pattern of COLUMN_NAMES[column]) {
    const field = fields?.find(f => pattern.test(fold(f)));
    if (field !== undefined) return field;
  }
  return undefined;
}

/**
 * exportCsv labels its width/height columns with the unit they were written in
 * (e.g. "Width (inch)"). Reading that back off the header — rather than trusting
 * whatever unit the app happens to be displaying at import time — means a file
 * exported in mm still imports correctly even if the app has since switched to
 * inches, and vice versa.
 */
export function detectUnitFromHeaders(fields: string[] | undefined, fallback: 'mm' | 'inch'): CsvUnit {
  const header = fold(findColumn(fields, 'width') ?? '');
  if (/inch|\b(cal|cale|zoll)\b/.test(header)) return 'inch';
  if (/\bcm\b/.test(header)) return 'cm';
  if (/\bmm\b/.test(header)) return 'mm';
  return fallback;
}

const CELL_UNITS: Record<string, CsvUnit> = { mm: 'mm', cm: 'cm', in: 'inch', inch: 'inch', '"': 'inch', '″': 'inch' };

/**
 * A dimension cell in mm, or null when it is not a positive number. Cells are read whole:
 * parseFloat() stops at the first character it does not know, which turned „720,5” into 720
 * and „1 200” into 1 without a word. `delimiter` settles what a lone mark before three digits
 * means: "1,200" in a comma-separated (English) file and "1.200" in a semicolon-separated
 * (German) one are both 1200. Inches are left out of the latter, 12.125 being a common size.
 */
export function parseDimension(raw: string | undefined, unit: CsvUnit, delimiter: string): number | null {
  let text = (raw ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  const suffix = text.match(/ ?(mm|cm|inch|in|"|″)$/);
  if (suffix) {
    unit = CELL_UNITS[suffix[1]];
    text = text.slice(0, -suffix[0].length);
  }

  let value: number;
  const fraction = text.match(/^(?:(\d+)[ -])?(\d+)\/(\d+)$/);
  if (fraction) {
    value = Number(fraction[1] ?? 0) + Number(fraction[2]) / Number(fraction[3]);
  } else {
    text = text.replace(/(\d) (?=\d{3}(?!\d))/g, '$1');
    const commaThousands = delimiter === ',' && /^[1-9]\d{0,2}(,\d{3})+$/.test(text);
    const dotThousands = delimiter === ';' && unit !== 'inch' && /^[1-9]\d{0,2}(\.\d{3})+$/.test(text);
    if (dotThousands) text = text.replace(/\./g, '');
    else if (commaThousands || text.lastIndexOf('.') > text.lastIndexOf(',')) text = text.replace(/,/g, '');
    else if (text.includes(',')) text = text.replace(/\./g, '').replace(',', '.');
    if (!/^(\d+\.?\d*|\.\d+)$/.test(text)) return null;
    value = Number(text);
  }
  if (!Number.isFinite(value) || value <= 0) return null;
  // Rounded only to drop floating-point noise (72.05 cm is 720.5 mm, not 720.4999…).
  return unit === 'cm' ? Math.round(value * 1e5) / 1e4 : toMm(value, unit);
}

/** „4 szt.”, "4 pcs" and "4,00" are still four pieces. */
export const quantityText = (raw: string | undefined): string =>
  (raw ?? '').trim().replace(/[.,]0+$/, '').replace(/ ?(szt|pcs|stk|stuck|stück|x)\.?$/i, '');

/** The grain direction, or null for a word that is none of the known ones. */
export function parseGrain(raw: string | undefined): 'none' | 'horizontal' | 'vertical' | null {
  const text = fold(raw ?? '');
  if (/^(none|brak|nie|keine?|-)?$/.test(text)) return 'none';
  if (/^(horizontal|poziom)/.test(text)) return 'horizontal';
  if (/^(vertical|vertikal|pion)/.test(text)) return 'vertical';
  return null;
}
