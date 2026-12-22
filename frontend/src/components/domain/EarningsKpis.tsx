import { Coins, Receipt, Wallet } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { KpiCard } from '@/components/domain/KpiCard';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useDividendsQuery } from '@/hooks/useQueries';
import { formatCurrency } from '@/lib/format';

/** Total dividends/interest, taxes paid and net earnings for the active period and filter. */
export function EarningsKpis() {
  const { t } = useTranslation();
  const { currency, locale, dateRange } = usePortfolio();
  const dividendsQuery = useDividendsQuery(dateRange);
  const data = dividendsQuery.data;
  const activeCurrency = data?.currency ?? currency;
  const isInitialLoading = !data && dividendsQuery.isPending;
  const hasInterest = (data?.totalInterest ?? 0) !== 0;

  return (
    <section
      aria-label={t('dividends.title')}
      className="grid grid-cols-2 sm:grid-cols-3 gap-px bg-border border-b border-border md:bg-transparent md:border-none md:gap-4"
    >
      <KpiCard
        label={t('dividends.totalDividends')}
        value={formatCurrency(data?.totalDividends, activeCurrency, locale)}
        subValue={
          hasInterest
            ? `${t('dividends.interestLabel')} ${formatCurrency(data?.totalInterest, activeCurrency, locale)}`
            : undefined
        }
        trend="positive"
        icon={<Coins className="h-4 w-4" />}
        loading={isInitialLoading}
        className="col-span-2 sm:col-span-1"
      />
      <KpiCard
        label={t('dividends.totalTaxes')}
        value={formatCurrency(data?.totalTaxes, activeCurrency, locale)}
        icon={<Receipt className="h-4 w-4" />}
        loading={isInitialLoading}
      />
      <KpiCard
        label={t('dividends.netDividends')}
        value={formatCurrency(data?.netEarnings, activeCurrency, locale)}
        trend={data && data.netEarnings > 0 ? 'positive' : data && data.netEarnings < 0 ? 'negative' : 'neutral'}
        icon={<Wallet className="h-4 w-4" />}
        loading={isInitialLoading}
      />
    </section>
  );
}
