import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { LayoutResult, Project, PieceDefinition } from '../types';
import { formatDisplay } from './units';
import { totalBandingLengthMm, mapEdgeBandingForRotation } from './edgeBanding';
import { pieceDimsLabel } from './pieceLabels';

/** Every piece of text the PDF prints, so the export follows the app's language. */
export interface PdfLabels {
  /** One-letter codes for the top, right, bottom and left edge. */
  edgeCodes: [string, string, string, string];
  kerf: string;
  sheetsNeeded: string;
  totalWaste: string;
  materialCost: string;
  edgeBanding: string;
  name: string;
  material: string;
  width: string;
  height: string;
  qty: string;
  grain: string;
  rotation: string;
  priority: string;
  edges: string;
  yes: string;
  no: string;
  grainValues: { none: string; horizontal: string; vertical: string };
  sheets: string;
  cost: string;
  sheetTitle: (n: number, wastePercent: number) => string;
  offcut: string;
  cutLegend: string;
  /** Unit name in the table headers, e.g. „Szerokość (cale)”. */
  unitNames: { mm: string; inch: string };
}

export const PDF_LABELS_EN: PdfLabels = {
  edgeCodes: ['T', 'R', 'B', 'L'],
  kerf: 'Kerf',
  sheetsNeeded: 'Sheets needed',
  totalWaste: 'Total waste',
  materialCost: 'Material cost',
  edgeBanding: 'Edge banding',
  name: 'Name',
  material: 'Material',
  width: 'Width',
  height: 'Height',
  qty: 'Qty',
  grain: 'Grain',
  rotation: 'Rotation',
  priority: 'Priority',
  edges: 'Edges',
  yes: 'Yes',
  no: 'No',
  grainValues: { none: 'none', horizontal: 'horizontal', vertical: 'vertical' },
  sheets: 'Sheets',
  cost: 'Cost',
  sheetTitle: (n, waste) => `Sheet ${n} — ${waste}% waste`,
  offcut: 'offcut',
  cutLegend: 'Blue dashed lines: cut sequence, cut in numbered order.',
  unitNames: { mm: 'mm', inch: 'inch' },
};

export function edgesLabel(p: PieceDefinition, codes: PdfLabels['edgeCodes'] = PDF_LABELS_EN.edgeCodes): string {
  const letters = [
    p.edgeBanding.top ? codes[0] : '',
    p.edgeBanding.right ? codes[1] : '',
    p.edgeBanding.bottom ? codes[2] : '',
    p.edgeBanding.left ? codes[3] : '',
  ].filter(Boolean);
  return letters.join('');
}


