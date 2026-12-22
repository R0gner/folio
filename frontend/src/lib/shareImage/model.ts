import type { EChartsCoreOption } from 'echarts/core';
import type { DisplayLocale } from '@/lib/format';

export type ShareTheme = 'light' | 'dark';

/** A figure, written by the image's locale: it says whether amounts are shown. */
interface ShareText {
  text: (locale: DisplayLocale) => string;
  /** An amount or share count: left out altogether while amounts are not shown. */
  amount?: boolean;
}

export interface ShareFigure extends ShareText {
  label: string;
  trend?: 'positive' | 'negative' | 'neutral';
}

export interface ShareCell extends ShareText {
  tone?: 'strong' | 'muted' | 'positive' | 'negative';
}

export interface ShareRow {
  id: string;
  name: string;
  /** Small line below the name. */
  detail?: ShareText;
  /** Heads the rows below it (a category): bold, and not counted in "+7 more". */
  heading?: boolean;
  /** Dot in front of the name, the colour of its part of the chart. */
  color?: string;
  /** Right-aligned columns; an amount column is one in every row. */
  cells: readonly ShareCell[];
}

/** A group of small tiles under a heading, e.g. the months of a year. */
export interface ShareBlock {
  id: string;
  title: string;
  value: ShareCell;
  /** Six in a line. */
  tiles: readonly {
    label: (locale: DisplayLocale) => string;
    text: (locale: DisplayLocale) => string;
    tint: { tone: 'positive' | 'negative'; strength: number } | null;
  }[];
}

export interface ShareChart {
  /** Size in layout points; the image is `SHARE_WIDTH` wide. */
  width: number;
  height: number;
  /** The locale tells whether amounts are shown: a value curve becomes the return, an axis goes. */
  option: (theme: ShareTheme, locale: DisplayLocale) => EChartsCoreOption;
  /** Text inside a ring: the amount when shown, else the lines of `note`. */
  center?: { label: string; amount: ShareText['text']; note: readonly string[] };
}

export interface ShareLegendItem {
  label: string;
  color: (theme: ShareTheme) => string;
  shape: 'dot' | 'dash';
  /** Belongs to a curve that is only drawn with amounts. */
  amount?: boolean;
}

/** What a view hands over to be shared as an image; titles and labels are already translated. */
export interface ShareModel {
  title: string;
  /** Date or period, and what the image leaves out. */
  subtitle: string;
  /** In order of weight: the first one that is shown is the headline, the others stand below the chart. */
  figures?: readonly ShareFigure[];
  chart?: ShareChart;
  legend?: readonly ShareLegendItem[];
  blocks?: readonly ShareBlock[];
  /** Headings of the cells. */
  columns?: readonly string[];
  rows?: readonly ShareRow[];
  /** Text for the rows or blocks beyond the limit, e.g. "+7 more". */
  moreLabel?: (count: number) => string;
  /** Hint below the chart, e.g. that it lacks negative values. */
  hint?: string;
}

/** False for a view that has only percentages and prices: then there is nothing to turn on. */
export function hasAmounts({ figures = [], chart, legend = [], rows = [] }: ShareModel): boolean {
  return Boolean(chart?.center) || [...figures, ...legend, ...rows.flatMap((r) => [...r.cells, ...(r.detail ? [r.detail] : [])])].some((item) => item.amount);
}
