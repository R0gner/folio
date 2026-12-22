import { useState } from 'react';
import { ArrowRight, RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ApiError } from '@/api/client';
import type { DashboardWidget, ReportingPeriod } from '@/api/types';
import { FigureInfo } from '@/components/domain/FigureInfo';
import { Button } from '@/components/ui/Button';
import { useNearViewport } from '@/hooks/useNearViewport';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { cn } from '@/lib/cn';
import { resolvePeriod } from '@/lib/dashboards';
import { errorMessage, isPermanentError } from '@/lib/errors';
import { withScope } from '@/lib/tileLink';
import { widgetDefinition } from './registry';
import { ScopeBadges } from './ScopeBadges';
import { ScopeProvider } from './ScopeProvider';
import { WidgetHeader } from './WidgetHeader';
import { WidgetMessage } from './WidgetMessage';
import { unscopedBy, widgetTitle, type WidgetDefinition } from './widget';

interface WidgetTileProps {
  widget: DashboardWidget;
  /** Dates of the PP period codes the dashboards use. */
  periods: readonly ReportingPeriod[];
  /** The dashboard fixes a period or filter: the link to the page with more hands them over, as for a tile's own. */
  fixed?: boolean;
  className?: string;
}

const CARD = 'flex min-w-0 flex-col overflow-hidden bg-surface text-fg md:rounded-xl md:border md:border-border';

/**
 * One tile of a dashboard. It loads once it is near the screen, applies the period and filter it fixes, and
 * shows its own error, so a tile that fails never takes the others with it.
 */
export function WidgetTile({ widget, periods, fixed = false, className }: WidgetTileProps) {
  const { t } = useTranslation();
  const [element, setElement] = useState<HTMLElement | null>(null);
  const near = useNearViewport(element);
  const definition = widgetDefinition(widget.type);
  // One stored for a tile that offers none would only mislead.
  const scoped = definition && unscopedBy(definition, widget.options) ? { ...widget, period: null } : widget;
  const title = widgetTitle(widget, definition, t);
  const period = scoped.period ? resolvePeriod(scoped.period, periods) : null;

  return (
    <section ref={setElement} aria-label={title} data-widget={widget.type} className={cn(CARD, className, definition?.bare && 'rounded-none border-0 bg-transparent md:rounded-none md:border-0')}>
      {!definition ? (
        <>
          <WidgetHeader title={title} />
          <WidgetMessage action={null}>{t('dashboards.unknownWidget')}</WidgetMessage>
        </>
      ) : scoped.period && !period ? (
        <>
          <WidgetHeader title={title} />
          <WidgetMessage>{t('dashboards.periodMissing')}</WidgetMessage>
        </>
      ) : near ? (
        <ScopeProvider period={period} filter={widget.filter}>
          <WidgetBody key={widget.type} definition={definition} widget={scoped} title={title} periods={periods} fixed={fixed} />
        </ScopeProvider>
      ) : (
        <div aria-hidden="true" className={definition.placeholderClassName} />
      )}
    </section>
  );
}

const useNoLink = () => null;

function WidgetBody({
  definition,
  widget,
  title,
  periods,
  fixed,
}: {
  definition: WidgetDefinition;
  widget: DashboardWidget;
  title: string;
  periods: readonly ReportingPeriod[];
  fixed: boolean;
}) {
  const { t } = useTranslation();
  const report = definition.useReport(widget.options);
  const { Content, moreTo, useMoreTo = useNoLink } = definition;
  const linked = useMoreTo(widget.options);
  // Inside the `ScopeProvider`: what the tile shows, not what the app is set to.
  const { timeframe, filter } = usePortfolio();
  const path = moreTo ?? linked;
  const unscoped = unscopedBy(definition, widget.options);
  const own = Boolean(widget.period || widget.filter);
  const more =
    path && (own || fixed) && unscoped !== 'all'
      ? withScope(path, { timeframe: unscoped === 'period' ? undefined : timeframe, filter })
      : path;
  const missing = report.error instanceof ApiError && report.error.problem?.code === 'filter-not-found';
  const figures = definition.figures?.(widget.options) ?? [];
  const aside = (own || more || figures.length > 0) && (
    <div className="flex shrink-0 items-center gap-1">
      <FigureInfo figures={figures} ofSecurity={definition.ofSecurity} hitArea="start" className="mr-1 last:mr-0" />
      <ScopeBadges period={widget.period} filter={widget.filter} periods={periods} />
      {more && !missing && (
        <Button variant="ghost" size="iconSm" asChild className="-mr-2 shrink-0">
          <Link to={more} aria-label={t('dashboards.more', { name: title })} title={t('dashboards.more', { name: title })}>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </Button>
      )}
    </div>
  );

  // Loaded figures stay on screen when only their refresh fails.
  if (report.isError && report.data === undefined) {
    return (
      <>
        <WidgetHeader title={title} aside={aside} />
        <WidgetMessage
          action={
            missing ? undefined : isPermanentError(report.error) ? null : (
              <Button variant="secondary" size="sm" onClick={() => void report.refetch()}>
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                {t('common.retry')}
              </Button>
            )
          }
        >
          {missing ? t('dashboards.filterMissing') : errorMessage(report.error)}
        </WidgetMessage>
      </>
    );
  }
  return <Content id={widget.id} options={widget.options} title={title} named={Boolean(widget.title)} aside={aside} />;
}
