import { afterEach, describe, expect, it, vi } from 'vitest';
import { edgesLabel, generatePdf } from './pdf';
import type { LayoutResult, PieceDefinition, Project } from '../types';

function piece(edgeBanding: PieceDefinition['edgeBanding']): PieceDefinition {
  return {
    id: 'p1', name: 'Piece', materialId: 'm1', width: 100, height: 100, quantity: 1,
    grain: 'none', rotationAllowed: true, priority: false, edgeBanding, color: '#000000',
  };
}

// generatePdf() only ever reaches jsPDF/autoTable through their public API
// (text/rect/line/addPage/save, …) — stub those instead of letting the real
// libraries render, so these tests exercise generatePdf()'s OWN logic
// (filename, table rows, sheet layout math) without needing a real canvas.
let savedFilename = '';
let textCalls: string[] = [];
let rectCalls: { w: number; h: number }[] = [];
let lineCalls = 0;
let dashCalls: number[] = [];
vi.mock('jspdf', () => ({
  default: class {
    lastAutoTable = { finalY: 0 };
    setFontSize() {}
    setTextColor() {}
    setFillColor() {}
    setDrawColor() {}
    setLineWidth() {}
    text(s: string) { textCalls.push(s); }
    rect(_x: number, _y: number, w: number, h: number) { rectCalls.push({ w, h }); }
    line() { lineCalls++; }
    setLineDashPattern(pattern: number[]) { dashCalls.push(pattern.length); }
    addPage() {}
    addFileToVFS(name: string) { fontFiles.push(name); }
    addFont(_file: string, name: string, style: string) { fontsAdded.push(`${name}/${style}`); }
    setFont(name: string) { fontsSet.push(name); }
    save(filename: string) { savedFilename = filename; }
  },
}));
vi.mock('jspdf-autotable', () => ({ default: (_doc: unknown, opts: { styles?: { font?: string }; head?: string[][] }) => { tableFonts.push(opts.styles?.font); heads.push(...(opts.head ?? [])); } }));
let heads: string[][] = [];
let fontFiles: string[] = [];
let fontsAdded: string[] = [];
let fontsSet: string[] = [];
let tableFonts: (string | undefined)[] = [];

function emptyLayout(): LayoutResult {
  return { sheets: [], unplacedPieces: [], totalWastePercent: 0, materialUsage: [], totalCost: 0, computedAt: 0 };
}

function project(overrides: Partial<Project> = {}): Project {
  return {
    id: 'proj1', name: 'My Project', createdAt: 0, updatedAt: 0,
    settings: { sawKerf: 3, freshEdge: false, freshEdgeTrim: 0 },
    materials: [{ id: 'm1', name: 'Chipboard', color: '#000', size: { label: 'Sheet', width: 2440, height: 1220 }, pricePerSheet: 0 }],
    unit: 'mm', algorithm: 'maxrects', pieces: [], offcutStock: [],
    ...overrides,
  };
}

describe('generatePdf — exported filename', () => {
  afterEach(() => {
    savedFilename = '';
    textCalls = [];
  });

  it('names the file after the project', async () => {
    await generatePdf(emptyLayout(), project({ name: 'My Project' }), false, 'New Project');
    expect(savedFilename).toBe('My_Project-cutlist.pdf');
  });

  it(
    'regression: falls back to the default project name instead of an empty-name filename — ' +
      "same bug class as useLocalStorage.ts's exportToFile, Toolbar's rename field has no " +
      'minimum-length validation so projectName can be blank mid-edit',
    async () => {
      await generatePdf(emptyLayout(), project({ name: '' }), false, 'New Project');
      expect(savedFilename).toBe('New_Project-cutlist.pdf');
    }
  );

  it('also falls back for a whitespace-only name', async () => {
    await generatePdf(emptyLayout(), project({ name: '   ' }), false, 'New Project');
    expect(savedFilename).toBe('New_Project-cutlist.pdf');
  });
});

