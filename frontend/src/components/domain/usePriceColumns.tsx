import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { PeriodChange as PeriodChangeFigures, SecurityPriceFigures } from '@/api/types';
import { PriceChange } from '@/components/domain/PriceChange';
import { Badge } from '@/components/ui/Badge';
import type { ColumnDef } from '@/components/ui/ConfigurableList';
import { useQuoteTimes } from '@/hooks/useLive';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { limitText } from '@/lib/attributes';
import { formatDate, formatPercent, formatPrice } from '@/lib/format';

const PERIODS: readonly PeriodChangeFigures['period'][] = ['1D', '1W', '1M', '3M', '6M', 'YTD', '1Y', '3Y', '5Y'];

/**
 * The price columns every list of securities can show: latest price, distance to the all-time high, limit and the
 * change over each period. `figuresOf` finds the figures of a row (memoized; undefined for a row without prices).
 */
export function usePriceColumns<T>(figuresOf: (row: T) => SecurityPriceFigures | undefined): ColumnDef<T>[] {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const quoteTimeOf = useQuoteTimes();
  return useMemo(() => {
    const priceGroup = t('watchlists.price');
    const percent = (value: number) => formatPercent(value, locale, { signed: true, isRatio: true });
    const distance = (row: T) => {
      const limit = figuresOf(row)?.limit;
      if (!limit) return null;
      if (limit.reached) return <Badge variant="warning">{t('attributes.limitReached')}</Badge>;
      return limit.distance === null ? null : percent(limit.distance);
    };
    const limitOf = (row: T) => {
      const figures = figuresOf(row);
      return figures?.limit ? limitText(figures.limit, figures.currency, locale) : null;
    };
    const fromHigh = (row: T) => {
      const range = figuresOf(row)?.allTimeRange;
      return range ? percent(range.fromHigh) : null;
    };
    const price = (row: T) => {
      const f = figuresOf(row);
      return (
        f && (
          <>
            <div className="text-fg">{formatPrice(f.latestPrice, f.currency, locale)}</div>
            {f.latestPriceDate && (
              <div className="text-[11px] font-normal text-fg-subtle">
                {quoteTimeOf(f.uuid, f.latestPriceDate) ?? formatDate(f.latestPriceDate, locale)}
              </div>
            )}
          </>
        )
      );
    };
    return [
      {
        id: 'price',
        label: t('watchlists.price'),
        header: t('watchlists.price'),
        group: priceGroup,
        sortValue: (row) => figuresOf(row)?.latestPrice ?? null,
        cell: price,
        // The date too: an old quote must not look like today's.
        compact: price,
      },
      {
        id: 'allTimeHigh',
        label: t('priceRange.fromHigh'),
        short: t('priceRange.allTimeHigh'),
        header: t('priceRange.allTimeHigh'),
        group: priceGroup,
        sortValue: (row) => figuresOf(row)?.allTimeRange?.fromHigh ?? null,
        cell: (row) => {
          const f = figuresOf(row);
          return (
            f?.allTimeRange && (
              <>
                <div className="text-fg">{fromHigh(row)}</div>
                <div className="text-[11px] text-fg-subtle">{formatPrice(f.allTimeRange.high, f.currency, locale)}</div>
              </>
            )
          );
        },
        compact: fromHigh,
      },
      {
        id: 'limit',
        label: t('priceColumns.limit'),
        header: t('priceColumns.limit'),
        group: priceGroup,
        sortValue: (row) => figuresOf(row)?.limit?.price ?? null,
        cell: limitOf,
        compact: limitOf,
      },
      {
        id: 'limitDistance',
        label: t('priceColumns.limitDistance'),
        header: t('priceColumns.toLimit'),
        group: priceGroup,
        // Reached ones first, then the closest, whatever side of the price they are on.
        sortValue: (row) => {
          const limit = figuresOf(row)?.limit;
          if (!limit) return null;
          return limit.reached ? 0 : limit.distance === null ? null : -Math.abs(limit.distance);
        },
        cell: distance,
        compact: distance,
      },
      ...PERIODS.map((period): ColumnDef<T> => {
        const changeOf = (row: T) => figuresOf(row)?.changes.find((c) => c.period === period);
        const change = (row: T, tag?: string) => {
          const c = changeOf(row);
          return c && c.pct !== null ? <PriceChange pct={c.pct} previousDate={c.since} period={tag} /> : null;
        };
        return {
          id: `change:${period}`,
          label: t('watchlists.changeLong', { period: t(`watchlists.periodLong.${period}`) }),
          short: t(`watchlists.period.${period}`),
          header: t(`watchlists.period.${period}`),
          group: t('watchlists.changeGroup'),
          sortValue: (row) => changeOf(row)?.pct ?? null,
          cell: (row) => change(row),
          compact: (row) => change(row, t(`watchlists.period.${period}`)),
        };
      }),
    ];
  }, [t, locale, quoteTimeOf, figuresOf]);
}
