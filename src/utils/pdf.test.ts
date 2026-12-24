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
    getTextWidth(s: string) { return s.length * this.fontSize * 0.21; }
    fontSize = 0;
    setFontSize(size: number) { this.fontSize = size; }
    setTextColor() {}
    setFillColor() {}
    setDrawColor() {}
    setLineWidth() {}
    text(s: string, x: number, y: number, opts?: { angle?: number }) {
      textCalls.push(s);
      textY.push(y);
      const width = this.getTextWidth(s);
      const height = this.fontSize * 0.27; // cap height in mm
      textBoxes.push(opts?.angle === 90 ? { s, x: x - height, y: y - width, w: height, h: width } : { s, x, y: y - height, w: width, h: height });
    }
    rect(x: number, y: number, w: number, h: number) { rectCalls.push({ w, h }); rectBoxes.push({ x, y, w, h }); }
    line() { lineCalls++; }
    setLineDashPattern(pattern: number[]) { dashCalls.push(pattern.length); }
    addPage() {}
    addFileToVFS(name: string) { fontFiles.push(name); }
    addFont(_file: string, name: string, style: string) { fontsAdded.push(`${name}/${style}`); }
    setFont(name: string) { fontsSet.push(name); }
    save(filename: string) { savedFilename = filename; }
  },
}));
vi.mock('jspdf-autotable', () => ({ default: (_doc: unknown, opts: { styles?: { font?: string }; head?: string[][]; body?: string[][] }) => { bodies.push(opts.body ?? []); tableFonts.push(opts.styles?.font); heads.push(...(opts.head ?? [])); } }));
let heads: string[][] = [];
let bodies: string[][][] = [];
let textY: number[] = [];
interface Box { x: number; y: number; w: number; h: number }
let textBoxes: (Box & { s: string })[] = [];
let rectBoxes: Box[] = [];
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
    rectBoxes = [];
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

  it('spreads out numbers of parallel cuts narrower apart than a number box, instead of stacking them', async () => {
    const narrowOffcuts = {
      sheetIndex: 0, materialId: 'm1', width: 2440, height: 1220, placedPieces: [],
      freeRects: [], usableArea: 2440 * 1220, wastedArea: 0, wastePercent: 0,
      cuts: [
        { x1: 0, y1: 0, x2: 0, y2: 600 },
        { x1: 2, y1: 0, x2: 2, y2: 600 },
        { x1: 4, y1: 0, x2: 4, y2: 600 },
      ],
    };
    await generatePdf({ ...emptyLayout(), sheets: [narrowOffcuts] }, project(), false, 'Projekt');
    const numberBoxes = rectBoxes.filter(b => b.h === 3);
    expect(numberBoxes).toHaveLength(3);
    for (let i = 0; i < numberBoxes.length; i++) {
      for (let j = i + 1; j < numberBoxes.length; j++) {
        const a = numberBoxes[i];
        const b = numberBoxes[j];
        const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        expect(overlap, `boxes ${i} and ${j} overlap`).toBe(false);
      }
    }
    // These are vertical cuts only 2 input units apart (well under 1mm once scaled to page size), so a
    // number nudged sideways to clear an overlap would land closer to a neighbour's line than its own.
    const xs = numberBoxes.map(b => b.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(1);
    // Spread apart along the cuts (y) instead, by at least a box height each.
    const ys = numberBoxes.map(b => b.y).toSorted((a, b) => a - b);
    expect(ys[1] - ys[0]).toBeGreaterThanOrEqual(3);
    expect(ys[2] - ys[1]).toBeGreaterThanOrEqual(3);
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

describe('generatePdf — pieces that did not fit', () => {
  const p = { ...piece({ top: false, right: false, bottom: false, left: false }), name: 'Blat', width: 3100, height: 600, quantity: 3 };

  it('lists them above the cut list, with how many are missing', async () => {
    heads = []; bodies = [];
    const layout = { ...emptyLayout(), unplacedPieces: [1, 2].map(instanceIndex => ({ definitionId: p.id, instanceIndex })) };
    await generatePdf(layout, project({ pieces: [p] }), false, 'Projekt');
    expect(heads[0][0]).toBe('Did not fit, not on any sheet');
    expect(bodies[0]).toEqual([['Blat', '3100 mm', '600 mm', '2']]);
    expect(bodies[1][0][0]).toBe('Blat');
  });

  it('says which material they are when the project has more than one', async () => {
    heads = []; bodies = [];
    const materials = [...project().materials, { ...project().materials[0], id: 'm2', name: 'HDF' }];
    const layout = { ...emptyLayout(), unplacedPieces: [{ definitionId: p.id, instanceIndex: 0 }] };
    await generatePdf(layout, project({ pieces: [{ ...p, materialId: 'm2' }], materials }), false, 'Projekt');
    expect(heads[0]).toHaveLength(bodies[0][0].length);
    expect(bodies[0][0].slice(0, 2)).toEqual(['Blat', 'HDF']);
  });

  it('prints no such table when everything fits', async () => {
    heads = [];
    await generatePdf(emptyLayout(), project({ pieces: [p] }), false, 'Projekt');
    expect(heads).toHaveLength(1);
    expect(heads[0][0]).toBe('Name');
  });
});

describe('generatePdf — sheet page', () => {
  const sheet = (width: number, height: number) => ({
    sheetIndex: 0, materialId: 'm1', width, height, placedPieces: [], freeRects: [],
    usableArea: width * height, wastedArea: 0, wastePercent: 0, cuts: [{ x1: 0, y1: 600, x2: width, y2: 600 }],
  });

  it('keeps the ruler and the cut legend out of the bottom margin printers cannot reach', async () => {
    for (const [w, h] of [[2440, 1220], [2800, 2070], [600, 2000]]) {
      textY = [];
      await generatePdf({ ...emptyLayout(), sheets: [sheet(w, h)] }, project(), false, 'Projekt');
      expect(Math.max(...textY)).toBeLessThanOrEqual(200);
    }
  });

  it('marks the ruler in inches in inch mode', async () => {
    textCalls = [];
    await generatePdf({ ...emptyLayout(), sheets: [sheet(2440, 1220)] }, project({ unit: 'inch' }), false, 'Projekt');
    expect(textCalls).toEqual(expect.arrayContaining(['0"', '12"', '96"']));
    expect(textCalls).not.toContain('500');
  });
});

describe('generatePdf — cut numbers and piece labels', () => {
  it('never lets a cut number cover a digit of a piece size', async () => {
    const { runOptimizer } = await import('../algorithms/optimizer');
    const sizes = [[45, 215], [215, 45], [80, 260], [260, 80], [60, 190], [140, 150], [120, 400], [330, 60], [100, 100], [564, 80]];
    const covered: string[] = [];
    let labels = 0;
    for (const [sheetW, sheetH] of [[2440, 1220], [2800, 2070], [1220, 610]]) {
      for (let k = 0; k < sizes.length; k++) {
        const pieces = [0, 1, 2].map(i => {
          const [width, height] = sizes[(k + i * 3) % sizes.length];
          return { ...piece({ top: false, right: false, bottom: false, left: false }), id: `p${i}`, name: 'Listwa', width, height, quantity: 9, rotationAllowed: k % 2 === 0 };
        });
        const p = project({ pieces, algorithm: 'guillotine' });
        p.materials[0].size = { label: '', width: sheetW, height: sheetH };
        const layout = runOptimizer(pieces, p.materials, [], p.settings, 'guillotine');
        for (const sheet of layout.sheets) {
          textBoxes = []; rectBoxes = [];
          await generatePdf({ ...layout, sheets: [sheet] }, p, false, 'Projekt');
          const badges = rectBoxes.filter(r => r.w === 4.5 && r.h === 3);
          const dims = textBoxes.filter(t => t.s.includes(' × '));
          expect(badges.length).toBeGreaterThan(0);
          labels += dims.length;
          for (const t of dims) {
            if (badges.some(b => b.x < t.x + t.w && t.x < b.x + b.w && b.y < t.y + t.h && t.y < b.y + b.h)) covered.push(`${t.s} on ${sheetW}`);
          }
        }
      }
    }
    expect(labels).toBeGreaterThan(300);
    expect(covered).toEqual([]);
  });
});
