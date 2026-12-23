// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import Papa from 'papaparse';
import { desanitizeCsvField, edgesFromString, edgesToString, exportCsv, importCsv, sanitizeCsvField } from './csv';
import { detectUnitFromHeaders, parseDimension } from './csvFormat';
import { toMm } from './units';
import { MAX_PIECE_QUANTITY } from '../constants/defaults';
import type { MaterialStock, PieceDefinition } from '../types';

function piece(edgeBanding: PieceDefinition['edgeBanding']): PieceDefinition {
  return {
    id: 'p1', name: 'Piece', materialId: 'm1', width: 100, height: 100, quantity: 1,
    grain: 'none', rotationAllowed: true, priority: false, edgeBanding, color: '#000000',
  };
}

describe('detectUnitFromHeaders', () => {
  it('detects mm from a "Width (mm)" column', () => {
    expect(detectUnitFromHeaders(['Name', 'Width (mm)', 'Height (mm)'], 'inch')).toBe('mm');
  });

  it('detects inch from a "Width (inch)" column', () => {
    expect(detectUnitFromHeaders(['Name', 'Width (inch)', 'Height (inch)'], 'mm')).toBe('inch');
  });

  it('is case-insensitive when matching the width column', () => {
    expect(detectUnitFromHeaders(['name', 'WIDTH (INCH)'], 'mm')).toBe('inch');
  });

  it('falls back to the given default when no width column is present', () => {
    expect(detectUnitFromHeaders(['Name', 'Quantity'], 'inch')).toBe('inch');
  });

  it('falls back to the given default when fields is undefined', () => {
    expect(detectUnitFromHeaders(undefined, 'mm')).toBe('mm');
  });

  it('falls back to the given default when a width column has no unit annotation', () => {
    expect(detectUnitFromHeaders(['Name', 'Width', 'Height'], 'inch')).toBe('inch');
  });
});

describe('edgesToString', () => {
  it('returns an empty string when no edges are banded', () => {
    expect(edgesToString(piece({ top: false, right: false, bottom: false, left: false }))).toBe('');
  });

  it('joins banded edges with +, in top/right/bottom/left order', () => {
    expect(edgesToString(piece({ top: true, right: false, bottom: true, left: true }))).toBe('top+bottom+left');
  });

  it('includes all four edges when fully banded', () => {
    expect(edgesToString(piece({ top: true, right: true, bottom: true, left: true }))).toBe('top+right+bottom+left');
  });
});

describe('edgesFromString', () => {
  it('parses a +-joined edge list', () => {
    expect(edgesFromString('top+left')).toEqual({ top: true, right: false, bottom: false, left: true });
  });

  it('is case-insensitive and tolerates surrounding whitespace', () => {
    expect(edgesFromString(' TOP + Right ')).toEqual({ top: true, right: true, bottom: false, left: false });
  });

  it('returns all-false for undefined', () => {
    expect(edgesFromString(undefined)).toEqual({ top: false, right: false, bottom: false, left: false });
  });

  it('returns all-false for an empty string', () => {
    expect(edgesFromString('')).toEqual({ top: false, right: false, bottom: false, left: false });
  });

  it('round-trips through edgesToString', () => {
    const banding = { top: true, right: false, bottom: true, left: false };
    expect(edgesFromString(edgesToString(piece(banding)))).toEqual(banding);
  });
});

