import { useCallback, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import { ChevronRight, Plus, Settings2, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import type { Dashboard, DashboardsResponse, DashboardWidget } from '@/api/types';
import { Page } from '@/components/layout/Page';
import { EditorPane, MaskFooter, MaskFrame } from '@/components/maintenance/MaskLayout';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Notice } from '@/components/ui/Notice';
import { EmptyState, QueryState } from '@/components/ui/QueryState';
import { Snackbar } from '@/components/ui/Snackbar';
import { DashboardNameField } from '@/components/widgets/DashboardNameField';
import { widgetDefinition } from '@/components/widgets/registry';
import { ScopeFields } from '@/components/widgets/ScopeFields';
import { TileArrangement } from '@/components/widgets/TileArrangement';
import { TileSettings } from '@/components/widgets/TileSettings';
import { TileTypeList } from '@/components/widgets/TileTypeList';
import { widgetTitle, type WidgetOptions } from '@/components/widgets/widget';
import { useDraft } from '@/hooks/useDraft';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useDashboardsQuery, useSaveDashboardsMutation, useWriteLockReason } from '@/hooks/useQueries';
import { useReportUnsavedEdits } from '@/hooks/useUnsavedEdits';
import { FROM_DESKTOP } from '@/lib/breakpoints';
import { cn } from '@/lib/cn';
import { MAX_WIDGETS, newWidget } from '@/lib/dashboards';
import { moveItem } from '@/lib/reorder';
import { periodCodeLabel } from '@/lib/reportingPeriods';
import { dashboardPath, dataDashboardPath, type DashboardEditLevel } from '@/lib/routes';

/** Arranging and setting up a dashboard. The dashboard itself only shows; nothing changes there before Save. */
export function EditDashboardPage() {
  const { id = '' } = useParams<{ id: string }>();
  const query = useDashboardsQuery();
  // Deleted elsewhere while it is open here: unsaved work on it stays.
  const [last, setLast] = useState<Dashboard>();
  const stored = query.data?.dashboards.find((d) => d.id === id);
  if (stored && stored !== last) setLast(stored);
  return (
    <Page>
      <QueryState query={query}>
        {(data) => {
          const dashboard = stored ?? (last?.id === id ? last : undefined);
          return dashboard ? (
            <EditDashboard key={id} data={data} dashboard={dashboard} onReload={() => void query.refetch()} />
          ) : (
            <Navigate to={dataDashboardPath()} replace />
          );
        }}
      </QueryState>
    </Page>
  );
}

/** What is open below the arrangement, from the rest of the URL (`settings`, `add`, `tile/<id>`). */
function parseLevel(rest: string | undefined): DashboardEditLevel | null {
  if (rest === 'settings' || rest === 'add') return rest;
  return rest?.startsWith('tile/') ? { tile: rest.slice('tile/'.length) } : null;
}

type Values = Pick<Dashboard, 'name' | 'period' | 'filter' | 'widgets'>;

