import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { Dashboard, DashboardsResponse } from '@/api/types';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { EditorPane } from '@/components/maintenance/MaskLayout';
import { ChoiceList } from '@/components/ui/ChoiceList';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { FabSpacer, PrimaryAction } from '@/components/ui/Fab';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Notice } from '@/components/ui/Notice';
import { MutationError, QueryState } from '@/components/ui/QueryState';
import { ReorderList } from '@/components/ui/ReorderList';
import { useDraft } from '@/hooks/useDraft';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useDashboardsQuery, useSaveDashboardsMutation, useWriteLockReason } from '@/hooks/useQueries';
import {
  DASHBOARD_TEMPLATES,
  MAX_DASHBOARD_NAME,
  freeName,
  templateWidgets,
  type DashboardTemplate,
} from '@/lib/dashboards';
import { dashboardPath, dataDashboardPath, newDashboardPath } from '@/lib/routes';

/** All dashboards of the file: their order in the navigation, and the way to edit one. */
export function DataDashboardsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const query = useDashboardsQuery();
  const writeLock = useWriteLockReason();
  const create = () => navigate(newDashboardPath());
  return (
    <Page>
      <PageHeader
        title={t('dashboards.title')}
        actionsLayout="inline"
        actionsHiddenOnMobile
        actions={<PrimaryAction label={t('dashboards.new')} onClick={create} disabled={Boolean(writeLock)} title={writeLock} />}
      />
      {writeLock && (
        <div className="px-3.5 pt-3 md:p-0">
          <Notice tone="warning">{writeLock}</Notice>
        </div>
      )}
      <PageSection>
        <QueryState
          query={query}
          isEmpty={(data) => data.dashboards.length === 0}
          emptyTitle={t('dashboards.none')}
          emptyDescription={t('dashboards.noneHint')}
        >
          {(data) => <DashboardOrder data={data} locked={Boolean(writeLock)} onReload={() => void query.refetch()} />}
        </QueryState>
      </PageSection>
      <FabSpacer />
    </Page>
  );
}

