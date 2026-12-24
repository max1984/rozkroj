const PALETTE = [
  '#4e79a7', '#f28e2b', '#e15759', '#76b7b2', '#59a14f',
  '#edc948', '#b07aa1', '#ff9da7', '#9c755f', '#bab0ac',
  '#d37295', '#fabfd2', '#8cd17d', '#b6992d', '#499894',
  '#86bcb6', '#e49444', '#d4a6c8', '#a0cbe8', '#ffbe7d',
];

export function getPieceColor(index: number): string {
  return PALETTE[index % PALETTE.length];
}

export const DARK_LABEL = '#1a2224';
export const LIGHT_LABEL = '#ffffff';

function rgb(hex: string): number[] {
  return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
}

function luminance(channels: number[]): number {
  const [r, g, b] = channels.map(v => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Text color readable on a piece: white disappeared on the light half of the palette (pink, yellow, pale blue).
 * `backdrop` is what shows through a piece drawn with the given opacity.
 */
export function labelColorOn(fill: string, backdrop = LIGHT_LABEL, opacity = 1): string {
  const under = rgb(backdrop);
  const bg = luminance(rgb(fill).map((v, i) => v * opacity + under[i] * (1 - opacity)));
  const onWhite = 1.05 / (bg + 0.05);
  const onDark = (bg + 0.05) / (luminance(rgb(DARK_LABEL)) + 0.05);
  return onDark > onWhite ? DARK_LABEL : LIGHT_LABEL;
}
