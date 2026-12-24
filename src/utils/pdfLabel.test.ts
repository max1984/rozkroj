import { describe, expect, it } from 'vitest';
import { fitPdfLabel, lineHeightMm } from './pdfLabel';

// About as wide as DejaVu Sans.
const measure = (text: string, fontSize: number) => text.length * fontSize * 0.21;

describe('fitPdfLabel', () => {
  it('prints the whole name and the size on a large piece', () => {
    expect(fitPdfLabel('Front szuflady dolnej', '597 × 400', 60, 40, measure))
      .toEqual({ lines: ['Front szuflady dolnej', '597 × 400'], fontSize: 7, vertical: false });
  });

  it('turns the label along a tall, narrow piece', () => {
    const label = fitPdfLabel('[R] Front szuflady', '140 × 597', 12, 50, measure);
    expect(label).toMatchObject({ lines: ['[R] Front szuflady', '140 × 597'], vertical: true });
  });

  it('puts the name and size on one line on a thin strip', () => {
    expect(fitPdfLabel('Listwa', '1200 × 45', 100, 3.8, measure)?.lines).toEqual(['Listwa  1200 × 45']);
  });

  it('shortens the name but never the size', () => {
    const lines = fitPdfLabel('Bardzo długa nazwa formatki do szafki', '300 × 300', 20, 20, measure)!.lines;
    expect(lines[0]).toMatch(/…$/);
    expect(lines[1]).toBe('300 × 300');
  });

  it('leaves a piece without a label when not even the size fits', () => {
    expect(fitPdfLabel('Wspornik', '60 × 60', 4, 4, measure)).toBeNull();
  });

  it('never runs over the edge of the piece and always carries the full size', () => {
    for (const name of ['A', 'Półka', 'Bok szafki dolnej lewy', 'Bardzo długa nazwa formatki do szafki']) {
      for (const dims of ['60 × 60', '22 7/32" × 28 11/32"']) {
        for (let w = 1; w <= 80; w += 1.7) {
          for (let h = 1; h <= 80; h += 1.7) {
            const label = fitPdfLabel(name, dims, w, h, measure);
            if (!label) continue;
            const { lines, fontSize, vertical } = label;
            const [along, across] = vertical ? [h, w] : [w, h];
            for (const line of lines) expect(measure(line, fontSize)).toBeLessThan(along);
            expect(lines.length * lineHeightMm(fontSize)).toBeLessThan(across);
            expect(lines.at(-1)!.endsWith(dims)).toBe(true);
          }
        }
      }
    }
  });
});
