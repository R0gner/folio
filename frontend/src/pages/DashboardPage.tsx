import { useTranslation } from 'react-i18next';
import { Link, Navigate, useParams } from 'react-router-dom';
import type { Dashboard, ReportingPeriod } from '@/api/types';
import { TimeframeBar } from '@/components/domain/TimeframeBar';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/Button';
import { EmptyState, QueryState } from '@/components/ui/QueryState';
import { Skeleton } from '@/components/ui/Skeleton';
import { ScopeBadges } from '@/components/widgets/ScopeBadges';
import { ScopeProvider } from '@/components/widgets/ScopeProvider';
import { WidgetGrid } from '@/components/widgets/WidgetGrid';
import { WidgetMessage } from '@/components/widgets/WidgetMessage';
import { WidgetDashboardContext } from '@/components/widgets/widgetScope';
import { useEditActions } from '@/hooks/useEditActions';
import { usePageActions } from '@/hooks/usePageActions';
import { useCanWrite, useDashboardsQuery } from '@/hooks/useQueries';
import { resolvePeriod } from '@/lib/dashboards';
import { dataDashboardPath } from '@/lib/routes';

/** One of the user's dashboards. It only shows: everything is edited on a page of its own. */
export function DashboardPage() {
  const { id = '' } = useParams<{ id: string }>();
  const query = useDashboardsQuery();
  return (
    <QueryState query={query} errorClassName="p-3.5 md:p-0" loading={<Skeleton className="m-3.5 h-64 md:m-0" />}>
      {({ dashboards, periods }) => {
        const dashboard = dashboards.find((d) => d.id === id);
        // Deleted, or the other file has just been selected: dashboards belong to one file.
        if (!dashboard) return <Navigate to="/" replace />;
        return <DashboardView key={id} dashboard={dashboard} periods={periods} />;
      }}
    </QueryState>
  );
}

function DashboardView({ dashboard, periods }: { dashboard: Dashboard; periods: readonly ReportingPeriod[] }) {
  const { t } = useTranslation();
  usePageActions(useEditActions({ kind: 'dashboard', id: dashboard.id }));
  const canWrite = useCanWrite();
  const { name, period, filter, widgets } = dashboard;
  const resolved = period ? resolvePeriod(period, periods) : null;
  return (
    <WidgetDashboardContext.Provider value={dashboard.id}>
      <ScopeProvider period={resolved} filter={filter}>
        <Page>
          <PageHeader
            title={name}
            actions={
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <ScopeBadges period={period} filter={filter} periods={periods} />
                {!period && <TimeframeBar className="w-full md:w-auto" />}
              </div>
            }
          />
          {period && !resolved ? (
            <PageSection className="pt-5">
              <WidgetMessage>{t('dashboards.periodMissing')}</WidgetMessage>
            </PageSection>
          ) : widgets.length === 0 ? (
            <PageSection>
              <EmptyState
                title={t('dashboards.noWidgets')}
                action={
                  canWrite && (
                    <Button variant="secondary" asChild>
                      <Link to={dataDashboardPath(dashboard.id)} state={{ fromDashboard: true }}>{t('dashboards.edit')}</Link>
                    </Button>
                  )
                }
              />
            </PageSection>
          ) : (
            <WidgetGrid widgets={widgets} periods={periods} fixed={Boolean(period || filter)} />
          )}
        </Page>
      </ScopeProvider>
    </WidgetDashboardContext.Provider>
  );
}
