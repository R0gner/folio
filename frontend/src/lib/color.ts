/** Curated 16-color Folio / Portfolio Performance chart-harmonious palette (Dark & Light tested). */
export const COLOR_PALETTE = [
  { key: 'indigo', hex: '#818cf8' },
  { key: 'violet', hex: '#a78bfa' },
  { key: 'orchid', hex: '#e879f9' },
  { key: 'rose', hex: '#fb7185' },
  { key: 'coral', hex: '#f87171' },
  { key: 'orange', hex: '#fb923c' },
  { key: 'amber', hex: '#f59e0b' },
  { key: 'gold', hex: '#eab308' },
  { key: 'lime', hex: '#a3e635' },
  { key: 'emerald', hex: '#34d399' },
  { key: 'teal', hex: '#2dd4bf' },
  { key: 'cyan', hex: '#22d3ee' },
  { key: 'sky', hex: '#38bdf8' },
  { key: 'blue', hex: '#60a5fa' },
  { key: 'sand', hex: '#d6b48a' },
  { key: 'slate', hex: '#94a3b8' },
] as const;

export type PaletteColor = (typeof COLOR_PALETTE)[number];

const HEX_6 = /^#?([0-9a-f]{6})$/i;

/** Normalizes a 6-digit hex string (with or without `#`) to lowercase `#rrggbb`, or `null` if invalid. */
export function normalizeHex(raw: string): string | null {
  const m = HEX_6.exec(raw.trim());
  return m ? `#${m[1].toLowerCase()}` : null;
}

/** Looks up a hex value in the curated 16-color palette (case-insensitive). */
export function findPaletteColor(hex: string): PaletteColor | undefined {
  const normalized = normalizeHex(hex);
  if (!normalized) return undefined;
  return COLOR_PALETTE.find((c) => c.hex === normalized);
}

/** Parses `#rrggbb` into `[r, g, b]` in `0..255`. Falls back to Indigo on invalid input. */
function hexToRgb(hex: string): [number, number, number] {
  const normalized = normalizeHex(hex) ?? COLOR_PALETTE[0].hex;
  const n = Number.parseInt(normalized.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export interface HsvColor {
  /** Hue in `0..360`. */
  h: number;
  /** Saturation in `0..100`. */
  s: number;
  /** Value (brightness) in `0..100`. */
  v: number;
}

/** Converts `#rrggbb` to HSV (`h`: 0–360, `s`: 0–100, `v`: 0–100). */
export function hexToHsv(hex: string): HsvColor {
  const [r8, g8, b8] = hexToRgb(hex);
  const r = r8 / 255;
  const g = g8 / 255;
  const b = b8 / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;

  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
  }
  const s = max === 0 ? 0 : (d / max) * 100;
  const v = max * 100;
  return { h, s, v };
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** Converts HSV (`h`: 0–360, `s`: 0–100, `v`: 0–100) to lowercase `#rrggbb`. */
export function hsvToHex(h: number, s: number, v: number): string {
  const hh = ((h % 360) + 360) % 360;
  const ss = clamp(s, 0, 100) / 100;
  const vv = clamp(v, 0, 100) / 100;
  const c = vv * ss;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = vv - c;

  let r = 0;
  let g = 0;
  let b = 0;
  if (hh < 60) [r, g, b] = [c, x, 0];
  else if (hh < 120) [r, g, b] = [x, c, 0];
  else if (hh < 180) [r, g, b] = [0, c, x];
  else if (hh < 240) [r, g, b] = [0, x, c];
  else if (hh < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];

  const toHex = (channel: number) => Math.round((channel + m) * 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

const DARK_INK = '#0b0c0f';
const LIGHT_INK = '#ffffff';
const DARK_INK_LUMINANCE = 0.0033;

/** Picks `#0b0c0f` or `#ffffff` with the higher WCAG 2.1 contrast ratio on top of `hex`. */
export function contrastInkFor(hex: string): '#0b0c0f' | '#ffffff' {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const vsWhite = 1.05 / (lum + 0.05);
  const vsDark = (lum + 0.05) / (DARK_INK_LUMINANCE + 0.05);
  return vsDark >= vsWhite ? DARK_INK : LIGHT_INK;
}

/**
 * Picks the least-used color from the curated 16-color palette given `usedColors`.
 * Among equally least-used colors, avoids `currentColor` when possible so the action makes a visible pick.
 */
export function pickAutoColor(
  usedColors: readonly (string | null | undefined)[],
  currentColor?: string | null,
): string {
  const counts = new Map<string, number>();
  for (const raw of usedColors) {
    if (!raw) continue;
    const norm = normalizeHex(raw);
    if (norm) counts.set(norm, (counts.get(norm) ?? 0) + 1);
  }
  const current = currentColor ? normalizeHex(currentColor) : null;
  let minCount = Infinity;
  for (const c of COLOR_PALETTE) {
    const count = counts.get(c.hex) ?? 0;
    if (count < minCount) minCount = count;
  }
  const candidates = COLOR_PALETTE.filter((c) => (counts.get(c.hex) ?? 0) === minCount);
  const nonCurrent = candidates.find((c) => c.hex !== current);
  return (nonCurrent ?? candidates[0]).hex;
}
