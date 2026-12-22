import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { InstrumentTransaction, IsoDate, PricePoint } from '@/api/types';
import type { PriceMarker } from '@/components/charts/priceAxis';
import { MARKER_STYLES } from '@/components/charts/priceMarkers';
import { usePriceScrub, type PriceScrubStore } from '@/components/charts/priceScrub';
import { PERCENT_TEXT } from '@/components/domain/PriceChange';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { cn } from '@/lib/cn';
import { formatCurrency, formatDate, formatPercent, formatPrice, formatShares, formatTime, percentSign, type DisplayLocale } from '@/lib/format';
import { changeSince, priceChange } from '@/lib/priceChange';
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
  previousClose,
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
  /** The change is against this close instead of the period's first price (day view). */
  previousClose?: number | null;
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
  const price = scrub ? scrub.close : latestPrice;
  const date = scrub ? scrub.date : latestPriceDate;
  const { start, pct } =
    previousClose === undefined ? priceChange(prices, price) : { start: undefined, pct: changeSince(previousClose, price) };
  const tone = PERCENT_TEXT[percentSign(pct)];
  const priceText = price === null ? '–' : formatPrice(price, currency, locale);
  const change = pct !== null && (
    <span className={tone} title={start ? t('priceChange.since', { date: formatDate(start.date, locale) }) : undefined}>
      {formatPercent(pct, locale, { signed: true, isRatio: true })}
    </span>
  );
  const time = scrub ? scrub.time && formatTime(scrub.time, locale) : latestPriceTime;
  const dateText = time ? time : date ? formatDate(date, locale, layout === 'stack' ? 'medium' : 'mediumShortYear') : null;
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
function tradeDetail(list: InstrumentTransaction[], currency: string | null, locale: DisplayLocale, t: ReturnType<typeof useTranslation>['t']) {
  if (list.length === 1) {
    const tx = list[0];
    const price = tx.grossPricePerShare
      ? formatPrice(tx.grossPricePerShare, currency, locale, 2)
      : tx.price && tx.price > 0
        ? formatPrice(tx.price, tx.currency, locale, 2)
        : '';
    const shares = tx.shares && tx.shares > 0 ? formatShares(tx.shares, locale, 2) : '';
    return shares && price ? `${shares} × ${price}` : shares || price;
  }
  const total = list.reduce((sum, tx) => sum + (tx.shares ?? 0), 0);
  return total > 0 ? shareCountText(total, t, locale, { maxDecimals: 2 }) : '';
}

interface MarkerLine {
  kind: PriceMarker['kind'];
  label: string;
  detail: string;
}

function markerLines(markers: PriceMarker[], currency: string | null, locale: DisplayLocale, t: ReturnType<typeof useTranslation>['t']): MarkerLine[] {
  const bookings = (kind: 'buy' | 'sell' | 'dividend') => markers.flatMap((m) => (m.kind === kind ? [m.tx] : []));
  const buys = bookings('buy');
  const sells = bookings('sell');
  const dividends = bookings('dividend');
  const events = markers.flatMap((m) => (m.kind === 'event' ? [m.event] : []));
  const lines: MarkerLine[] = [];
  if (buys.length > 0) lines.push({ kind: 'buy', label: t('instrument.buyCount', { count: buys.length }), detail: tradeDetail(buys, currency, locale, t) });
  if (sells.length > 0) lines.push({ kind: 'sell', label: t('instrument.sellCount', { count: sells.length }), detail: tradeDetail(sells, currency, locale, t) });
  if (dividends.length > 0) {
    const detail = dividends.length === 1 ? formatCurrency(dividends[0].amount, dividends[0].currency, locale) : '';
    lines.push({ kind: 'dividend', label: t('instrument.dividendCount', { count: dividends.length }), detail });
  }
  if (events.length > 0) {
    const split = events.every((e) => e.type === 'STOCK_SPLIT');
    lines.push({ kind: 'event', label: t(split ? 'instrument.splitMarker' : 'instrument.eventMarker'), detail: events.flatMap((e) => e.details ?? []).join(' · ') });
  }
  return lines;
}

/**
 * The chart's buy/sell legend, replaced by the scrubbed day's markers (one line per kind) while scrubbing
 * over a day with any. Fixed height, so nothing around it moves.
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
  /** Shown while not over a day with markers; nothing when omitted. */
  legend?: ReactNode;
  /** Shown only while not scrubbing at all (e.g. chart buttons that make room for the lines). */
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
  const lines = markerLines(scrub?.markers ?? [], currency, locale, t);
  const height = fixedHeight && 'h-8';
  if (!scrub && idle) return <div className={cn('flex items-center', height, align === 'end' && 'justify-end', className)}>{idle}</div>;
  if (lines.length === 0) return <div className={cn('flex items-center', height, align === 'end' && 'justify-end', className)}>{legend}</div>;
  return (
    <div className={cn('flex flex-col justify-center text-xs leading-4 tabular-nums', height, className)}>
      {lines.map(({ kind, label, detail }) => (
        <div key={kind} className={cn('flex items-baseline gap-2 whitespace-nowrap', align === 'end' && 'justify-end')}>
          <span className="shrink-0 font-semibold" style={{ color: MARKER_STYLES[kind].color }}>
            {MARKER_STYLES[kind].glyph} {label}
          </span>
          {/* A note can be long: two lines where the room above the chart allows it. */}
          {detail && (
            <span className={cn('min-w-0 text-fg-muted', kind === 'event' && (lines.length > 2 ? 'truncate' : 'whitespace-normal line-clamp-2'))}>{detail}</span>
          )}
        </div>
      ))}
    </div>
  );
}