function DashboardOrder({ data, locked, onReload }: { data: DashboardsResponse; locked: boolean; onReload: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const save = useSaveDashboardsMutation();
  const { dashboards, version } = data;
  // The new order shows at once; a failed save puts the stored one back.
  const [moved, setMoved] = useState<string[] | null>(null);
  const byId = useMemo(() => new Map(dashboards.map((d) => [d.id, d])), [dashboards]);
  const ids = moved ?? dashboards.map((d) => d.id);
  const nameOf = (id: string) => byId.get(id)?.name ?? '';

  const reorder = (next: string[]) => {
    // One save at a time: a second one would still carry the version of the first.
    if (locked || save.isPending) return;
    setMoved(next);
    save.mutate(
      { dashboards: next.map((id) => byId.get(id)).filter((d) => d !== undefined), version },
      { onSettled: () => setMoved(null) },
    );
  };

  return (
    <div className="space-y-3 p-3.5 md:p-5">
      <p className="text-xs text-fg-muted">{t('dashboards.orderHint')}</p>
      <ReorderList
        ids={ids}
        onReorder={reorder}
        label={t('dashboards.title')}
        itemLabel={nameOf}
        onSelect={(id) => navigate(dataDashboardPath(id))}
      />
      <MutationError
        mutation={save}
        onReload={() => {
          save.reset();
          onReload();
        }}
      />
    </div>
  );
}

interface NewValues {
  /** Null = the suggested name of the template. */
  name: string | null;
  /** A template, or `copy:<id>` of an existing dashboard. */
  source: string;
}

const COPY = 'copy:';

export function NewDashboardPage() {
  const query = useDashboardsQuery();
  return (
    <Page>
      <QueryState query={query}>{(data) => <NewDashboard data={data} onReload={() => void query.refetch()} />}</QueryState>
    </Page>
  );
}

function NewDashboard({ data, onReload }: { data: DashboardsResponse; onReload: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { selectedFileId } = usePortfolio();
  const [params] = useSearchParams();
  const save = useSaveDashboardsMutation();
  const { dashboards, version } = data;
  const from = dashboards.find((d) => d.id === params.get('from'));
  const stored = useMemo<NewValues>(() => ({ name: null, source: from ? COPY + from.id : 'overview' }), [from]);
  const draft = useDraft<NewValues>(`folio.draft.${selectedFileId}.dashboard.new`, stored);

  const copied = dashboards.find((d) => COPY + d.id === draft.values.source);
  const template = DASHBOARD_TEMPLATES.find((x) => x === draft.values.source) ?? 'overview';
  const suggested = freeName(
    copied ? copied.name : t(`dashboards.templates.${template}.name`),
    dashboards.map((d) => d.name),
  );
  const name = draft.values.name ?? suggested;

  const create = () => {
    const widgets = copied ? copied.widgets : templateWidgets(template);
    const created = { name: name.trim(), period: copied?.period ?? null, filter: copied?.filter ?? null, widgets };
    save.mutate(
      { dashboards: [...dashboards, created], version },
      {
        onSuccess: (res) => {
          draft.reset();
          navigate(dashboardPath(res.dashboards[res.dashboards.length - 1].id), { replace: true });
        },
      },
    );
  };

  return (
    <EditorPane
      formId="dashboard-new"
      variant="detail"
      title={t('dashboards.new')}
      onSubmit={create}
      dirty={draft.dirty}
      isNew
      saving={save.isPending}
      onDiscard={() => {
        draft.reset();
        navigate(-1);
      }}
      mutation={save}
      onReload={() => {
        save.reset();
        onReload();
      }}
      canSave={Boolean(name.trim())}
    >
      <NameField value={name} onChange={(value) => draft.set('name', value)} />
      <ChoiceList
        label={t('dashboards.template')}
        value={copied ? draft.values.source : template}
        onValueChange={(source) => draft.set('source', source)}
        options={[
          ...DASHBOARD_TEMPLATES.map((value: DashboardTemplate) => ({
            value: value as string,
            label: t(`dashboards.templates.${value}.name`),
            description: t(`dashboards.templates.${value}.description`),
          })),
          ...dashboards.map((d) => ({
            value: COPY + d.id,
            label: t('dashboards.copyOf', { name: d.name }),
            description: t('dashboards.widgetCount', { count: d.widgets.length }),
          })),
        ]}
      />
    </EditorPane>
  );
}

function NameField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const { t } = useTranslation();
  return (
    <FormField label={t('dashboards.name')} error={value.trim() ? null : t('dashboards.nameRequired')}>
      {(field) => (
        <Input {...field} value={value} maxLength={MAX_DASHBOARD_NAME} autoComplete="off" onChange={(e) => onChange(e.target.value)} />
      )}
    </FormField>
  );
}

export function EditDashboardPage() {
  const { id = '' } = useParams<{ id: string }>();
  const query = useDashboardsQuery();
  return (
    <Page>
      <QueryState query={query}>
        {(data) => {
          const dashboard = data.dashboards.find((d) => d.id === id);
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

function EditDashboard({ data, dashboard, onReload }: { data: DashboardsResponse; dashboard: Dashboard; onReload: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { selectedFileId } = usePortfolio();
  const save = useSaveDashboardsMutation();
  const remove = useSaveDashboardsMutation();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const stored = useMemo(() => ({ name: dashboard.name }), [dashboard.name]);
  const draft = useDraft(`folio.draft.${selectedFileId}.dashboard.${dashboard.id}`, stored);
  const { dashboards, version } = data;
  const name = draft.values.name.trim();

  return (
    <>
      <EditorPane
        formId="dashboard-edit"
        variant="detail"
        title={dashboard.name}
        onSubmit={() =>
          save.mutate(
            { dashboards: dashboards.map((d) => (d === dashboard ? { ...d, name } : d)), version },
            {
              onSuccess: () => {
                draft.reset();
                navigate(dashboardPath(dashboard.id));
              },
            },
          )
        }
        dirty={draft.dirty}
        isNew={false}
        saving={save.isPending}
        onDiscard={() => {
          draft.reset();
          save.reset();
        }}
        onDelete={() => setConfirmDelete(true)}
        mutation={save}
        onReload={() => {
          save.reset();
          onReload();
        }}
        canSave={Boolean(name)}
      >
        <NameField value={draft.values.name} onChange={(value) => draft.set('name', value)} />
      </EditorPane>
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={(open) => {
          setConfirmDelete(open);
          if (!open) remove.reset();
        }}
        title={t('dashboards.deleteTitle')}
        description={t('dashboards.deleteText', { name: dashboard.name })}
        confirmLabel={t('data.delete')}
        tone="danger"
        busy={remove.isPending}
        error={remove.error}
        onConfirm={() =>
          remove.mutate(
            { dashboards: dashboards.filter((d) => d !== dashboard), version },
            {
              onSuccess: () => {
                draft.reset();
                navigate(dataDashboardPath(), { replace: true });
              },
            },
          )
        }
      />
    </>
  );
}