describe('generatePdf — edge banding total', () => {
  afterEach(() => {
    textCalls = [];
  });

  it(
    'regression: totalBandingLengthMm(project.pieces) counted the full requested quantity, including ' +
      "instances that didn't fit this run (layout.unplacedPieces) — the printed cut-list total was " +
      'inflated by exactly the tape those unplaced instances would have needed, same bug already fixed ' +
      'for the on-screen SummaryPanel but still present in the PDF (the actual cutting/ordering document)',
    async () => {
      const p = piece({ top: true, right: true, bottom: true, left: true });
      p.quantity = 2; // 2 requested, only 1 fits this run
      const layout: LayoutResult = {
        ...emptyLayout(),
        unplacedPieces: [{ definitionId: p.id, instanceIndex: 1 }],
      };
      await generatePdf(layout, project({ pieces: [p] }), false, 'New Project');

      // Fully banded 100x100 piece: 400mm/instance. 2 requested but only 1
      // placed — the printed total must reflect 400mm, not 800mm.
      const summaryLine = textCalls.find(s => s.includes('Edge banding:'));
      expect(summaryLine).toContain('400 mm');
      expect(summaryLine).not.toContain('800 mm');
    }
  );
});

describe('generatePdf — inch unit formatting', () => {
  afterEach(() => {
    textCalls = [];
  });

  it(
    'regression: printed inch values as plain 2-decimal numbers (e.g. "3.50\\"") instead of the ' +
      "fractional-inch format the on-screen piece list/summary already use (useUnitDisplay's " +
      '`format` -> formatDisplay -> toFractionalInch, nearest 1/32") — a shop using inches saw ' +
      'fractions everywhere on screen but decimals in the one document actually meant to be read ' +
      'with a tape measure at the saw',
    async () => {
      await generatePdf(
        emptyLayout(),
        project({ unit: 'inch', settings: { sawKerf: 88.9, freshEdge: false, freshEdgeTrim: 0 } }),
        false,
        'New Project'
      );
      const kerfLine = textCalls.find(s => s.startsWith('Kerf:'));
      expect(kerfLine).toContain('3 1/2"');
      expect(kerfLine).not.toContain('3.50"');
    }
  );
});

describe('generatePdf — "all on one page" overview with many sheets', () => {
  afterEach(() => {
    rectCalls = [];
  });

  it(
    'regression: with enough sheets, the grid cell size (page size minus a fixed inter-cell ' +
      'gutter, divided by cols/rows) went zero or negative — drawSheet() then computed a ' +
      'negative scale, so every sheet on the overview page was drawn with a negative-sized ' +
      'rect instead of a tiny-but-visible one',
    async () => {
      const sheets: LayoutResult['sheets'] = Array.from({ length: 500 }, (_, i) => ({
        sheetIndex: i,
        materialId: 'm1',
        width: 2440,
        height: 1220,
        placedPieces: [],
        freeRects: [],
        usableArea: 2440 * 1220,
        wastedArea: 0,
        wastePercent: 0,
      }));
      const layout: LayoutResult = { ...emptyLayout(), sheets };

      await generatePdf(layout, project(), true, 'New Project');

      expect(rectCalls.length).toBeGreaterThan(0);
      for (const { w, h } of rectCalls) {
        expect(w).toBeGreaterThan(0);
        expect(h).toBeGreaterThan(0);
      }
    }
  );
});

describe('edgesLabel', () => {
  it('returns an empty string when no edges are banded', () => {
    expect(edgesLabel(piece({ top: false, right: false, bottom: false, left: false }))).toBe('');
  });

  it('returns single-letter codes in top/right/bottom/left order', () => {
    expect(edgesLabel(piece({ top: true, right: false, bottom: true, left: true }))).toBe('TBL');
  });

  it('returns all four letters when fully banded', () => {
    expect(edgesLabel(piece({ top: true, right: true, bottom: true, left: true }))).toBe('TRBL');
  });
});

describe('generatePdf — Polish letters', () => {
  it('embeds a Unicode font and uses it for text and tables', async () => {
    fontFiles = []; fontsAdded = []; fontsSet = []; tableFonts = [];
    await generatePdf(emptyLayout(), project({ name: 'Szafka łazienkowa' }), false, 'Projekt');
    expect(fontFiles).toEqual(['DejaVuSans.ttf', 'DejaVuSans-Bold.ttf']);
    expect(fontsAdded).toEqual(['DejaVuSans/normal', 'DejaVuSans/bold']);
    expect(fontsSet[0]).toBe('DejaVuSans');
    expect(tableFonts.length).toBeGreaterThan(0);
    expect(tableFonts.every(f => f === 'DejaVuSans')).toBe(true);
  });
});