describe('sanitizeCsvField', () => {
  it('leaves an ordinary name untouched', () => {
    expect(sanitizeCsvField('Left Side Panel')).toBe('Left Side Panel');
  });

  it('prefixes a value starting with = to neutralize spreadsheet formula execution', () => {
    expect(sanitizeCsvField('=cmd|\'/c calc\'!A1')).toBe('\'=cmd|\'/c calc\'!A1');
  });

  it('prefixes values starting with +, -, or @', () => {
    expect(sanitizeCsvField('+1234567890')).toBe("'+1234567890");
    expect(sanitizeCsvField('-1')).toBe("'-1");
    expect(sanitizeCsvField('@SUM(A1)')).toBe("'@SUM(A1)");
  });

  it('does not touch a name that merely contains one of those characters mid-string', () => {
    expect(sanitizeCsvField('Shelf - Left')).toBe('Shelf - Left');
    expect(sanitizeCsvField('A+B panel')).toBe('A+B panel');
  });

  it('leaves an empty string untouched', () => {
    expect(sanitizeCsvField('')).toBe('');
  });
});

describe('desanitizeCsvField', () => {
  it('strips the protective quote sanitizeCsvField adds in front of =, +, -, @', () => {
    expect(desanitizeCsvField("'=cmd")).toBe('=cmd');
    expect(desanitizeCsvField("'+1234567890")).toBe('+1234567890');
    expect(desanitizeCsvField("'-18mm MDF")).toBe('-18mm MDF');
    expect(desanitizeCsvField("'@SUM(A1)")).toBe('@SUM(A1)');
  });

  it('leaves an ordinary name untouched', () => {
    expect(desanitizeCsvField('Left Side Panel')).toBe('Left Side Panel');
  });

  it('does not strip a leading quote that is not immediately followed by one of the trigger characters', () => {
    expect(desanitizeCsvField("'Tis the season")).toBe("'Tis the season");
  });

  it('round-trips with sanitizeCsvField for any value that gets prefixed', () => {
    for (const raw of ['=1+1', '+49', '-18mm MDF', '@home']) {
      expect(desanitizeCsvField(sanitizeCsvField(raw))).toBe(raw);
    }
  });
});

