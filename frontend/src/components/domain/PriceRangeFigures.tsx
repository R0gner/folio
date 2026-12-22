import { useTranslation } from 'react-i18next';
import type { InstrumentDetailResponse } from '@/api/types';
import { KpiCard } from '@/components/domain/KpiCard';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { formatDate, formatPercent, formatPrice } from '@/lib/format';
import { priceRangeText } from '@/lib/priceRange';

/** All-time high of a security with the distance to it, and between which prices it moved in the period. */
export function PriceRangeFigures({ detail }: { detail: InstrumentDetailResponse }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const { allTimeRange, periodRange, security } = detail;
  if (!allTimeRange) return null;
  return (
    <section
      aria-label={t('priceRange.allTimeHigh')}
      className="grid auto-cols-fr grid-flow-col gap-px bg-border border-b border-border md:bg-transparent md:border-none md:gap-4"
    >
      <KpiCard
        label={t('priceRange.allTimeHigh')}
        value={formatPrice(allTimeRange.high, security.currency, locale)}
        subValue={t('priceRange.reached', {
          date: formatDate(allTimeRange.highDate, locale),
          distance: formatPercent(allTimeRange.fromHigh, locale, { isRatio: true, signed: true }),
        })}
      />
      {periodRange && (
        <KpiCard
          label={t('priceRange.period')}
          value={priceRangeText(periodRange, security.currency, locale)}
          subValue={t('priceRange.days', {
            low: formatDate(periodRange.lowDate, locale),
            high: formatDate(periodRange.highDate, locale),
          })}
        />
      )}
    </section>
  );
}
