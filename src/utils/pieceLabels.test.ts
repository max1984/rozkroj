import { describe, expect, it } from 'vitest';
import { effectiveGrain, fitMonoFontSize, monoTextFits, pieceDimsLabel } from './pieceLabels';

describe('pieceDimsLabel', () => {
  it('shows plain millimetres without repeating the unit', () => {
    expect(pieceDimsLabel(720, 400, 'mm')).toBe('720 × 400');
  });

  it('uses fractional inches in inch mode', () => {
    expect(pieceDimsLabel(25.4, 50.8, 'inch')).toBe('1" × 2"');
  });
});

describe('effectiveGrain', () => {
  it('keeps the grain of an unrotated piece', () => {
    expect(effectiveGrain('horizontal', false)).toBe('horizontal');
    expect(effectiveGrain('vertical', false)).toBe('vertical');
  });

  it('swaps horizontal and vertical when the piece is rotated', () => {
    expect(effectiveGrain('horizontal', true)).toBe('vertical');
    expect(effectiveGrain('vertical', true)).toBe('horizontal');
  });

  it('leaves no-grain pieces alone', () => {
    expect(effectiveGrain('none', true)).toBe('none');
  });
});

describe('fitMonoFontSize', () => {
  it('keeps the preferred size when the label fits', () => {
    expect(fitMonoFontSize('400 × 600', 200, 11)).toBe(11);
  });

  it('shrinks a label that is too long for the piece until it fits', () => {
    const size = fitMonoFontSize('↻ 600×400', 54, 11);
    expect(size).toBeLessThan(11);
    expect('↻ 600×400'.length * 0.6 * size).toBeLessThanOrEqual(54);
  });

  it('stops at a readable size, but never above the preferred one', () => {
    expect(fitMonoFontSize('a very long piece name', 40, 11)).toBe(7);
    expect(fitMonoFontSize('a very long piece name', 40, 5)).toBe(5);
  });
});

describe('monoTextFits', () => {
  it('fits a short label into plenty of room', () => {
    expect(monoTextFits('p1 40 × 1000', 7, 280)).toBe(true);
  });

  it('does not fit a long label into a short run', () => {
    expect(monoTextFits('a very long piece name', 7, 40)).toBe(false);
  });
});
