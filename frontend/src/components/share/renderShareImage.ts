import { echarts } from '@/components/charts/echartsCore';
import { getChartThemeTokens } from '@/components/charts/chartTheme';
import type { DisplayLocale } from '@/lib/format';
import { layoutShareImage, SHARE_WIDTH, type ShareColors, type TextStyle } from '@/lib/shareImage/layout';
import type { ShareChart, ShareModel, ShareTheme } from '@/lib/shareImage/model';

/** Pixels per layout point: 1080 px wide. */
const SCALE = 3;

function imageColors(theme: ShareTheme): ShareColors {
  const tokens = getChartThemeTokens(theme);
  return {
    background: theme === 'dark' ? '#12141a' : '#ffffff', // --folio-surface
    text: tokens.textColor,
    muted: tokens.mutedColor,
    border: tokens.borderColor,
    negative: tokens.negative,
  };
}

/** Draws a chart without showing it, at the size and resolution of the image. */
function renderChart(chart: ShareChart, theme: ShareTheme): { canvas: HTMLCanvasElement; dispose: () => void } {
  const instance = echarts.init(document.createElement('div'), null, {
    renderer: 'canvas',
    width: chart.width,
    height: chart.height,
    devicePixelRatio: SCALE,
  });
  instance.setOption({ ...chart.option(theme), animation: false });
  return { canvas: instance.getRenderedCanvas({ pixelRatio: SCALE }), dispose: () => instance.dispose() };
}

/** The view as a PNG, made entirely in the browser. `locale` decides whether amounts are in it. */
export async function renderShareImage(model: ShareModel, locale: DisplayLocale, theme: ShareTheme): Promise<Blob> {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No canvas');
  const family = getComputedStyle(document.body).fontFamily;
  const font = ({ size, weight }: TextStyle) => `${weight} ${size}px ${family}`;
  const colors = imageColors(theme);
  const { height, commands } = layoutShareImage(model, locale, colors, (text, style) => {
    ctx.font = font(style);
    return ctx.measureText(text).width;
  });

  canvas.width = SHARE_WIDTH * SCALE;
  canvas.height = height * SCALE;
  ctx.scale(SCALE, SCALE);
  ctx.fillStyle = colors.background;
  ctx.fillRect(0, 0, SHARE_WIDTH, height);
  for (const c of commands) {
    if (c.type === 'chart') {
      if (!model.chart) continue;
      const chart = renderChart(model.chart, theme);
      ctx.drawImage(chart.canvas, c.x, c.y, c.width, c.height);
      chart.dispose();
      continue;
    }
    ctx.fillStyle = c.color;
    if (c.type === 'text') {
      ctx.font = font(c);
      ctx.textAlign = c.align;
      ctx.fillText(c.text, c.x, c.y);
    } else if (c.type === 'line') {
      ctx.fillRect(c.x, c.y, c.width, 1);
    } else {
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.radius, 0, 2 * Math.PI);
      ctx.fill();
    }
  }
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('No image'))), 'image/png'));
}
