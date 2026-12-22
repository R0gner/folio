import { CreditCard, Receipt, RotateCcw, Scale } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { KpiCard } from '@/components/domain/KpiCard';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useCostsQuery } from '@/hooks/useQueries';
import { formatCurrency } from '@/lib/format';

/** Paid, refunded and net fees or taxes for the active period and filter. */
export function CostKpis({ kind }: { kind: 'fees' | 'taxes' }) {
  const { t } = useTranslation();
  const { currency, locale, dateRange } = usePortfolio();
  const query = useCostsQuery(kind, dateRange);
  const data = query.data;
  const activeCurrency = data?.currency ?? currency;
  const isInitialLoading = !data && query.isPending;
  const isFees = kind === 'fees';

  return (
    <section
      aria-label={t(isFees ? 'dividends.tabFees' : 'dividends.tabTaxes')}
      className="grid grid-cols-2 sm:grid-cols-3 gap-px bg-border border-b border-border md:bg-transparent md:border-none md:gap-4"
    >
      <KpiCard
        label={t(isFees ? 'costs.feesPaid' : 'costs.taxesPaid')}
        value={formatCurrency(data?.totalPaid, activeCurrency, locale)}
        icon={isFees ? <CreditCard className="h-4 w-4" /> : <Receipt className="h-4 w-4" />}
        loading={isInitialLoading}
        className="col-span-2 sm:col-span-1"
      />
      <KpiCard
        label={t(isFees ? 'costs.feesRefunds' : 'costs.taxesRefunds')}
        value={formatCurrency(data?.totalRefunds, activeCurrency, locale)}
        trend={data && data.totalRefunds > 0 ? 'positive' : 'neutral'}
        icon={<RotateCcw className="h-4 w-4" />}
        loading={isInitialLoading}
      />
      <KpiCard
        label={t(isFees ? 'costs.feesNet' : 'costs.taxesNet')}
        value={formatCurrency(data?.netTotal, activeCurrency, locale)}
        trend={data && data.netTotal > 0 ? 'negative' : data && data.netTotal < 0 ? 'positive' : 'neutral'}
        icon={<Scale className="h-4 w-4" />}
        loading={isInitialLoading}
      />
    </section>
  );
}
