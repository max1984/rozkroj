import { describe, expect, it } from 'vitest';
import { DARK_LABEL, getPieceColor, labelColorOn, LIGHT_LABEL } from './colors';

describe('getPieceColor', () => {
  it('returns a stable color for a given index', () => {
    expect(getPieceColor(0)).toBe(getPieceColor(0));
  });

  it('returns different colors for different low indices', () => {
    expect(getPieceColor(0)).not.toBe(getPieceColor(1));
  });

  it('wraps around once the index exceeds the palette size', () => {
    // Palette has 20 entries; index 20 should cycle back to index 0's color.
    expect(getPieceColor(20)).toBe(getPieceColor(0));
    expect(getPieceColor(21)).toBe(getPieceColor(1));
  });
});

describe('labelColorOn', () => {
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map(i => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };

  it('keeps every palette color readable (white alone went down to about 1.5:1)', () => {
    for (let i = 0; i < 20; i++) {
      const fill = getPieceColor(i);
      expect(contrast(fill, labelColorOn(fill)), fill).toBeGreaterThan(4);
    }
  });

  it('counts what shows through a transparent piece', () => {
    expect(labelColorOn('#000000')).toBe(LIGHT_LABEL);
    expect(labelColorOn('#ffffff')).toBe(DARK_LABEL);
    expect(labelColorOn('#000000', '#ffffff', 0.2)).toBe(DARK_LABEL);
  });
});