describe('generatePdf — piece labels on the sheet diagram', () => {
  afterEach(() => {
    textCalls = [];
  });

  it('marks rotated pieces with [R] and prints each piece size as placed', async () => {
    const p = { ...piece({ top: false, right: false, bottom: false, left: false }), name: 'Półka', width: 600, height: 400 };
    const sheet = {
      sheetIndex: 0, materialId: 'm1', width: 2440, height: 1220,
      placedPieces: [
        { definitionId: p.id, instanceIndex: 0, x: 0, y: 0, width: 400, height: 600, rotated: true, sheetIndex: 0 },
        { definitionId: p.id, instanceIndex: 1, x: 500, y: 0, width: 600, height: 400, rotated: false, sheetIndex: 0 },
      ],
      freeRects: [], usableArea: 2440 * 1220, wastedArea: 0, wastePercent: 0,
    };
    await generatePdf({ ...emptyLayout(), sheets: [sheet] }, project({ pieces: [p] }), false, 'Projekt');
    expect(textCalls).toContain('[R] Półka');
    expect(textCalls).toContain('Półka');
    expect(textCalls).toContain('400 × 600');
    expect(textCalls).toContain('600 × 400');
  });
});

describe('generatePdf — guillotine cut sequence', () => {
  afterEach(() => {
    textCalls = [];
    lineCalls = 0;
    dashCalls = [];
  });

  const sheetWithCuts = {
    sheetIndex: 0, materialId: 'm1', width: 2440, height: 1220, placedPieces: [],
    freeRects: [], usableArea: 2440 * 1220, wastedArea: 0, wastePercent: 0,
    cuts: [{ x1: 0, y1: 600, x2: 2440, y2: 600 }, { x1: 1200, y1: 0, x2: 1200, y2: 600 }],
  };

  it('draws numbered dashed cut lines and a legend on full-size sheet pages', async () => {
    await generatePdf({ ...emptyLayout(), sheets: [sheetWithCuts] }, project(), false, 'Projekt');
    expect(textCalls).toContain('1');
    expect(textCalls).toContain('2');
    expect(textCalls.some(t => t.startsWith('Blue dashed lines: cut sequence'))).toBe(true);
    expect(dashCalls).toEqual([2, 0]);
    expect(lineCalls).toBeGreaterThanOrEqual(2);
  });

  it('leaves cut lines off the all-on-one-page overview', async () => {
    await generatePdf({ ...emptyLayout(), sheets: [sheetWithCuts] }, project(), true, 'Projekt');
    expect(textCalls.some(t => t.startsWith('Blue dashed lines'))).toBe(false);
    expect(dashCalls).toEqual([]);
  });
});

describe('generatePdf — language', () => {
  afterEach(() => {
    textCalls = [];
  });

  it('prints the labels it is given, e.g. Polish from the app language', async () => {
    const { pl } = await import('../i18n/translations/pl');
    const sheet = {
      sheetIndex: 0, materialId: 'm1', width: 2440, height: 1220, placedPieces: [],
      freeRects: [], usableArea: 2440 * 1220, wastedArea: 0, wastePercent: 12,
      cuts: [{ x1: 0, y1: 600, x2: 2440, y2: 600 }],
    };
    await generatePdf({ ...emptyLayout(), sheets: [sheet] }, project(), false, 'Projekt', pl.pdf);
    expect(textCalls.some(t => t.startsWith('Rzaz:') && t.includes('Potrzebne arkusze: 1'))).toBe(true);
    expect(textCalls).toContain('Arkusz 1 — 12% odpadu');
    expect(textCalls).toContain(pl.pdf.cutLegend);
  });

  it('names the unit in table headers in the app language', async () => {
    const { pl } = await import('../i18n/translations/pl');
    heads = [];
    await generatePdf(emptyLayout(), project({ unit: 'inch' }), false, 'Projekt', pl.pdf);
    expect(heads.flat()).toContain('Szerokość (cale)');
  });

  it('translates edge codes', () => {
    const p = piece({ top: true, right: false, bottom: true, left: false });
    expect(edgesLabel(p, ['G', 'P', 'D', 'L'])).toBe('GD');
  });
});