export async function generatePdf(
  layout: LayoutResult,
  project: Project,
  allOnOnePage: boolean,
  defaultName: string,
  L: PdfLabels = PDF_LABELS_EN
): Promise<void> {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  // The built-in PDF fonts have no Polish letters (ą, ł, ż…), so names typed in Polish came out garbled.
  const { PDF_FONT_NAME, DEJAVU_SANS_REGULAR, DEJAVU_SANS_BOLD } = await import('./pdfFont');
  doc.addFileToVFS('DejaVuSans.ttf', DEJAVU_SANS_REGULAR);
  doc.addFont('DejaVuSans.ttf', PDF_FONT_NAME, 'normal');
  doc.addFileToVFS('DejaVuSans-Bold.ttf', DEJAVU_SANS_BOLD);
  doc.addFont('DejaVuSans-Bold.ttf', PDF_FONT_NAME, 'bold');
  doc.setFont(PDF_FONT_NAME, 'normal');
  const pageW = 297;
  const pageH = 210;
  const margin = 10;

  const materialMap = new Map(project.materials.map(m => [m.id, m]));
  const unit = project.unit;

  // Same conversion the on-screen piece list/summary use (useUnitDisplay's
  // `format`) — this used to roll its own decimal-inch formatting instead
  // (e.g. "23.50\""), so a shop using inches saw fractional measurements
  // ("23 1/2\"") everywhere on screen but decimals in the one document
  // actually meant to be read with a tape measure at the saw.
  const formatVal = (mm: number) => formatDisplay(mm, unit);
  const formatCost = (v: number) => v.toFixed(2);

  // --- Cut list table first page ---
  doc.setFontSize(16);
  doc.text(project.name, margin, margin + 5);
  doc.setFontSize(9);
  const costLine = layout.totalCost > 0 ? ` | ${L.materialCost}: ${formatCost(layout.totalCost)}` : '';
  // Same fix as SummaryPanel.tsx: totalBandingLengthMm(project.pieces) used the
  // raw piece DEFINITIONS (full requested quantity), so this overstated the
  // banding total by exactly the tape the pieces that didn't fit this run
  // (layout.unplacedPieces) would have needed — on-screen this was already
  // corrected, but the PDF (the actual cutting/ordering document) still printed
  // the inflated figure.
  const unplacedCounts = new Map<string, number>();
  for (const u of layout.unplacedPieces) {
    unplacedCounts.set(u.definitionId, (unplacedCounts.get(u.definitionId) ?? 0) + 1);
  }
  const placedOnlyPieces = project.pieces.map(p =>
    unplacedCounts.has(p.id) ? { ...p, quantity: Math.max(0, p.quantity - unplacedCounts.get(p.id)!) } : p
  );
  const bandingMm = totalBandingLengthMm(placedOnlyPieces);
  const bandingLine = bandingMm > 0 ? ` | ${L.edgeBanding}: ${formatVal(Math.round(bandingMm))}` : '';
  doc.text(`${L.kerf}: ${formatVal(project.settings.sawKerf)} | ${L.sheetsNeeded}: ${layout.sheets.length} | ${L.totalWaste}: ${layout.totalWastePercent}%${costLine}${bandingLine}`, margin, margin + 12);

  const showMaterialColumn = project.materials.length > 1;
  const tableRows = project.pieces.map(p => {
    const row = [p.name];
    if (showMaterialColumn) row.push(materialMap.get(p.materialId)?.name ?? '');
    row.push(formatVal(p.width), formatVal(p.height), String(p.quantity), L.grainValues[p.grain] ?? p.grain, p.rotationAllowed ? L.yes : L.no, p.priority ? '★' : '', edgesLabel(p, L.edgeCodes));
    return row;
  });

  const head = [L.name];
  if (showMaterialColumn) head.push(L.material);
  const unitName = L.unitNames[unit] ?? unit;
  head.push(`${L.width} (${unitName})`, `${L.height} (${unitName})`, L.qty, L.grain, L.rotation, L.priority, L.edges);

  autoTable(doc, {
    startY: margin + 18,
    head: [head],
    body: tableRows,
    styles: { fontSize: 8, font: PDF_FONT_NAME },
    headStyles: { fillColor: [37, 99, 235] },
  });

  if (layout.materialUsage.length > 0 && showMaterialColumn) {
    const usageRows = layout.materialUsage.map(u => {
      const m = materialMap.get(u.materialId);
      return [m?.name ?? u.materialId, String(u.sheetCount), m && m.pricePerSheet > 0 ? formatCost(u.cost) : '—'];
    });
    autoTable(doc, {
      startY: (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6,
      head: [[L.material, L.sheets, L.cost]],
      body: usageRows,
      styles: { fontSize: 8, font: PDF_FONT_NAME },
      headStyles: { fillColor: [37, 99, 235] },
      tableWidth: 100,
    });
  }

  // --- Sheet layout pages ---
  const drawSheet = (sheetIdx: number, offsetX: number, offsetY: number, maxW: number, maxH: number, withCuts = false) => {
    const sheet = layout.sheets[sheetIdx];
    const material = materialMap.get(sheet.materialId);
    const sheetW = sheet.width;
    const sheetH = sheet.height;
    const scale = Math.min(maxW / sheetW, maxH / sheetH);
    const sw = sheetW * scale;
    const sh = sheetH * scale;

    // Sheet border
    doc.setDrawColor(100, 100, 100);
    doc.setLineWidth(0.3);
    doc.rect(offsetX, offsetY, sw, sh);

    // Sheet label
    doc.setFontSize(7);
    doc.setTextColor(100);
    const materialLabel = showMaterialColumn && material ? ` (${material.name})` : '';
    const offcutLabel = sheet.sourceOffcutId ? ` [${L.offcut}]` : '';
    doc.text(`${L.sheetTitle(sheetIdx + 1, sheet.wastePercent)}${materialLabel}${offcutLabel}`, offsetX, offsetY - 1);

    // Pieces
    for (const pp of sheet.placedPieces) {
      const def = project.pieces.find(p => p.id === pp.definitionId);
      if (!def) continue;
      const x = offsetX + pp.x * scale;
      const y = offsetY + pp.y * scale;
      const w = pp.width * scale;
      const h = pp.height * scale;

      const hex = def.color;
      const r = parseInt(hex.slice(1, 3), 16);
      const g = parseInt(hex.slice(3, 5), 16);
      const b = parseInt(hex.slice(5, 7), 16);

      doc.setFillColor(r, g, b);
      doc.setDrawColor(Math.max(0, r - 40), Math.max(0, g - 40), Math.max(0, b - 40));
      doc.setLineWidth(0.2);
      doc.rect(x, y, w, h, 'FD');

      if (w > 8 && h > 5) {
        // Same information as the on-screen sheet: "[R]" for a piece the optimizer turned 90°
        // (the PDF font has no ↻ glyph) and, where there is room, its size as placed.
        const fontSize = Math.min(6, w * 0.5, h * 0.8);
        doc.setFontSize(fontSize);
        doc.setTextColor(255, 255, 255);
        const name = def.name.length > 12 ? def.name.slice(0, 11) + '…' : def.name;
        const label = pp.rotated ? `[R] ${name}` : name;
        const lineH = fontSize * 0.45;
        const showDims = h > lineH * 2 + 2;
        doc.text(label, x + 1, y + h / 2 + (showDims ? 0 : 1));
        if (showDims) doc.text(pieceDimsLabel(pp.width, pp.height, unit), x + 1, y + h / 2 + lineH + 1);
      }

      const banding = mapEdgeBandingForRotation(def.edgeBanding, pp.rotated);
      if (banding.top || banding.right || banding.bottom || banding.left) {
        doc.setDrawColor(217, 119, 6);
        doc.setLineWidth(0.6);
        if (banding.top) doc.line(x, y, x + w, y);
        if (banding.bottom) doc.line(x, y + h, x + w, y + h);
        if (banding.left) doc.line(x, y, x, y + h);
        if (banding.right) doc.line(x + w, y, x + w, y + h);
      }
    }

    // Guillotine cut sequence: numbered dashed lines, on full-size sheet pages only (the
    // all-on-one-page overview cells are too small for numbers to stay readable).
    if (withCuts && sheet.cuts && sheet.cuts.length > 0) {
      doc.setDrawColor(37, 99, 235);
      doc.setLineWidth(0.4);
      doc.setLineDashPattern([2, 1], 0);
      for (const cut of sheet.cuts) {
        doc.line(offsetX + cut.x1 * scale, offsetY + cut.y1 * scale, offsetX + cut.x2 * scale, offsetY + cut.y2 * scale);
      }
      doc.setLineDashPattern([], 0);
      doc.setFontSize(6);
      sheet.cuts.forEach((cut, i) => {
        // Badge at the start of the cut, kept inside the sheet outline.
        const bx = Math.min(offsetX + cut.x1 * scale + 0.5, offsetX + sw - 5);
        const by = Math.min(offsetY + cut.y1 * scale + 0.5, offsetY + sh - 3.5);
        doc.setFillColor(37, 99, 235);
        doc.rect(bx, by, 4.5, 3, 'F');
        doc.setTextColor(255, 255, 255);
        doc.text(String(i + 1), bx + 2.25, by + 2.3, { align: 'center' });
      });
      doc.setFontSize(7);
      doc.setTextColor(37, 99, 235);
      doc.text(L.cutLegend, offsetX, offsetY + sh + 9);
    }

    // Ruler
    doc.setTextColor(150);
    doc.setFontSize(6);
    doc.setDrawColor(150);
    doc.setLineWidth(0.2);
    const tickStep = sheetW > 2000 ? 500 : 200; // mm
    for (let mm = 0; mm <= sheetW; mm += tickStep) {
      const tx = offsetX + mm * scale;
      doc.line(tx, offsetY + sh, tx, offsetY + sh + 2);
      doc.text(`${mm}`, tx - 3, offsetY + sh + 5);
    }
  };

  if (allOnOnePage) {
    const cols = Math.ceil(Math.sqrt(layout.sheets.length));
    const rows = Math.ceil(layout.sheets.length / cols);
    // With enough sheets (MAX_PIECE_QUANTITY is 1000 per piece, so a few
    // piece types easily produce hundreds of sheets), cols/rows grow large
    // enough that subtracting the fixed inter-cell gutter (5mm/8mm) leaves a
    // ZERO or NEGATIVE cell size (e.g. 484 sheets -> 22x22 grid -> cellH =
    // 170/22 - 8 ≈ -0.27mm). drawSheet() then computes a negative `scale`,
    // so every sheet rect/piece on this page is drawn with negative width
    // and height — not a crash, but a garbled, illegible overview page with
    // no indication anything went wrong. Clamping to a small positive floor
    // keeps every cell a real (if tiny and overlapping) rectangle instead.
    const cellW = Math.max(3, (pageW - margin * 2) / cols - 5);
    const cellH = Math.max(3, (pageH - margin * 2 - 20) / rows - 8);
    doc.addPage();
    layout.sheets.forEach((_, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      drawSheet(i, margin + col * (cellW + 5), margin + 10 + row * (cellH + 8), cellW, cellH);
    });
  } else {
    const layoutW = pageW - margin * 2;
    const layoutH = pageH - margin * 2 - 15;
    for (let i = 0; i < layout.sheets.length; i++) {
      doc.addPage();
      drawSheet(i, margin, margin + 15, layoutW, layoutH, true);
    }
  }

  // Same "empty/whitespace project name -> confusing exported filename"
  // bug already fixed for the JSON export (useLocalStorage.ts's
  // exportToFile, safeName) — this was the sibling PDF export path that
  // fix never reached: an unnamed project exported `-cutlist.pdf` instead
  // of the usual, friendly default-name fallback.
  const safeName = project.name.trim() || defaultName;
  doc.save(`${safeName.replace(/\s+/g, '_')}-cutlist.pdf`);
}
