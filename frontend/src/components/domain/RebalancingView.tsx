import { useMemo, type ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { IS_DEMO_MODE } from '@/api/client';
import type { RebalancingCategory, RebalancingPosition, RebalancingReport } from '@/api/types';
import { AmountToInvest } from '@/components/domain/AmountToInvest';
import { OverAssignedNotice } from '@/components/domain/OverAssignedNotice';
import { CategoryTree } from '@/components/domain/TaxonomyTree';
import { PageSection } from '@/components/layout/Page';
import { Button } from '@/components/ui/Button';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { Notice } from '@/components/ui/Notice';
import { PagedList } from '@/components/ui/PagedList';
import { EmptyState, ListSkeleton, QueryState } from '@/components/ui/QueryState';
import { Switch } from '@/components/ui/Switch';
import { useOpenAccount, useOpenSecurity } from '@/hooks/useAppNavigation';
import { isBoolean, usePersistentState } from '@/hooks/usePersistentState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useCanWrite, usePrefetchSecurity, useRebalancingQuery } from '@/hooks/useQueries';
import { isFlat } from '@/lib/categoryTree';
import { formatCurrency, formatPercent, formatShares, type DisplayLocale } from '@/lib/format';
import { cn } from '@/lib/cn';
import { hasTargetWeights, isAmountToInvest, positionAction, unevenCategoryIds } from '@/lib/rebalancing';
import { accountPath, dataTaxonomyPath, securityPath } from '@/lib/routes';
import { shareCountText } from '@/lib/shareCount';

/** Target against actual weight of every category, and what to buy or sell to get there. Nothing is booked. */
export function RebalancingView({ taxonomyId }: { taxonomyId: string }) {
  const { selectedFileId, currency } = usePortfolio();
  // An amount is one of this file in this currency.
  const key = `folio.rebalancing.invest.${selectedFileId}.${currency}`;
  return <Rebalancing key={key} taxonomyId={taxonomyId} amountKey={key} />;
}

function Rebalancing({ taxonomyId, amountKey }: { taxonomyId: string; amountKey: string }) {
  const { t } = useTranslation();
  const [amount, setAmount] = usePersistentState(amountKey, 0, {
    storage: 'local',
    isValid: isAmountToInvest,
    removeWhen: (value) => value === 0,
  });
  const [includeNotHeld, setIncludeNotHeld] = usePersistentState('folio.rebalancing.includeNotHeld', false, { storage: 'local', isValid: isBoolean });
  const query = useRebalancingQuery(taxonomyId, amount, includeNotHeld);
  return (
    <QueryState
      query={query}
      loading={
        <PageSection>
          <ListSkeleton rows={6} className="p-3.5 md:p-5" />
        </PageSection>
      }
    >
      {(report) =>
        hasTargetWeights(report) ? (
          <>
            <TargetSection key={report.taxonomyId} report={report} />
            <PositionSection
              report={report}
              // The demo's figures are fixed.
              controls={
                !IS_DEMO_MODE && (
                  <>
                    <AmountToInvest value={amount} currency={report.currency} onChange={setAmount} />
                    <Switch
                      checked={includeNotHeld}
                      onCheckedChange={setIncludeNotHeld}
                      label={t('taxonomies.rebalancing.includeNotHeld')}
                      className="w-full max-w-md justify-between text-left text-sm"
                    />
                  </>
                )
              }
              refreshing={query.isPlaceholderData}
            />
          </>
        ) : (
          <PageSection>
            <NoTargets taxonomyId={report.taxonomyId} />
          </PageSection>
        )
      }
    </QueryState>
  );
}

function EditWeightsButton({ taxonomyId }: { taxonomyId: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <Button variant="secondary" size="sm" onClick={() => navigate(dataTaxonomyPath(taxonomyId))}>
      {t('taxonomies.rebalancing.editWeights')}
    </Button>
  );
}

export function NoTargets({ taxonomyId }: { taxonomyId: string }) {
  const { t } = useTranslation();
  const canWrite = useCanWrite();
  return (
    <EmptyState
      title={t('taxonomies.rebalancing.noTargets')}
      description={t('taxonomies.rebalancing.noTargetsHint')}
      action={canWrite && <EditWeightsButton taxonomyId={taxonomyId} />}
    />
  );
}

/** Figure columns of the category tree, by the width of its card; a narrow one has the weights under the name. */
const WEIGHT_COLUMN = 'hidden @[36rem]:block w-20 shrink-0 text-right tabular-nums';
const VALUE_COLUMN = 'hidden @[58rem]:block w-36 shrink-0 text-right tabular-nums text-fg-muted';
const CHANGE_COLUMN = 'shrink-0 @[36rem]:w-40 text-right tabular-nums whitespace-nowrap';

function TargetSection({ report }: { report: RebalancingReport }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  return (
    <PageSection
      title={t('taxonomies.rebalancing.title')}
      aside={t('taxonomies.rebalancing.assigned', { amount: formatCurrency(report.totalValue, report.currency, locale) })}
    >
      <TargetTree report={report} />
    </PageSection>
  );
}

/** Card content: target and actual weight of every category, with what keeps them from adding up. */
export function TargetTree({ report }: { report: RebalancingReport }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const canWrite = useCanWrite();
  const { currency } = report;
  const uneven = unevenCategoryIds(report.categories);
  const percent = (value: number | null) => formatPercent(value, locale, { isRatio: true, fractionDigits: 1 });

  const renderCategory = (cat: RebalancingCategory, depth: number) => {
    const target = percent(cat.targetWeight);
    const actual = percent(cat.actualWeight);
    return (
      <>
        <div className="flex-1 min-w-0 py-1.5">
          <div className="flex items-center gap-1.5">
            <span className={cn('truncate text-fg', depth === 0 && 'font-medium')}>{cat.name}</span>
            {!cat.weightsComplete && (
              <span title={t('taxonomies.rebalancing.subWeightsOff')} className="shrink-0 text-warning">
                <TriangleAlert className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="sr-only">{t('taxonomies.rebalancing.subWeightsOff')}</span>
              </span>
            )}
          </div>
          <div className="@[36rem]:hidden text-xs text-fg-muted tabular-nums truncate">
            {t('taxonomies.rebalancing.weightsLine', { target, actual })}
          </div>
        </div>
        <span className={WEIGHT_COLUMN}>{target}</span>
        <span className={WEIGHT_COLUMN}>{actual}</span>
        <span className={VALUE_COLUMN}>{formatCurrency(cat.targetValue, currency, locale)}</span>
        <span className={VALUE_COLUMN}>{formatCurrency(cat.actualValue, currency, locale)}</span>
        <span className={cn(CHANGE_COLUMN, 'font-medium text-fg')}>
          {formatCurrency(cat.change, currency, locale, { signed: true })}
        </span>
      </>
    );
  };

  return (
    <>
      {(!report.weightsComplete || uneven.length > 0) && (
        <Notice
          tone="warning"
          className="mx-3.5 mb-3 md:mx-5"
          actions={canWrite && <EditWeightsButton taxonomyId={report.taxonomyId} />}
        >
          {t(report.weightsComplete ? 'taxonomies.rebalancing.weightsOffBelow' : 'taxonomies.rebalancing.weightsOff')}
        </Notice>
      )}
      <OverAssignedNotice names={report.overAssigned} className="mx-3.5 mb-3 md:mx-5" />
      <div className="@container px-1.5 pb-2 md:px-3 [--tree-indent:0.625rem] md:[--tree-indent:1.25rem]">
        <div
          aria-hidden="true"
          className="flex items-center gap-2 pr-3 pb-1.5 text-xs font-medium text-fg-muted border-b border-border"
        >
          <span className={cn('flex-1 min-w-0 truncate', isFlat(report.categories) ? 'pl-2' : 'pl-8')}>{t('taxonomies.rebalancing.category')}</span>
          <span className={WEIGHT_COLUMN}>{t('taxonomies.rebalancing.target')}</span>
          <span className={WEIGHT_COLUMN}>{t('taxonomies.rebalancing.actual')}</span>
          <span className={VALUE_COLUMN}>{t('taxonomies.rebalancing.targetValue')}</span>
          <span className={VALUE_COLUMN}>{t('taxonomies.rebalancing.actualValue')}</span>
          <span className={CHANGE_COLUMN}>{t('taxonomies.rebalancing.difference')}</span>
        </div>
        {/* Open down to the categories the warning speaks of. */}
        <CategoryTree
          categories={report.categories}
          ariaLabel={report.taxonomyName}
          initiallyOpen={uneven}
          render={renderCategory}
        />
      </div>
      {report.unassignedValue !== 0 && (
        <p className="px-3.5 pb-3.5 md:px-5 text-xs text-fg-muted">
          {t('taxonomies.rebalancing.unassigned', { amount: formatCurrency(report.unassignedValue, currency, locale) })}
        </p>
      )}
    </>
  );
}

function actionText(position: RebalancingPosition, currency: string, locale: DisplayLocale, t: TFunction): string {
  const action = positionAction(position);
  const amount = `${position.exact ? '' : '≈ '}${formatCurrency(Math.abs(position.change ?? 0), currency, locale)}`;
  return t(`taxonomies.rebalancing.${action}`, { amount });
}

function PositionSection({ report, controls, refreshing }: { report: RebalancingReport; controls: ReactNode; refreshing: boolean }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const openSecurity = useOpenSecurity();
  const openAccount = useOpenAccount();
  const prefetchSecurity = usePrefetchSecurity();
  const { currency, positions } = report;

  const columns = useMemo<DataTableColumn<RebalancingPosition>[]>(
    () => [
      {
        id: 'name',
        header: t('taxonomies.rebalancing.position'),
        fill: true,
        cell: (p) => (
          <>
            <div className="font-medium text-fg truncate">{p.name}</div>
            <div className="text-xs text-fg-muted truncate">{p.categories.join(' · ')}</div>
          </>
        ),
      },
      {
        id: 'value',
        header: t('taxonomies.rebalancing.value'),
        align: 'right',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (p) => formatCurrency(p.value, currency, locale),
      },
      {
        id: 'shares',
        header: t('taxonomies.rebalancing.shares'),
        align: 'right',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (p) => (p.changeShares ? formatShares(Math.abs(p.changeShares), locale, 2) : '—'),
      },
      {
        id: 'amount',
        header: t('taxonomies.rebalancing.amount'),
        align: 'right',
        cellClassName: 'tabular-nums whitespace-nowrap',
        cell: (p) => (
          <>
            <div className={p.change ? 'font-semibold text-fg' : 'text-fg-muted'}>{actionText(p, currency, locale, t)}</div>
            {p.moreThanHeld && <div className="text-xs text-warning">{t('taxonomies.rebalancing.moreThanHeld')}</div>}
          </>
        ),
      },
    ],
    [t, locale, currency],
  );

  return (
    <PageSection detached title={t('taxonomies.rebalancing.trades')}>
      <div className="px-3.5 pb-3 md:px-5 text-xs text-fg-muted space-y-1">
        <p>{t('taxonomies.rebalancing.tradesHint')}</p>
        {positions.some((p) => p.ambiguous && p.change) && <p>{t('taxonomies.rebalancing.ambiguous')}</p>}
        {report.partlyAssigned && <p>{t('taxonomies.rebalancing.partlyAssigned')}</p>}
        {positions.some((p) => !p.exact) && <p>{t('taxonomies.rebalancing.inexact')}</p>}
      </div>
      {controls && <div className="space-y-2 px-3.5 pb-4 md:px-5">{controls}</div>}
      <div className={cn('transition-opacity duration-150', refreshing && 'opacity-60')}>
        <PagedList
          rows={positions}
          columns={columns}
          rowType="object"
          getRowKey={(p) => p.uuid}
          getRowHref={(p) => (p.kind === 'SECURITY' ? securityPath(p.uuid) : accountPath(p.uuid))}
          onRowClick={(p) => (p.kind === 'SECURITY' ? openSecurity(p.uuid) : openAccount(p.uuid))}
          prefetchRow={(p) => p.kind === 'SECURITY' && prefetchSecurity(p.uuid)}
          getRowAriaLabel={(p) =>
            [p.name, actionText(p, currency, locale, t), p.moreThanHeld && t('taxonomies.rebalancing.moreThanHeld')].filter(Boolean).join(' ')
          }
          emptyTitle={t('taxonomies.rebalancing.noPositions')}
          borderedTop
          renderMobileRow={(p) => ({
            main: (
              <>
                <div className="text-sm font-medium text-fg truncate">{p.name}</div>
                <div className="text-xs text-fg-muted truncate">{p.categories.join(' · ')}</div>
              </>
            ),
            aside: (
              <div className="tabular-nums whitespace-nowrap">
                <div className={cn('text-sm', p.change ? 'font-semibold text-fg' : 'text-fg-muted')}>
                  {actionText(p, currency, locale, t)}
                </div>
                {p.changeShares ? (
                  <div className="text-xs text-fg-muted">
                    {shareCountText(Math.abs(p.changeShares), t, locale, { maxDecimals: 2 })}
                  </div>
                ) : null}
                {p.moreThanHeld && <div className="text-xs text-warning">{t('taxonomies.rebalancing.moreThanHeld')}</div>}
              </div>
            ),
          })}
        />
      </div>
    </PageSection>
  );
}
