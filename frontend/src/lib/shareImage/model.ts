import type { EChartsCoreOption } from 'echarts/core';

export type ShareTheme = 'light' | 'dark';

/** A figure as data: the layout formats it, so that amounts disappear in one place. */
export interface ShareAmount {
  value: number | null;
  currency: string;
}

export interface ShareRow {
  id: string;
  name: string;
  /** Dot in front of the name, the colour of its part of the chart. */
  color?: string;
  /** Ratio (0.125 = 12.5 %), null shows as "—". */
  share: number | null;
  amount?: ShareAmount;
}

export interface ShareChart {
  /** Size in layout points; the image is `SHARE_WIDTH` wide. */
  width: number;
  height: number;
  option: (theme: ShareTheme) => EChartsCoreOption;
  /** Text inside a ring: the amount when shown, else the lines of `note`. */
  center?: { label: string; amount: ShareAmount; note: readonly string[] };
}

/** What a view hands over to be shared as an image; titles and labels are already translated. */
export interface ShareModel {
  title: string;
  /** Date or period, and what the image leaves out. */
  subtitle: string;
  chart?: ShareChart;
  rows: readonly ShareRow[];
  /** Text for the rows beyond the limit, e.g. "+7 more". */
  moreLabel: (count: number) => string;
  /** Hint below the chart, e.g. that it lacks negative values. */
  hint?: string;
}
