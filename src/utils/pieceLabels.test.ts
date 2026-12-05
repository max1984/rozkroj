import { describe, expect, it } from 'vitest';
import { effectiveGrain, pieceDimsLabel } from './pieceLabels';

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
