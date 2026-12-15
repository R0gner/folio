import { describe, expect, it } from 'vitest';
import {
  COLOR_PALETTE,
  contrastInkFor,
  findPaletteColor,
  hexToHsv,
  hsvToHex,
  normalizeHex,
  pickAutoColor,
} from './color';

describe('color utilities', () => {
  it('defines 16 unique curated palette colors', () => {
    expect(COLOR_PALETTE).toHaveLength(16);
    expect(new Set(COLOR_PALETTE.map((c) => c.hex)).size).toBe(16);
    for (const c of COLOR_PALETTE) {
      expect(normalizeHex(c.hex)).toBe(c.hex);
    }
  });

  it('normalizes valid 6-digit hex strings and rejects invalid input', () => {
    expect(normalizeHex('#F59E0B')).toBe('#f59e0b');
    expect(normalizeHex('  818cf8 ')).toBe('#818cf8');
    expect(normalizeHex('#abc')).toBeNull();
    expect(normalizeHex('#zzzzzz')).toBeNull();
    expect(normalizeHex('')).toBeNull();
  });

  it('finds palette colors case-insensitively', () => {
    expect(findPaletteColor('#F59E0B')?.key).toBe('amber');
    expect(findPaletteColor('34d399')?.key).toBe('emerald');
    expect(findPaletteColor('#123456')).toBeUndefined();
  });

  it('round-trips hex through HSV', () => {
    for (const hex of ['#ff0000', '#00ff00', '#0000ff', '#f59e0b', '#818cf8', '#000000', '#ffffff', '#94a3b8']) {
      const { h, s, v } = hexToHsv(hex);
      expect(hsvToHex(h, s, v)).toBe(hex);
    }
  });

  it('chooses dark ink on light colors and white ink on dark colors', () => {
    expect(contrastInkFor('#ffffff')).toBe('#0b0c0f');
    expect(contrastInkFor('#eab308')).toBe('#0b0c0f');
    expect(contrastInkFor('#a3e635')).toBe('#0b0c0f');
    expect(contrastInkFor('#000000')).toBe('#ffffff');
    expect(contrastInkFor('#1e1b4b')).toBe('#ffffff');
  });

  it('picks the least-used palette color and avoids current when tied', () => {
    expect(pickAutoColor([])).toBe(COLOR_PALETTE[0].hex);
    expect(pickAutoColor([], COLOR_PALETTE[0].hex)).toBe(COLOR_PALETTE[1].hex);
    expect(pickAutoColor([COLOR_PALETTE[0].hex.toUpperCase(), COLOR_PALETTE[1].hex])).toBe(COLOR_PALETTE[2].hex);
    const allUsedOnce = COLOR_PALETTE.map((c) => c.hex);
    const exceptLastTwice = [...allUsedOnce, ...allUsedOnce.slice(0, 15)];
    expect(pickAutoColor(exceptLastTwice)).toBe(COLOR_PALETTE[15].hex);
  });
});
