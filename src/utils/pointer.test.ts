import { afterEach, describe, expect, it, vi } from 'vitest';
import { isHover } from './pointer';

afterEach(() => vi.unstubAllGlobals());

describe('isHover', () => {
  it('accepts a mouse and rejects a finger on a device that has both', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    expect(isHover({ pointerType: 'mouse' })).toBe(true);
    expect(isHover({ pointerType: 'touch' })).toBe(false);
  });

  it('rejects the mouse event a touch-only browser makes up after a tap', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    expect(isHover({ pointerType: 'mouse' })).toBe(false);
  });

  it('assumes a mouse when matchMedia is unavailable', () => {
    vi.stubGlobal('matchMedia', undefined);
    expect(isHover({ pointerType: 'mouse' })).toBe(true);
  });
});