describe('importCsv', () => {
  const materials: MaterialStock[] = [
    { id: 'm1', name: 'Chipboard', color: '#000', size: { label: 'Sheet', width: 2440, height: 1220 }, pricePerSheet: 0 },
  ];

  it('counts rows whose Material matches nothing and assigns them to the default material', async () => {
    const csv = 'Name,Material,Width (mm),Height (mm),Quantity\nShelf,Chipboard,600,400,1\nDoor,Unknown Wood,500,300,1\n';
    const file = new File([csv], 'test.csv', { type: 'text/csv' });
    const onDone = vi.fn();

    importCsv(file, 'mm', 0, materials, onDone, vi.fn(), 'parse error');

    await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
    const [pieces, unmatchedMaterialCount] = onDone.mock.calls[0];
    expect(unmatchedMaterialCount).toBe(1);
    expect(pieces).toHaveLength(2);
    expect(pieces[0].materialId).toBe('m1');
    expect(pieces[1].materialId).toBe('m1'); // fell back to the only/default material
  });

  it('does not count a blank Material cell as unmatched', async () => {
    const csv = 'Name,Width (mm),Height (mm),Quantity\nShelf,600,400,1\n';
    const file = new File([csv], 'test.csv', { type: 'text/csv' });
    const onDone = vi.fn();

    importCsv(file, 'mm', 0, materials, onDone, vi.fn(), 'parse error');

    await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(onDone.mock.calls[0][1]).toBe(0);
  });

  it('is case-insensitive when matching Material names', async () => {
    const csv = 'Name,Material,Width (mm),Height (mm),Quantity\nShelf,CHIPBOARD,600,400,1\n';
    const file = new File([csv], 'test.csv', { type: 'text/csv' });
    const onDone = vi.fn();

    importCsv(file, 'mm', 0, materials, onDone, vi.fn(), 'parse error');

    await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(onDone.mock.calls[0][1]).toBe(0);
    expect(onDone.mock.calls[0][0][0].materialId).toBe('m1');
  });

  it('drops rows with a non-numeric or zero/negative Width or Height, and counts them', async () => {
    const csv = 'Name,Width (mm),Height (mm),Quantity\n'
      + 'Good,600,400,1\n'
      + 'BadWidth,abc,400,1\n'
      + 'ZeroHeight,600,0,1\n';
    const file = new File([csv], 'test.csv', { type: 'text/csv' });
    const onDone = vi.fn();

    importCsv(file, 'mm', 0, materials, onDone, vi.fn(), 'parse error');

    await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
    const [pieces, , invalidDimensionCount] = onDone.mock.calls[0];
    expect(pieces).toHaveLength(1);
    expect(pieces[0].name).toBe('Good');
    expect(invalidDimensionCount).toBe(2);
  });

  it(
    'regression: an unrecognized Grain cell used to be cast straight through with `as PieceDefinition[\'grain\']` ' +
      '— a compile-time-only cast, so a typo or hand-edited CSV silently stored a value outside the actual ' +
      '\'none\'|\'horizontal\'|\'vertical\' union with no warning, unlike its two siblings right next to it ' +
      '(unmatched Material, invalid dimensions)',
    async () => {
      const csv = 'Name,Width (mm),Height (mm),Quantity,Grain\n'
        + 'Good,600,400,1,horizontal\n'
        + 'Typo,600,400,1,diagonal\n';
      const file = new File([csv], 'test.csv', { type: 'text/csv' });
      const onDone = vi.fn();

      importCsv(file, 'mm', 0, materials, onDone, vi.fn(), 'parse error');

      await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
      const [pieces, , , invalidGrainCount] = onDone.mock.calls[0];
      expect(pieces).toHaveLength(2);
      expect(pieces[0].grain).toBe('horizontal');
      expect(pieces[1].grain).toBe('none');
      expect(invalidGrainCount).toBe(1);
    }
  );

  it('does not count a blank or valid Grain cell as invalid', async () => {
    const csv = 'Name,Width (mm),Height (mm),Quantity,Grain\n'
      + 'NoGrain,600,400,1,\n'
      + 'Vertical,600,400,1,VERTICAL\n';
    const file = new File([csv], 'test.csv', { type: 'text/csv' });
    const onDone = vi.fn();

    importCsv(file, 'mm', 0, materials, onDone, vi.fn(), 'parse error');

    await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
    const [pieces, , , invalidGrainCount] = onDone.mock.calls[0];
    expect(invalidGrainCount).toBe(0);
    expect(pieces[0].grain).toBe('none');
    expect(pieces[1].grain).toBe('vertical');
  });

  it('falls back to a quantity of 1 instead of NaN when the Quantity cell is not a positive integer', async () => {
    const csv = 'Name,Width (mm),Height (mm),Quantity\nShelf,600,400,abc\n';
    const file = new File([csv], 'test.csv', { type: 'text/csv' });
    const onDone = vi.fn();

    importCsv(file, 'mm', 0, materials, onDone, vi.fn(), 'parse error');

    await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(onDone.mock.calls[0][0][0].quantity).toBe(1);
  });

  it(
    'regression: a Quantity cell wildly above MAX_PIECE_QUANTITY (typo\'d extra digit, hand-edited/foreign ' +
      'export) used to pass straight through to the piece — expandPieces() in optimizer.ts loops that many ' +
      'times per piece to build packable instances, so an unbounded value freezes the tab instead of warning',
    async () => {
      const csv = 'Name,Width (mm),Height (mm),Quantity\nShelf,600,400,50000\n';
      const file = new File([csv], 'test.csv', { type: 'text/csv' });
      const onDone = vi.fn();

      importCsv(file, 'mm', 0, materials, onDone, vi.fn(), 'parse error');

      await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
      const [pieces, , , , excessiveQuantityCount] = onDone.mock.calls[0];
      expect(pieces[0].quantity).toBe(MAX_PIECE_QUANTITY);
      expect(excessiveQuantityCount).toBe(1);
    }
  );

  it('does not count a Quantity at or below MAX_PIECE_QUANTITY as excessive', async () => {
    const csv = `Name,Width (mm),Height (mm),Quantity\nShelf,600,400,${MAX_PIECE_QUANTITY}\n`;
    const file = new File([csv], 'test.csv', { type: 'text/csv' });
    const onDone = vi.fn();

    importCsv(file, 'mm', 0, materials, onDone, vi.fn(), 'parse error');

    await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
    const [pieces, , , , excessiveQuantityCount] = onDone.mock.calls[0];
    expect(pieces[0].quantity).toBe(MAX_PIECE_QUANTITY);
    expect(excessiveQuantityCount).toBe(0);
  });

  it(
    'regression: re-importing a Name that exportCsv sanitized (e.g. "-45 angled cut", prefixed with a ' +
      'protective \' to stop spreadsheet apps from executing it as a formula) used to bake that leading ' +
      'quote permanently into the piece name instead of restoring the original text',
    async () => {
      const csv = `Name,Width (mm),Height (mm),Quantity\n${sanitizeCsvField('-45 angled cut')},600,400,1\n`;
      const file = new File([csv], 'test.csv', { type: 'text/csv' });
      const onDone = vi.fn();

      importCsv(file, 'mm', 0, materials, onDone, vi.fn(), 'parse error');

      await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
      expect(onDone.mock.calls[0][0][0].name).toBe('-45 angled cut');
    }
  );

  it(
    'regression: a Material cell round-tripped through exportCsv\'s sanitization (material named ' +
      '"-18mm MDF") used to fail the exact-name match in byName entirely, since the stored material name ' +
      'never had the protective quote — silently counted as unmatched and reassigned to the default material',
    async () => {
      const mdfMaterials: MaterialStock[] = [
        { id: 'm1', name: '-18mm MDF', color: '#000', size: { label: 'Sheet', width: 2440, height: 1220 }, pricePerSheet: 0 },
        { id: 'm2', name: 'Plywood', color: '#111', size: { label: 'Sheet', width: 2440, height: 1220 }, pricePerSheet: 0 },
      ];
      const csv = `Name,Material,Width (mm),Height (mm),Quantity\nShelf,${sanitizeCsvField('-18mm MDF')},600,400,1\n`;
      const file = new File([csv], 'test.csv', { type: 'text/csv' });
      const onDone = vi.fn();

      importCsv(file, 'mm', 0, mdfMaterials, onDone, vi.fn(), 'parse error');

      await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
      const [pieces, unmatchedMaterialCount] = onDone.mock.calls[0];
      expect(unmatchedMaterialCount).toBe(0);
      expect(pieces[0].materialId).toBe('m1');
    }
  );

  describe('files saved by a Polish or German Excel', () => {
    const CP1250: Record<string, number> = { ó: 0xf3, ł: 0xb3, Ł: 0xa3, ś: 0x9c, ć: 0xe6, ń: 0xf1, ą: 0xb9, ż: 0xbf, ö: 0xf6, ü: 0xfc };
    const cp1250 = (text: string) => new Uint8Array([...text].map(c => CP1250[c] ?? c.charCodeAt(0)));
    const run = async (content: BlobPart, list = materials, unit: 'mm' | 'inch' = 'mm') => {
      const onDone = vi.fn();
      importCsv(new File([content], 'lista.csv'), unit, 0, list, onDone, vi.fn(), 'parse error');
      await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
      const [pieces, unmatched, invalid, invalidGrain] = onDone.mock.calls[0] as [PieceDefinition[], number, number, number];
      return { pieces, unmatched, invalid, invalidGrain, sizes: pieces.map(p => [p.width, p.height, p.quantity]) };
    };

    it('reads decimal commas instead of silently cutting 720,5 down to 720', async () => {
      const { sizes } = await run('Name;Width (mm);Height (mm);Quantity\nBok;720,5;300,25;2\nWieniec;600,5;1 200;1\n');
      expect(sizes).toEqual([[720.5, 300.25, 2], [600.5, 1200, 1]]);
    });

    it('understands Polish headers and the Windows-1250 encoding', async () => {
      const plyta = [{ ...materials[0], id: 'x' }, { ...materials[0], id: 'm2', name: 'Biała płyta' }];
      const { pieces, sizes, unmatched, invalid, invalidGrain } = await run(
        cp1250('Nazwa;Materiał;Długość [mm];Szerokość [mm];Ilość;Słoje\r\nPółka;Biała płyta;720,5;300;4 szt.;poziomo\r\nŁącznik;Biała płyta;500;100;1;brak\r\n;;;;;\r\n'),
        plyta
      );
      expect(pieces.map(p => [p.name, p.materialId, p.grain])).toEqual([['Półka', 'm2', 'horizontal'], ['Łącznik', 'm2', 'none']]);
      // Width comes from „Szerokość” wherever the column stands.
      expect(sizes).toEqual([[300, 720.5, 4], [100, 500, 1]]);
      expect([unmatched, invalid, invalidGrain]).toEqual([0, 0, 0]);
    });

    it('understands German headers, centimetres and UTF-8 with a byte order mark', async () => {
      const { pieces, sizes } = await run('\uFEFFBezeichnung;Breite (cm);Höhe (cm);Anzahl\nTür;72,05;30;2\n');
      expect(pieces[0].name).toBe('Tür');
      expect(sizes).toEqual([[720.5, 300, 2]]);
    });

    it('reads a "sep=;" line and Unicode (UTF-16) text from Excel', async () => {
      expect((await run('sep=;\r\nName;Width (mm);Height (mm)\r\nBok;720,5;300\r\n')).sizes).toEqual([[720.5, 300, 1]]);
      const text = 'Nazwa\tSzerokość\tWysokość\r\nPółka\t720,5\t300\r\n';
      const { pieces, sizes } = await run(new Uint8Array([0xff, 0xfe, ...[...text].flatMap(c => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])]));
      expect(pieces[0].name).toBe('Półka');
      expect(sizes).toEqual([[720.5, 300, 1]]);
    });

    it('keeps the English thousands separator in a comma-separated file', async () => {
      expect((await run('Name,Width (mm),Height (mm)\nTop,"1,200","1,200.5"\n')).sizes).toEqual([[1200, 1200.5, 1]]);
    });

    it('takes a mark before three digits for thousands only where that locale writes it so', () => {
      expect(parseDimension('1.200', 'mm', ';')).toBe(1200);
      expect(parseDimension('1.200,5', 'mm', ';')).toBe(1200.5);
      expect(parseDimension('720.5', 'mm', ';')).toBe(720.5);
      expect(parseDimension('12.125', 'inch', ';')).toBe(toMm(12.125, 'inch'));
      expect(parseDimension('720.125', 'mm', ',')).toBe(720.125);
      expect(parseDimension('1,200', 'mm', ',')).toBe(1200);
    });

    it('reads fractions of an inch and units written in the cell', async () => {
      expect((await run('Name,Width,Height\nTop,12 1/2,3/4\nSide,10 mm,2 cm\n', materials, 'inch')).sizes).toEqual([[317.5, toMm(0.75, 'inch'), 1], [10, 20, 1]]);
    });

    it('counts a cell it cannot read as invalid instead of using its first digits', async () => {
      const { sizes, invalid } = await run('Name;Width (mm);Height (mm)\nA;720x300;300\nB;600;400\n');
      expect(sizes).toEqual([[600, 400, 1]]);
      expect(invalid).toBe(1);
    });
  });

  describe('error paths', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it(
      'regression: reports the translated parseErrorMessage, not a raw browser error, ' +
        "when the file itself can't be read — the untranslated err.message used to leak " +
        'straight into the alert() shown to PL/DE users',
      async () => {
        vi.spyOn(FileReader.prototype, 'readAsArrayBuffer').mockImplementation(function (this: FileReader) {
          this.onerror?.(new ProgressEvent('error') as ProgressEvent<FileReader>);
        });
        const file = new File(['irrelevant'], 'test.csv', { type: 'text/csv' });
        const onError = vi.fn();

        importCsv(file, 'mm', 0, materials, vi.fn(), onError, 'Nie udało się wczytać pliku CSV.');

        expect(onError).toHaveBeenCalledWith('Nie udało się wczytać pliku CSV.');
      }
    );

    it(
      'regression: reports the translated parseErrorMessage, not a hardcoded English string, ' +
        'when processing the already-parsed rows throws',
      async () => {
        // result.data.forEach(...) throws on null — the same shape a
        // genuinely malformed/unexpected parse result would take.
        vi.spyOn(Papa, 'parse').mockReturnValue({ data: null, meta: {} } as never);
        const file = new File(['irrelevant'], 'test.csv', { type: 'text/csv' });
        const onError = vi.fn();

        importCsv(file, 'mm', 0, materials, vi.fn(), onError, 'Nie udało się wczytać pliku CSV.');

        await vi.waitFor(() => expect(onError).toHaveBeenCalledWith('Nie udało się wczytać pliku CSV.'));
      }
    );
  });
});

