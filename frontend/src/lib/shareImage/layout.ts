import { areAmountsHidden, formatCurrency, formatPercent, type DisplayLocale } from '@/lib/format';
import type { ShareModel, ShareRow } from './model';

/** Points across. The painter draws three pixels per point, so on a phone the image reads like the app. */
export const SHARE_WIDTH = 360;
/** More rows than this are only counted. */
export const MAX_SHARE_ROWS = 20;
const PAD = 24;
const INNER = SHARE_WIDTH - 2 * PAD;

export interface ShareColors {
  background: string;
  text: string;
  muted: string;
  border: string;
  negative: string;
}

export interface TextStyle {
  size: number;
  weight: 400 | 500 | 600 | 700;
}

export type DrawCommand =
  | ({ type: 'text'; text: string; x: number; /** Baseline. */ y: number; color: string; align: 'left' | 'center' | 'right' } & TextStyle)
  | { type: 'dot'; x: number; y: number; radius: number; color: string }
  | { type: 'line'; x: number; y: number; width: number; color: string }
  | { type: 'chart'; x: number; y: number; width: number; height: number };

export interface ShareLayout {
  height: number;
  commands: DrawCommand[];
}

/** Width of a text in points. */
export type Measure = (text: string, style: TextStyle) => number;

const TITLE: TextStyle = { size: 22, weight: 700 };
const SUBTITLE: TextStyle = { size: 13, weight: 400 };
const NAME: TextStyle = { size: 14, weight: 500 };
const SHARE: TextStyle = { size: 14, weight: 600 };
const AMOUNT: TextStyle = { size: 13, weight: 400 };
const SMALL: TextStyle = { size: 12, weight: 400 };

/** Breaks a text into at most `maxLines`; what does not fit ends in "…". A single long word breaks anywhere. */
export function wrapText(text: string, style: TextStyle, maxWidth: number, maxLines: number, measure: Measure): string[] {
  const fits = (s: string) => measure(s, style) <= maxWidth;
  const lines: string[] = [];
  let rest = text.trim().replace(/\s+/g, ' ');
  while (rest && lines.length < maxLines) {
    if (fits(rest)) {
      lines.push(rest);
      return lines;
    }
    const chars = [...rest];
    const last = lines.length === maxLines - 1;
    let count = chars.length - 1;
    while (count > 1 && !fits(chars.slice(0, count).join('').trimEnd() + (last ? '…' : ''))) count -= 1;
    if (last) {
      lines.push(`${chars.slice(0, count).join('').trimEnd()}…`);
      return lines;
    }
    const line = chars.slice(0, count).join('');
    const space = chars[count] === ' ' ? line.length : line.lastIndexOf(' ');
    const end = space > 0 ? space : line.length;
    lines.push(rest.slice(0, end).trimEnd());
    rest = rest.slice(end).trimStart();
  }
  return lines;
}

/**
 * Places everything of a shared image. Pure (no DOM), so tests can check it: nothing overlaps or leaves the
 * image. Hidden amounts are left out instead of shown as dots: the image is made without them, not censored.
 */
export function layoutShareImage(model: ShareModel, locale: DisplayLocale, colors: ShareColors, measure: Measure): ShareLayout {
  const commands: DrawCommand[] = [];
  const text = (value: string, x: number, y: number, style: TextStyle, color: string, align: 'left' | 'center' | 'right' = 'left') =>
    commands.push({ type: 'text', text: value, x, y, color, align, ...style });
  const withAmounts = !areAmountsHidden(locale);
  let y = 24;

  for (const line of wrapText(model.title, TITLE, INNER, 2, measure)) {
    y += 28;
    text(line, PAD, y - 6, TITLE, colors.text);
  }
  for (const line of wrapText(model.subtitle, SUBTITLE, INNER, 2, measure)) {
    y += 19;
    text(line, PAD, y - 4, SUBTITLE, colors.muted);
  }

  const { chart } = model;
  if (chart) {
    y += 24;
    const x = (SHARE_WIDTH - chart.width) / 2;
    commands.push({ type: 'chart', x, y, width: chart.width, height: chart.height });
    if (chart.center) {
      const middle = y + chart.height / 2;
      const room = chart.width * RING_HOLE;
      if (withAmounts) {
        const { label, amount } = chart.center;
        const value = formatCurrency(amount.value, amount.currency, locale);
        const full: TextStyle = { size: 19, weight: 700 };
        const style = { ...full, size: Math.min(full.size, (full.size * room) / measure(value, full)) };
        text(wrapText(label, SMALL, room, 1, measure)[0] ?? '', SHARE_WIDTH / 2, middle - 9, SMALL, colors.muted, 'center');
        text(value, SHARE_WIDTH / 2, middle + 13, style, colors.text, 'center');
      } else {
        const lines = chart.center.note;
        const top = middle - (lines.length * 19) / 2;
        lines.forEach((line, i) => text(wrapText(line, SHARE, room, 1, measure)[0] ?? '', SHARE_WIDTH / 2, top + i * 19 + 14, SHARE, colors.text, 'center'));
      }
    }
    y += chart.height;
  }
  if (model.hint) {
    y += 8;
    for (const line of wrapText(model.hint, SMALL, INNER, 2, measure)) {
      y += 17;
      text(line, SHARE_WIDTH / 2, y - 4, SMALL, colors.muted, 'center');
    }
  }

  y += 20;
  y = layoutRows(model, y);
  return { height: Math.ceil(y + 20), commands };

  function layoutRows({ rows, moreLabel }: ShareModel, top: number): number {
    const shown = rows.slice(0, MAX_SHARE_ROWS);
    const shareText = (row: ShareRow) => formatPercent(row.share, locale, { isRatio: true, fractionDigits: 1 });
    const amountText = (row: ShareRow) => (withAmounts && row.amount ? formatCurrency(row.amount.value, row.amount.currency, locale) : '');
    const widest = (texts: string[], style: TextStyle) => Math.max(0, ...texts.map((s) => measure(s, style)));
    const shareWidth = widest(shown.map(shareText), SHARE);
    const amountWidth = widest(shown.map(amountText), AMOUNT);
    const right = SHARE_WIDTH - PAD;
    const amountRight = right - shareWidth - 14;
    let rowTop = top;
    for (const row of shown) {
      const nameLeft = PAD + (row.color ? 18 : 0);
      const nameRight = amountWidth > 0 ? amountRight - amountWidth - 12 : right - shareWidth - 14;
      const lines = wrapText(row.name, NAME, nameRight - nameLeft, 3, measure);
      commands.push({ type: 'line', x: PAD, y: rowTop, width: INNER, color: colors.border });
      const first = rowTop + 23;
      if (row.color) commands.push({ type: 'dot', x: PAD + 5, y: first - 5, radius: 5, color: row.color });
      lines.forEach((line, i) => text(line, nameLeft, first + i * 18, NAME, colors.text));
      const amount = amountText(row);
      if (amount) text(amount, amountRight, first, AMOUNT, colors.muted, 'right');
      text(shareText(row), right, first, SHARE, (row.share ?? 0) < 0 ? colors.negative : colors.text, 'right');
      rowTop += 36 + (Math.max(lines.length, 1) - 1) * 18;
    }
    if (rows.length > shown.length) {
      commands.push({ type: 'line', x: PAD, y: rowTop, width: INNER, color: colors.border });
      text(moreLabel(rows.length - shown.length), PAD, rowTop + 23, AMOUNT, colors.muted);
      rowTop += 36;
    }
    return rowTop;
  }
}

/** Usable width inside a ring as part of the chart's width. */
const RING_HOLE = 0.52;
