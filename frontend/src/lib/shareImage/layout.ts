import { areAmountsHidden, type DisplayLocale } from '@/lib/format';
import type { ShareCell, ShareModel, ShareTheme } from './model';

/** Points across. The painter draws three pixels per point, so on a phone the image reads like the app. */
export const SHARE_WIDTH = 360;
/** More rows than this are only counted. */
export const MAX_SHARE_ROWS = 20;
const PAD = 24;
/** Width of everything between the margins. */
export const SHARE_INNER = SHARE_WIDTH - 2 * PAD;
const INNER = SHARE_INNER;

export interface ShareColors {
  background: string;
  text: string;
  muted: string;
  border: string;
  positive: string;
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
  | { type: 'dash'; x: number; y: number; width: number; color: string }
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
const STRONG: TextStyle = { size: 14, weight: 600 };
const MUTED: TextStyle = { size: 13, weight: 400 };
const HEADLINE: TextStyle = { size: 34, weight: 700 };
const FIGURE: TextStyle = { size: 17, weight: 600 };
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
export function layoutShareImage(model: ShareModel, locale: DisplayLocale, theme: ShareTheme, colors: ShareColors, measure: Measure): ShareLayout {
  const commands: DrawCommand[] = [];
  const text = (value: string, x: number, y: number, style: TextStyle, color: string, align: 'left' | 'center' | 'right' = 'left') => {
    if (value) commands.push({ type: 'text', text: value, x, y, color, align, ...style });
  };
  /** One line, smaller where it would not fit. */
  const fit = (value: string, style: TextStyle, room: number): TextStyle => ({ ...style, size: Math.min(style.size, (style.size * room) / measure(value, style)) });
  const cut = (value: string, style: TextStyle, room: number) => wrapText(value, style, room, 1, measure)[0] ?? '';
  const visible = <T extends { amount?: boolean }>(items: readonly T[] = []) => items.filter((i) => !i.amount || !areAmountsHidden(locale));
  const toneColor = (tone: ShareCell['tone'] | 'neutral') =>
    tone === 'positive' ? colors.positive : tone === 'negative' ? colors.negative : tone === 'muted' ? colors.muted : colors.text;
  const right = SHARE_WIDTH - PAD;
  const center = SHARE_WIDTH / 2;
  let y = 24;

  for (const line of wrapText(model.title, TITLE, INNER, 2, measure)) {
    y += 28;
    text(line, PAD, y - 6, TITLE, colors.text);
  }
  for (const line of wrapText(model.subtitle, SUBTITLE, INNER, 2, measure)) {
    y += 19;
    text(line, PAD, y - 4, SUBTITLE, colors.muted);
  }

  const [headline, ...figures] = visible(model.figures);
  if (headline) {
    const value = headline.text(locale);
    y += 36;
    text(cut(headline.label, SMALL, INNER), PAD, y, SMALL, colors.muted);
    y += 38;
    text(value, PAD, y, fit(value, HEADLINE, INNER), toneColor(headline.trend));
  }

  if (model.chart) y = layoutChart(model.chart, y + 24);
  y = layoutLegend(y);
  if (model.hint) {
    y += 8;
    for (const line of wrapText(model.hint, SMALL, INNER, 2, measure)) {
      y += 17;
      text(line, center, y - 4, SMALL, colors.muted, 'center');
    }
  }
  if (figures.length > 0) {
    const room = (INNER - 16) / 2;
    y += 20;
    figures.forEach((figure, i) => {
      const x = PAD + (i % 2) * (room + 16);
      if (i % 2 === 0) commands.push({ type: 'line', x: PAD, y, width: INNER, color: colors.border });
      const value = figure.text(locale);
      text(cut(figure.label, SMALL, room), x, y + 23, SMALL, colors.muted);
      text(value, x, y + 45, fit(value, FIGURE, room), toneColor(figure.trend));
      if (i % 2 === 1 || i === figures.length - 1) y += 60;
    });
    y -= 4;
  }
  if (model.rows?.length) y = layoutRows(model, model.rows, y + 20);
  return { height: Math.ceil(y + 20), commands };

  function layoutChart(chart: NonNullable<ShareModel['chart']>, top: number): number {
    commands.push({ type: 'chart', x: (SHARE_WIDTH - chart.width) / 2, y: top, width: chart.width, height: chart.height });
    if (chart.center) {
      const middle = top + chart.height / 2;
      const room = chart.width * RING_HOLE;
      if (areAmountsHidden(locale)) {
        const lines = chart.center.note;
        const first = middle - (lines.length * 19) / 2 + 14;
        lines.forEach((line, i) => text(cut(line, STRONG, room), center, first + i * 19, STRONG, colors.text, 'center'));
      } else {
        const value = chart.center.amount(locale);
        text(cut(chart.center.label, SMALL, room), center, middle - 9, SMALL, colors.muted, 'center');
        text(value, center, middle + 13, fit(value, { size: 19, weight: 700 }, room), colors.text, 'center');
      }
    }
    return top + chart.height;
  }

  function layoutLegend(top: number): number {
    const items = visible(model.legend).map((item) => ({ ...item, width: 18 + measure(item.label, SMALL) }));
    if (items.length === 0) return top;
    let x = center - (items.reduce((sum, i) => sum + i.width, 0) + 16 * (items.length - 1)) / 2;
    for (const { label, color, shape, width } of items) {
      if (shape === 'dot') commands.push({ type: 'dot', x: x + 6, y: top + 18, radius: 4, color: color(theme) });
      else commands.push({ type: 'dash', x, y: top + 18, width: 13, color: color(theme) });
      text(label, x + 18, top + 22, SMALL, colors.muted);
      x += width + 16;
    }
    return top + 28;
  }

  function layoutRows({ columns = [], moreLabel }: ShareModel, rows: NonNullable<ShareModel['rows']>, top: number): number {
    const shown = rows.slice(0, MAX_SHARE_ROWS);
    // Columns from right to left: each as wide as its widest text.
    const cellStyle = (cell: ShareCell) => (cell.tone === 'muted' ? MUTED : STRONG);
    let edge = right;
    const placed = shown[0].cells
      .map((cell, index) => ({ index, amount: cell.amount }))
      .filter((column) => visible([column]).length > 0)
      .reverse()
      .map(({ index }) => {
        const heading = columns[index] ?? '';
        const width = Math.max(measure(heading, SMALL), ...shown.map((row) => measure(row.cells[index].text(locale), cellStyle(row.cells[index]))));
        const column = { index, heading, right: edge };
        edge -= width + 14;
        return column;
      });
    let rowTop = top;
    if (placed.some((c) => c.heading)) {
      for (const c of placed) text(c.heading, c.right, rowTop + 8, SMALL, colors.muted, 'right');
      rowTop += 18;
    }
    for (const row of shown) {
      const left = PAD + (row.color ? 18 : 0);
      const first = rowTop + 23;
      commands.push({ type: 'line', x: PAD, y: rowTop, width: INNER, color: colors.border });
      if (row.color) commands.push({ type: 'dot', x: PAD + 5, y: first - 5, radius: 5, color: row.color });
      const lines = wrapText(row.name, NAME, edge - left, 3, measure);
      lines.forEach((line, i) => text(line, left, first + i * 18, NAME, colors.text));
      for (const { index, right: x } of placed) {
        const cell = row.cells[index];
        text(cell.text(locale), x, first, cellStyle(cell), toneColor(cell.tone), 'right');
      }
      rowTop += 36 + (Math.max(lines.length, 1) - 1) * 18;
      if (row.detail && visible([row.detail]).length > 0) {
        text(cut(row.detail.text(locale), SMALL, edge - left), left, rowTop + 4, SMALL, colors.muted);
        rowTop += 17;
      }
    }
    if (rows.length > shown.length && moreLabel) {
      commands.push({ type: 'line', x: PAD, y: rowTop, width: INNER, color: colors.border });
      text(moreLabel(rows.length - shown.length), PAD, rowTop + 23, MUTED, colors.muted);
      rowTop += 36;
    }
    return rowTop;
  }
}

/** Usable width inside a ring as part of the chart's width. */
const RING_HOLE = 0.52;