describe('exportCsv', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it(
    'defers revoking the download blob URL instead of revoking it synchronously right after ' +
      'the click — some browsers read the blob asynchronously, so an immediate revoke can race ' +
      'the download and silently abort it (same bug class already fixed for project export in ' +
      'useLocalStorage.ts)',
    () => {
      vi.useFakeTimers();
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock');
      const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
      const materials: MaterialStock[] = [
        { id: 'm1', name: 'Chipboard', color: '#000', size: { label: 'Sheet', width: 2440, height: 1220 }, pricePerSheet: 0 },
      ];

      exportCsv([piece({ top: false, right: false, bottom: false, left: false })], materials, 'mm');
      expect(revokeSpy).not.toHaveBeenCalled();

      vi.runAllTimers();
      expect(revokeSpy).toHaveBeenCalledWith('blob:mock');
    }
  );

  describe('opens in columns in the Excel of the chosen language', () => {
    const materials: MaterialStock[] = [
      { id: 'm1', name: 'Płyta', color: '#000', size: { label: 'Sheet', width: 2440, height: 1220 }, pricePerSheet: 0 },
    ];
    const exported = async (language: 'pl' | 'en' | 'de') => {
      let blob: Blob | undefined;
      vi.spyOn(URL, 'createObjectURL').mockImplementation(b => { blob = b as Blob; return 'blob:mock'; });
      vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
      const shelf = { ...piece({ top: true, right: false, bottom: false, left: false }), name: 'Półka', width: 720.125, height: 1200 };
      exportCsv([shelf], materials, 'mm', language);
      const bytes = await new Promise<Uint8Array>(resolve => {
        const reader = new FileReader();
        reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
        reader.readAsArrayBuffer(blob!);
      });
      return bytes;
    };

    it.each([
      ['pl', 'Półka;Płyta;720,125;1200;1'],
      ['de', 'Półka;Płyta;720,125;1200;1'],
      ['en', 'Półka,Płyta,720.125,1200,1'],
    ] as const)('%s', async (language, row) => {
      const bytes = await exported(language);
      expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
      expect(new TextDecoder().decode(new Uint8Array(bytes))).toContain(row);

      const onDone = vi.fn();
      importCsv(new File([new Uint8Array(bytes)], 'a.csv'), 'inch', 0, materials, onDone, vi.fn(), 'parse error');
      await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
      expect(onDone.mock.calls[0][0][0]).toMatchObject({ name: 'Półka', materialId: 'm1', width: 720.125, height: 1200, edgeBanding: { top: true } });
      expect(onDone.mock.calls[0].slice(1)).toEqual([0, 0, 0, 0]);
    });
  });
});
