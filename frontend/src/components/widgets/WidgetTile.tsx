import { useState } from 'react';
import { ArrowRight, RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ApiError } from '@/api/client';
import type { DashboardWidget, ReportingPeriod } from '@/api/types';
import { Button } from '@/components/ui/Button';
import { useNearViewport } from '@/hooks/useNearViewport';
import { cn } from '@/lib/cn';
import { resolvePeriod } from '@/lib/dashboards';
import { errorMessage, isPermanentError } from '@/lib/errors';
import { widgetDefinition } from './registry';
import { ScopeBadges } from './ScopeBadges';
import { ScopeProvider } from './ScopeProvider';
import { WidgetHeader } from './WidgetHeader';
import { WidgetMessage } from './WidgetMessage';
import { widgetTitle, type WidgetDefinition } from './widget';

interface WidgetTileProps {
  widget: DashboardWidget;
  /** Dates of the PP period codes the dashboards use. */
  periods: readonly ReportingPeriod[];
  /** The dashboard fixes a period or filter: the page with more follows the app, so there is no link to it. */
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
  // One stored over the API for a tile that knows no periods would only mislead.
  const scoped = definition?.unscoped ? { ...widget, period: null } : widget;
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
  const { Content } = definition;
  const moreTo = typeof definition.moreTo === 'function' ? definition.moreTo(widget.options) : definition.moreTo;
  const aside = widget.period || widget.filter ? (
    <ScopeBadges period={widget.period} filter={widget.filter} periods={periods} />
  ) : moreTo && !fixed ? (
    // A tile with a period or filter of its own has no such link either.
    <Button variant="ghost" size="iconSm" asChild className="-mr-2 shrink-0">
      <Link to={moreTo} aria-label={t('dashboards.more', { name: title })} title={t('dashboards.more', { name: title })}>
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </Link>
    </Button>
  ) : null;

  // Loaded figures stay on screen when only their refresh fails.
  if (report.isError && report.data === undefined) {
    const missing = report.error instanceof ApiError && report.error.problem?.code === 'filter-not-found';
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
