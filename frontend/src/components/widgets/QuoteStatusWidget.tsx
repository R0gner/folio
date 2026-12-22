import { useMemo } from 'react';
import { CircleCheck, CloudAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { CompactRow } from '@/components/domain/SecurityRows';
import { ListSkeleton } from '@/components/ui/QueryState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useCanWrite, useInstrumentsQuery, useQuoteStatusQuery } from '@/hooks/useQueries';
import { quoteStatusText } from '@/lib/quoteStatus';
import { dataSecurityPath, securityPath, settingsPath } from '@/lib/routes';
import type { WidgetContentProps, WidgetDefinition } from './widget';
import { WidgetHeader } from './WidgetHeader';

/** Rows before the rest is only counted. */
const SHOWN = 5;

/** Securities somebody needs prices for and gets none, as in Settings; a row leads to where that is fixed. */
function QuoteStatusContent({ title, aside }: WidgetContentProps) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const canWrite = useCanWrite();
  const { data } = useQuoteStatusQuery();
  const attention = data?.securities.filter((s) => s.needsAttention);
  const instruments = useInstrumentsQuery(Boolean(attention?.length)).data?.instruments;
  const names = useMemo(() => new Map(instruments?.map((i) => [i.uuid, i.name])), [instruments]);
  return (
    <>
      <WidgetHeader title={title} aside={aside} />
      {!attention || (attention.length > 0 && !instruments) ? (
        <ListSkeleton rows={2} className="px-3.5 pb-3.5 md:px-5" />
      ) : attention.length === 0 ? (
        <p className="flex items-center gap-2 px-3.5 pb-4 text-sm text-fg-muted md:px-5">
          <CircleCheck className="h-4 w-4 shrink-0 text-positive" aria-hidden="true" />
          {t('quoteStatus.allFine')}
        </p>
      ) : (
        <div className="pb-1 md:px-5 md:pb-3">
          <p className="px-3.5 pb-1 text-sm text-fg md:px-0">{t('quoteStatus.needAttention', { count: attention.length })}</p>
          <div className="divide-y divide-border">
            {attention.slice(0, SHOWN).map((status) => (
              <CompactRow
                key={status.uuid}
                to={canWrite ? dataSecurityPath(status.uuid, 'quotes') : securityPath(status.uuid)}
                name={names.get(status.uuid) ?? ''}
                detail={quoteStatusText(t, status, locale)}
              />
            ))}
          </div>
        </div>
      )}
    </>
  );
}

export const quoteStatusWidget: WidgetDefinition = {
  icon: CloudAlert,
  group: 'prices',
  widths: [4, 6, 8, 12],
  defaultWidth: 6,
  options: [],
  placeholderClassName: 'min-h-[100px]',
  moreTo: settingsPath('quote-sources'),
  unscoped: 'all',
  useReport: () => useQuoteStatusQuery(),
  Content: QuoteStatusContent,
};