function EditDashboard({ data, dashboard, onReload }: { data: DashboardsResponse; dashboard: Dashboard; onReload: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { selectedFileId, reportingPeriods } = usePortfolio();
  const wide = useMediaQuery(FROM_DESKTOP);
  const writeLock = useWriteLockReason();
  const level = parseLevel(useParams()['*']);
  const save = useSaveDashboardsMutation();
  const remove = useSaveDashboardsMutation();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [removed, setRemoved] = useState<{ widget: DashboardWidget; index: number } | null>(null);
  const forgetRemoved = useCallback(() => setRemoved(null), []);

  const stored = useMemo<Values>(() => {
    const { name, period, filter, widgets } = dashboard;
    return { name, period, filter, widgets };
  }, [dashboard]);
  const draft = useDraft<Values>(`folio.draft.${selectedFileId}.dashboard.${dashboard.id}`, stored);
  useReportUnsavedEdits(draft.dirty);
  const { dashboards, version } = data;
  const deleted = !dashboards.some((d) => d.id === dashboard.id);
  const { name, period, filter, widgets } = draft.values;
  const setWidgets = (next: DashboardWidget[]) => draft.set('widgets', next);
  // The file's periods, and those in use that are no longer among them.
  const periods = useMemo(
    () => [...reportingPeriods, ...data.periods.filter((p) => !reportingPeriods.some((r) => r.code === p.code))],
    [reportingPeriods, data.periods],
  );

  // Wide screens: the panel beside the arrangement changes, so Back still leaves the page. Below: a level is
  // a page to come back from.
  const state = location.state as { below?: boolean; fromDashboard?: boolean } | null;
  const open = (next: DashboardEditLevel | undefined, replace = wide) =>
    navigate(dataDashboardPath(dashboard.id, next), { replace, state: replace ? state : { below: true } });
  const close = () => (state?.below ? navigate(-1) : open(undefined, true));
  // A level that became a page without being opened as one (the window got narrower, a tablet was turned, a link led
  // here) gets the arrangement below it, so Back leads there and not out of the editor.
  const rootless = Boolean(level) && !wide && !state?.below;
  useEffect(() => {
    if (!rootless) return;
    const here = location.pathname;
    navigate(dataDashboardPath(dashboard.id), { replace: true, state });
    navigate(here, { state: { below: true } });
  }, [rootless, navigate, location.pathname, dashboard.id, state]);

  const index = level && typeof level === 'object' ? widgets.findIndex((w) => w.id === level.tile) : -1;
  const tile = index >= 0 ? widgets[index] : undefined;
  const titleOf = (widget: DashboardWidget) => widgetTitle(widget, widgetDefinition(widget.type), t);
  // A tile that is gone (removed, discarded, an old link) leaves its settings.
  const lost = Boolean(level && typeof level === 'object' && !tile);

  const add = (type: string, options?: WidgetOptions) => {
    const definition = widgetDefinition(type);
    if (!definition) return;
    const widget = newWidget(type, definition.defaultWidth, options);
    setWidgets([...widgets, widget]);
    open({ tile: widget.id }, true);
  };
  const removeTile = (at: number) => {
    setRemoved({ widget: widgets[at], index: at });
    setWidgets(widgets.filter((_, i) => i !== at));
    close();
  };
  const undoRemove = () => {
    if (!removed) return;
    setWidgets([...widgets.slice(0, removed.index), removed.widget, ...widgets.slice(removed.index)]);
    setRemoved(null);
  };

  const full = widgets.length >= MAX_WIDGETS;
  const summary = [
    name.trim(),
    period || filter
      ? [period && periodCodeLabel(period, periods, t), filter && t('dashboards.ownFilter')].filter(Boolean).join(' · ')
      : t('dashboards.followsApp'),
  ].filter(Boolean).join(' · ');

  const panel = tile ? (
    <TileSettings
      key={tile.id}
      widget={tile}
      onChange={(patch) => setWidgets(widgets.map((w) => (w === tile ? { ...w, ...patch } : w)))}
      index={index}
      count={widgets.length}
      onMove={(to) => setWidgets(moveItem(widgets, index, to))}
      periods={periods}
      dashboard={{ period, filter }}
    />
  ) : level === 'add' ? (
    <TileTypeList onAdd={add} />
  ) : (
    <div className="space-y-4">
      <DashboardNameField value={name} onChange={(value) => draft.set('name', value)} />
      <ScopeFields
        period={period}
        filter={filter}
        periods={periods}
        followPeriod={t('dashboards.followsPeriodBar')}
        followFilter={t('dashboards.followsFilters')}
        onChange={(patch) => {
          if (patch.period !== undefined) draft.set('period', patch.period);
          if (patch.filter !== undefined) draft.set('filter', patch.filter);
        }}
      />
      <p className="text-xs text-fg-muted">{t('dashboards.scopeHint')}</p>
    </div>
  );
  const panelTitle = tile ? titleOf(tile) : t(level === 'add' ? 'dashboards.addTile' : 'dashboards.settings');

  const snackbar = (
    <Snackbar
      message={removed ? t('dashboards.tileRemoved', { name: titleOf(removed.widget) }) : null}
      actionLabel={t('common.undo')}
      onAction={undoRemove}
      onTimeout={forgetRemoved}
      aboveBar
    />
  );

  if (deleted && !draft.dirty && save.isIdle) return <Navigate to={dataDashboardPath()} replace />;
  if (lost) return <Navigate to={dataDashboardPath(dashboard.id)} replace state={state} />;

  if (level && !wide) {
    return (
      <>
        <LevelPage
          key={tile?.id ?? String(level)}
          title={panelTitle}
          onDone={close}
          onRemove={tile && (() => removeTile(index))}
          bar={level !== 'add'}
          writeLock={writeLock}
        >
          {panel}
        </LevelPage>
        {snackbar}
      </>
    );
  }

  const addButton = (
    <Button variant="secondary" onClick={() => open('add')} disabled={full} aria-current={level === 'add' || undefined}>
      <Plus className="h-4 w-4" aria-hidden="true" />
      {t('dashboards.addTile')}
    </Button>
  );

  return (
    <>
      <EditorPane
        formId="dashboard-edit"
        variant="detail"
        wide
        title={dashboard.name}
        onSubmit={() => {
          const edited = { ...dashboard, ...draft.values, name: name.trim() };
          draft.save(
            save,
            { dashboards: deleted ? [...dashboards, edited] : dashboards.map((d) => (d === dashboard ? edited : d)), version },
            {
              onSuccess: () => {
                if (state?.fromDashboard) navigate(-1);
                else navigate(dashboardPath(dashboard.id), { replace: true });
              },
            },
          );
        }}
        draft={draft}
        dirty={draft.dirty}
        isNew={false}
        saving={save.isPending}
        onDiscard={() => {
          draft.reset();
          save.reset();
          setRemoved(null);
        }}
        onDelete={deleted ? undefined : () => setConfirmDelete(true)}
        mutation={save}
        onReload={() => {
          save.reset();
          onReload();
        }}
        blocked={name.trim() ? undefined : t('dashboards.nameRequired')}
      >
        {deleted && <Notice tone="warning">{t('dashboards.deletedElsewhere')}</Notice>}
        <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-5 xl:grid-cols-[minmax(0,1fr)_25rem]">
          <div className="min-w-0 space-y-3">
            <button
              type="button"
              aria-current={(wide && !level) || undefined}
              onClick={() => open(wide ? undefined : 'settings')}
              className={cn(
                'flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-left hover:border-border-strong focus:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                wide && !level ? 'border-accent bg-accent/8' : 'border-border',
              )}
            >
              <Settings2 className="h-4 w-4 shrink-0 text-fg-muted" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-fg">{t('dashboards.settings')}</span>
                <span className="block truncate text-xs text-fg-muted">{summary}</span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-fg-subtle" aria-hidden="true" />
            </button>
            {widgets.length === 0 ? (
              <EmptyState title={t('dashboards.noWidgets')} description={t('dashboards.noWidgetsHint')} action={addButton} />
            ) : (
              <>
                <p className="text-xs text-fg-muted">{t('dashboards.arrangeHint')}</p>
                <TileArrangement
                  widgets={widgets}
                  periods={periods}
                  selected={tile?.id}
                  onSelect={(next) => open({ tile: next })}
                  onReorder={setWidgets}
                />
                {addButton}
                {full && <p className="text-xs text-fg-muted">{t('dashboards.full', { count: MAX_WIDGETS })}</p>}
              </>
            )}
          </div>
          {wide && (
            <aside
              aria-label={panelTitle}
              className="sticky top-[4.5rem] max-h-[calc(100dvh-9.5rem)] self-start overflow-y-auto border-l border-border pl-5 pr-1 pb-1"
            >
              <div className="mb-3 flex min-h-8 items-center justify-between gap-2">
                <h2 className="truncate text-sm font-semibold text-fg">{panelTitle}</h2>
                {tile && (
                  <Button
                    variant="ghost"
                    size="iconSm"
                    onClick={() => removeTile(index)}
                    aria-label={t('dashboards.removeTile')}
                    title={t('dashboards.removeTile')}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </Button>
                )}
              </div>
              {panel}
            </aside>
          )}
        </div>
      </EditorPane>
      {snackbar}
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={(next) => {
          setConfirmDelete(next);
          if (!next) remove.reset();
        }}
        title={t('dashboards.deleteTitle')}
        description={t('dashboards.deleteText', { name: dashboard.name })}
        confirmLabel={t('data.delete')}
        tone="danger"
        busy={remove.isPending}
        error={remove.error}
        onConfirm={() =>
          draft.save(
            remove,
            { dashboards: dashboards.filter((d) => d !== dashboard), version },
            {
              onSuccess: () => {
                navigate(dataDashboardPath(), { replace: true });
              },
            },
          )
        }
      />
    </>
  );
}

/** Phones and portrait tablets: one level of the edit page. It changes the draft; saving happens on the arrangement. */
function LevelPage({
  title,
  onDone,
  onRemove,
  bar,
  writeLock,
  children,
}: {
  title: string;
  onDone: () => void;
  onRemove?: () => void;
  bar: boolean;
  writeLock?: string;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  // Adding a tile replaces the level, which keeps the scroll position of the list before it.
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);
  useEffect(() => {
    (document.activeElement as HTMLElement | null)?.blur();
  }, []);
  return (
    <MaskFrame variant="detail" title={title}>
      <fieldset disabled={Boolean(writeLock)} className="m-0 min-w-0 space-y-4 border-0 px-3.5 py-4 md:px-5">
        {writeLock && <Notice tone="warning">{writeLock}</Notice>}
        {children}
      </fieldset>
      {bar && (
        <MaskFooter
          aside={
            onRemove &&
            !writeLock && (
              <Button variant="danger" onClick={onRemove}>
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                {t('dashboards.removeTile')}
              </Button>
            )
          }
        >
          <Button onClick={onDone}>{t('dashboards.done')}</Button>
        </MaskFooter>
      )}
    </MaskFrame>
  );
}
