import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { InstrumentTransaction, IsoDate, PricePoint } from '@/api/types';
import { BUY_MARKER_COLOR, SELL_MARKER_COLOR } from '@/components/charts/PriceHistoryChart';
import type { MappedTrade } from '@/components/charts/priceAxis';
import { usePriceScrub, type PriceScrubStore } from '@/components/charts/priceScrub';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { cn } from '@/lib/cn';
import { formatDate, formatPercent, formatPrice, formatShares, type DisplayLocale } from '@/lib/format';
import { shareCountText } from '@/lib/shareCount';

/**
 * Price headline above the price chart: the latest price, or the scrubbed day's close while scrubbing.
 * The change is always against the first price of the chart's period (to the latest price, or to the
 * scrubbed day), so it means the same as the chart below it.
 */
export function PriceHeadline({
  store,
  prices,
  latestPrice,
  latestPriceDate,
  latestPriceTime,
  currency,
  layout = 'stack',
  className,
  children,
}: {
  store: PriceScrubStore;
  prices: PricePoint[];
  latestPrice: number | null;
  latestPriceDate: IsoDate | null;
  /** Shown instead of the date: the time of today's live quote. */
  latestPriceTime?: string;
  currency: string | null;
  /** `stack`: right-aligned block (price, change, date). `hero`: large price, change and date below. `inline`: change and date next to the price. */
  layout?: 'stack' | 'hero' | 'inline';
  className?: string;
  /** Shown under the change while not scrubbing (e.g. a "no quote" badge). */
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const scrub = usePriceScrub(store);
  const start = prices.find((p) => p.close > 0);
  const price = scrub ? scrub.close : latestPrice;
  const date = scrub ? scrub.date : latestPriceDate;
  const pct = start && price !== null && price > 0 ? price / start.close - 1 : null;
  const tone = pct === null ? '' : pct > 0 ? 'text-positive' : pct < 0 ? 'text-negative' : 'text-fg-muted';
  const priceText = price === null ? '–' : formatPrice(price, currency, locale);
  const change = pct !== null && (
    <span className={tone} title={start ? t('priceChange.since', { date: formatDate(start.date, locale) }) : undefined}>
      {formatPercent(pct, locale, { signed: true, isRatio: true })}
    </span>
  );
  const dateText = !scrub && latestPriceTime ? latestPriceTime : date ? formatDate(date, locale, layout === 'stack' ? 'medium' : 'mediumShortYear') : null;
  if (layout === 'hero') {
    return (
      <div className={cn('tabular-nums', className)}>
        <div className="text-3xl md:text-4xl font-bold tracking-tight text-fg">{priceText}</div>
        <div className="mt-0.5 text-sm whitespace-nowrap">
          {change}
          {dateText && <span className="text-fg-muted">{change ? ' · ' : ''}{dateText}</span>}
        </div>
        {!scrub && children}
      </div>
    );
  }
  if (layout === 'inline') {
    return (
      <div className={cn('flex flex-wrap items-baseline gap-x-2.5 tabular-nums', className)}>
        <span className="text-3xl font-bold tracking-tight text-fg">{priceText}</span>
        <span className="text-sm font-medium">{change}</span>
        {dateText && <span className="text-xs text-fg-muted">{dateText}</span>}
        {!scrub && children}
      </div>
    );
  }
  return (
    <div className={cn('text-right tabular-nums', className)}>
      <div className="text-xl md:text-2xl font-bold text-fg">{priceText}</div>
      <div className="text-xs">{change}</div>
      {!scrub && children}
      {dateText && <div className="text-[11px] text-fg-muted">{dateText}</div>}
    </div>
  );
}

/** Compact (preview): price rounded to cents, shares to two decimals, so a line never wraps. */
function tradeDetail(list: MappedTrade[], currency: string | null, locale: DisplayLocale, t: ReturnType<typeof useTranslation>['t']) {
  if (list.length === 1) {
    const tx: InstrumentTransaction = list[0].tx;
    const price = tx.grossPricePerShare
      ? formatPrice(tx.grossPricePerShare, currency, locale, 2)
      : tx.price && tx.price > 0
        ? formatPrice(tx.price, tx.currency, locale, 2)
        : '';
    const shares = tx.shares && tx.shares > 0 ? formatShares(tx.shares, locale, 2) : '';
    return shares && price ? `${shares} × ${price}` : shares || price;
  }
  const total = list.reduce((sum, tr) => sum + (tr.tx.shares ?? 0), 0);
  return total > 0 ? shareCountText(total, t, locale, { maxDecimals: 2 }) : '';
}

/**
 * The chart's buy/sell legend, replaced by the scrubbed day's trades (one line per kind) while scrubbing
 * over a trade day. Fixed height, so nothing around it moves.
 */
export function ScrubTradeLines({
  store,
  legend,
  idle,
  fixedHeight = true,
  currency,
  align = 'end',
  className,
}: {
  store: PriceScrubStore;
  /** Shown while not over a trade day; nothing when omitted. */
  legend?: ReactNode;
  /** Shown only while not scrubbing at all (e.g. chart buttons that make room for the trades). */
  idle?: ReactNode;
  /** `false`: no fixed height (the caller reserves the room). */
  fixedHeight?: boolean;
  currency: string | null;
  align?: 'start' | 'end';
  className?: string;
}) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const scrub = usePriceScrub(store);
  const trades = scrub?.trades ?? [];
  const height = fixedHeight && 'h-8';
  if (!scrub && idle) return <div className={cn('flex items-center', height, align === 'end' && 'justify-end', className)}>{idle}</div>;
  if (trades.length === 0) return <div className={cn('flex items-center', height, align === 'end' && 'justify-end', className)}>{legend}</div>;
  const lines = (['buy', 'sell'] as const)
    .map((kind) => ({ kind, list: trades.filter((tr) => tr.kind === kind) }))
    .filter((l) => l.list.length > 0);
  return (
    <div className={cn('flex flex-col justify-center text-xs leading-4 tabular-nums', height, className)}>
      {lines.map(({ kind, list }) => {
        const isBuy = kind === 'buy';
        return (
          <div key={kind} className={cn('flex items-baseline gap-2 whitespace-nowrap', align === 'end' && 'justify-end')}>
            <span className="font-semibold" style={{ color: isBuy ? BUY_MARKER_COLOR : SELL_MARKER_COLOR }}>
              {isBuy ? '▲' : '▼'} {t(isBuy ? 'instrument.buyCount' : 'instrument.sellCount', { count: list.length })}
            </span>
            <span className="text-fg-muted">{tradeDetail(list, currency, locale, t)}</span>
          </div>
        );
      })}
    </div>
  );
}
