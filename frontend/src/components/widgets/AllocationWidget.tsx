import { PieChart } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { AllocationPanel } from '@/components/domain/AllocationPanel';
import { pastPeriodEnd, usePortfolio } from '@/hooks/usePortfolioContext';
import { useTaxonomiesQuery } from '@/hooks/useQueries';
import { TAXONOMY_OPTION, useTaxonomyLink } from './useTileTaxonomy';
import type { WidgetContentProps, WidgetDefinition } from './widget';
import { WidgetHeader } from './WidgetHeader';
import { WidgetMessage } from './WidgetMessage';

function useReport() {
  return useTaxonomiesQuery(pastPeriodEnd(usePortfolio().dateRange));
}

function AllocationContent({ id, options, title, named, aside }: WidgetContentProps) {
  const { t } = useTranslation();
  const { data } = useReport();
  const { taxonomy } = options;
  if (taxonomy && data && !data.taxonomies.some((tax) => tax.id === taxonomy)) {
    return (
      <>
        <WidgetHeader title={title} aside={aside} />
        <WidgetMessage>{t('dashboards.taxonomyMissing')}</WidgetMessage>
      </>
    );
  }
  return <AllocationPanel tile={{ id, title: named ? title : undefined, taxonomyId: taxonomy, aside }} />;
}

export const allocationWidget: WidgetDefinition = {
  icon: PieChart,
  group: 'holdings',
  widths: [4, 6, 8, 12],
  defaultWidth: 6,
  options: [TAXONOMY_OPTION],
  placeholderClassName: 'min-h-[400px]',
  useMoreTo: (options) => useTaxonomyLink('/taxonomies', options),
  useReport,
  Content: AllocationContent,
};
