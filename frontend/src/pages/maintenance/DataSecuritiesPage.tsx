import { useCallback, useId, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { CalendarClock, CandlestickChart, FileText, FlaskConical, PieChart, Plus, RefreshCw, Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { IS_DEMO_MODE } from '@/api/client';
import type {
  HistoryDifference,
  InstrumentMetadata,
  PricePoint,
  SecurityEventInfo,
  SecurityPriceFigures,
  SecurityQuoteStatus,
  WriteWarning,
} from '@/api/types';
import { AttributeFields } from '@/components/maintenance/AttributeFields';
import { ClassificationTab } from '@/components/maintenance/ClassificationTab';
import { FeedSettingsFields, FeedTestNotices } from '@/components/maintenance/FeedSettingsFields';
import { FindSourceStep } from '@/components/maintenance/FindSourceStep';
import { MaskList, MaskRow } from '@/components/maintenance/MaskList';
import { EditorPane, FieldRow, MaskFrame, MaskLayout, NoteField, NumberField } from '@/components/maintenance/MaskLayout';
import { SecurityOfferStep } from '@/components/maintenance/SecurityOfferStep';
import { SecuritySearchStep } from '@/components/maintenance/SecuritySearchStep';
import { WatchlistField } from '@/components/maintenance/WatchlistField';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ColumnsEditor } from '@/components/ui/ColumnsEditor';
import { ConfigurableList, type ColumnDef, type FixedColumn } from '@/components/ui/ConfigurableList';
import { SELECTED_ROW } from '@/components/ui/DataTable';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Disclosure } from '@/components/ui/Disclosure';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { FilterGroup, ListHeader } from '@/components/ui/ListHeader';
import { Notice } from '@/components/ui/Notice';
import { PagedList } from '@/components/ui/PagedList';
import { PageTabs, TabPanel } from '@/components/ui/PageTabs';
import { ListSkeleton, MutationError, QueryState } from '@/components/ui/QueryState';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';
import { Snackbar } from '@/components/ui/Snackbar';
import { Switch } from '@/components/ui/Switch';
import { FabSpacer, PrimaryAction } from '@/components/ui/Fab';
import { useAttributeDraft } from '@/hooks/useAttributeDraft';
import { useColumnChoice } from '@/components/ui/useColumnChoice';
import { useCsvExportAction } from '@/hooks/useCsvExportAction';
import { useDraft } from '@/hooks/useDraft';
import { joinGuards } from '@/hooks/useGuardedSave';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useNewSecurity, useOpenNewSecurity, type NewSecurity } from '@/hooks/useNewSecurity';
import { usePageActions } from '@/hooks/usePageActions';
import { isBoolean, isString, usePersistentState } from '@/hooks/usePersistentState';
import { useLiveSecurity } from '@/hooks/useLive';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { usePriceColumns } from '@/components/domain/usePriceColumns';
import {
  useCanWrite,
  useDataChangesMutation,
  useStoredInstrumentQuery,
  useInstrumentsQuery,
  useQuoteFeedsQuery,
  useQuoteSourcesQuery,
  useQuoteStatusQuery,
  useSecurityPricesQuery,
  useTestQuoteFeedMutation,
  useWriteLockReason,
} from '@/hooks/useQueries';
import { formatNumberInput, parseNumber } from '@/lib/bookingForm';
import { numberProblem } from '@/lib/numberInput';
import { BELOW_TABLET, FROM_DESKTOP, matchesMedia } from '@/lib/breakpoints';
import { cn } from '@/lib/cn';
import { currencyOptions } from '@/lib/currencies';
import { asIsoDate } from '@/lib/dates';
import { changedProperties, missingSetting, settingLabel, settingsFor, withProperty, type FeedProperties } from '@/lib/feedSettings';
import { warningMessage } from '@/lib/errors';
import { feedName } from '@/lib/feedName';
import { splitRatio } from '@/lib/splitRatio';
import { formatDate, formatPrice, type DisplayLocale } from '@/lib/format';
import { isPriceColumn } from '@/lib/priceRange';
import { feedDraftKey, withWatchlist, type SecurityPrefill } from '@/lib/securitySearch';
import { ATTENTION_FILTER_KEY, quoteStatusText } from '@/lib/quoteStatus';
import { SECURITY_EDIT_TABS, dataSecurityPath, findSourcePath, settingsPath, type SecurityEditTab } from '@/lib/routes';

/** Select value for "latest quote from the historical feed" (PP stores an empty latest feed). */
const SAME_FEED = '__same';
const MANUAL = 'MANUAL';
/** Portfolio Report was shut down: only securities that still have it show it. */
const DISCONTINUED_FEED = 'PORTFOLIO-REPORT';

const byName = (a: InstrumentMetadata, b: InstrumentMetadata) =>
  Number(a.retired) - Number(b.retired) || a.name.localeCompare(b.name);

/**
 * Securities management: every security of the file with its master data, quote feeds, prices and events.
 * There is no view of all securities elsewhere (holdings show positions only), so this mask has its own
 * sidebar entry. List on the left, the editor of the selected security on the right from 1024 px. `create`
 * shows a step of "New security" there instead: the online search, one hit, or the empty form. `findSource`
 * shows the search for a quote source of the selected security.
 */
export function DataSecuritiesPage({ create, findSource }: { create?: 'search' | 'hit' | 'manual'; findSource?: boolean }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { target, key = '' } = useParams<{ target: string; key: string }>();
  const [params] = useSearchParams();
  const tabParam = params.get('tab');
  const tab: SecurityEditTab = SECURITY_EDIT_TABS.includes(tabParam as SecurityEditTab) ? (tabParam as SecurityEditTab) : 'master';
  const instrumentsQuery = useInstrumentsQuery();
  const writeLock = useWriteLockReason();
  const isSplit = useMediaQuery(FROM_DESKTOP);
  const openNew = useOpenNewSecurity();
  const flow = useNewSecurity();
  const exportAction = useCsvExportAction({ kind: 'securities', includeRetired: true });
  const listAlone = !target && !create;
  const columnDefs = useSecurityColumns();
  const columns = useColumnChoice('folio.data.securities.columns', columnDefs, NO_COLUMNS);
  const columnsAction = columns.action;
  const pageActions = useMemo(
    () => [...(listAlone ? [columnsAction] : []), ...(exportAction ? [exportAction] : [])],
    [exportAction, listAlone, columnsAction],
  );
  usePageActions(pageActions);
  // Desktop split view replaces history on row selection so Back leaves the mask in one click;
  // where the list stood alone (below lg, or with columns), opening the first item pushes so Back returns to it.
  const open = (next: string, nextTab?: SecurityEditTab) =>
    navigate(dataSecurityPath(next, nextTab), { replace: Boolean(target) || (isSplit && columns.ids.length === 0) });

  return (
    <Page>
      <QueryState query={instrumentsQuery} loading={<ListSkeleton className="p-3.5" />}>
        {(data) => (
          <MaskLayout
            header={
              <PageHeader
                title={t('data.securities.title')}
                actionsLayout="inline"
                actionsHiddenOnMobile
                actions={
                  <PrimaryAction label={t('data.securities.new')} onClick={() => openNew()} disabled={Boolean(writeLock)} title={writeLock} fab={!target && !create} />
                }
              />
            }
            selected={!listAlone}
            fullList={columns.ids.length > 0}
            emptyHint={data.instruments.length > 0 ? t('data.securities.selectHint') : undefined}
            list={<SecurityList columnIds={columns.ids} narrow={isSplit && !listAlone} instruments={data.instruments} selectedUuid={target} onSelect={(uuid) => open(uuid, tab)} />}
            editor={
              create ? (
                <NewSecurityStep step={create} hitKey={key} flow={flow} instruments={data.instruments} />
              ) : (
                target && (
                  <SecurityEditor
                    key={target}
                    target={target}
                    tab={tab}
                    findSource={findSource}
                    onTab={(next) => navigate(dataSecurityPath(target, next), { replace: true })}
                    instruments={data.instruments}
                    onDeleted={() => navigate(dataSecurityPath(), { replace: true })}
                  />
                )
              )
            }
          />
        )}
      </QueryState>
      {!target && !create && <FabSpacer />}
      <ColumnsEditor {...columns.editor} />
    </Page>
  );
}

function NewSecurityStep({
  step,
  hitKey,
  flow,
  instruments,
}: {
  step: 'search' | 'hit' | 'manual';
  hitKey: string;
  flow: NewSecurity;
  instruments: readonly InstrumentMetadata[];
}) {
  const { t } = useTranslation();
  const writeLock = useWriteLockReason();
  if (flow.leaving) return null;
  // Nothing found could be saved, so there is no search either (read-only, demo).
  if (writeLock) {
    return (
      <MaskFrame title={t('data.securities.new')}>
        <Notice tone="warning" className="mx-3.5 my-4 md:mx-5">{writeLock}</Notice>
      </MaskFrame>
    );
  }
  if (step === 'search') return <SecuritySearchStep flow={flow} />;
  if (step === 'hit') return <SecurityOfferStep key={hitKey} hitKey={hitKey} flow={flow} />;
  return <MasterForm instruments={instruments} create={{ flow, prefill: { name: flow.params.q, isin: flow.params.isin, wkn: flow.params.wkn, ticker: flow.params.ticker } }} />;
}

/** Columns are an extra here: the name with its identifiers and quote status says what the mask needs. */
const NO_COLUMNS: readonly string[] = [];
const noFigures = () => undefined;
const identifiers = (i: InstrumentMetadata) => [i.isin, i.ticker, i.currency].filter(Boolean).join(' · ');

function useSecurityColumns(pricesOf: (i: InstrumentMetadata) => SecurityPriceFigures | undefined = noFigures) {
  const { t } = useTranslation();
  const priceColumns = usePriceColumns(pricesOf);
  return useMemo<ColumnDef<InstrumentMetadata>[]>(() => {
    const text = (id: string, label: string, get: (i: InstrumentMetadata) => string | null): ColumnDef<InstrumentMetadata> => ({
      id,
      label,
      header: label,
      group: t('instrument.masterData'),
      sortValue: get,
      cell: get,
      compact: get,
    });
    return [
      ...(IS_DEMO_MODE ? [] : priceColumns),
      text('wkn', t('instrument.wkn'), (i) => i.wkn),
      text('currency', t('instrument.currency'), (i) => i.currency),
    ];
  }, [t, priceColumns]);
}

function SecurityList({
  columnIds,
  narrow,
  instruments,
  selectedUuid,
  onSelect,
}: {
  columnIds: readonly string[];
  /** Beside an open security. */
  narrow: boolean;
  instruments: readonly InstrumentMetadata[];
  selectedUuid?: string;
  onSelect: (uuid: string) => void;
}) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const [search, setSearch] = usePersistentState('folio.data.securities.search', '', { isValid: isString });
  const [attentionOnly, setAttentionOnly] = usePersistentState(ATTENTION_FILTER_KEY, false, { isValid: isBoolean });
  const report = useQuoteStatusQuery().data;
  const statusOf = useMemo(() => new Map(report?.securities.map((s) => [s.uuid, s])), [report]);
  const attention = report?.securities.filter((s) => s.needsAttention).length ?? 0;
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const hit = (i: InstrumentMetadata) =>
      !q || [i.name, i.isin, i.wkn, i.ticker].some((v) => v?.toLowerCase().includes(q));
    return instruments.filter((i) => hit(i) && (!attentionOnly || statusOf.get(i.uuid)?.needsAttention)).sort(byName);
  }, [instruments, search, attentionOnly, statusOf]);

  const prices = useSecurityPricesQuery({ enabled: columnIds.some(isPriceColumn) }).data;
  const pricesOf = useMemo(() => {
    const byUuid = new Map(prices?.securities.map((p) => [p.uuid, p]));
    return (i: InstrumentMetadata) => byUuid.get(i.uuid);
  }, [prices]);
  const defs = useSecurityColumns(pricesOf);
  const row = useMemo(
    () => ({
      name: (i: InstrumentMetadata) => i.name,
      badge: (i: InstrumentMetadata) => i.retired && <Badge className="shrink-0">{t('accounts.retired')}</Badge>,
      facts: (i: InstrumentMetadata) => [
        identifiers(i),
        <QuoteStatusLine key="quotes" status={statusOf.get(i.uuid)} locale={locale} />,
      ],
    }),
    [t, locale, statusOf],
  );
  const fixed = useMemo<FixedColumn<InstrumentMetadata>>(() => {
    const cell = (i: InstrumentMetadata) => <MaskRow name={row.name(i)} badge={row.badge(i)} facts={row.facts(i)} />;
    return { header: t('data.securities.name'), sortValue: row.name, cell, mobile: cell };
  }, [t, row]);

  const header = {
    search: { value: search, onChange: setSearch, placeholder: t('data.securities.search') },
    filter: {
      activeCount: attentionOnly ? 1 : 0,
      onReset: () => setAttentionOnly(false),
      children: (
        <FilterGroup
          label={t('quoteStatus.closes')}
          chips={[
            { value: 'all', label: t('quoteStatus.all') },
            { value: 'attention', label: t('quoteStatus.attention', { n: attention }) },
          ]}
          value={attentionOnly ? 'attention' : 'all'}
          onChange={(v) => setAttentionOnly(v === 'attention')}
        />
      ),
    },
  };
  const emptyTitle = t(search.trim() ? 'data.securities.noMatch' : attentionOnly ? 'quoteStatus.allFine' : 'data.securities.none');

  if (columnIds.length === 0) {
    return (
      <>
        <ListHeader summary={null} {...header} />
        <MaskList
          rows={rows}
          getKey={(i) => i.uuid}
          getHref={(i) => dataSecurityPath(i.uuid)}
          selected={selectedUuid}
          onSelect={onSelect}
          {...row}
          emptyTitle={emptyTitle}
        />
      </>
    );
  }
  // Columns of the user's choice need heads to name and sort them; the row stays the one of a mask's list.
  return (
    <ConfigurableList
      rows={rows}
      fixed={fixed}
      defs={defs}
      columnIds={columnIds}
      sortKey="folio.data.securities.sort"
      summary={null}
      header={header}
      byName
      oneColumn={narrow}
      getRowKey={(i) => i.uuid}
      rowType="object"
      getRowHref={(i) => dataSecurityPath(i.uuid)}
      onRowClick={(i) => onSelect(i.uuid)}
      getRowAriaLabel={(i) => [i.name, i.retired ? t('accounts.retired') : '', identifiers(i)].filter(Boolean).join(' ')}
      getRowClassName={(i) => (i.uuid === selectedUuid ? SELECTED_ROW : undefined)}
      emptyTitle={emptyTitle}
    />
  );
}

function QuoteStatusLine({ status, locale }: { status: SecurityQuoteStatus | undefined; locale: DisplayLocale }) {
  const { t } = useTranslation();
  if (!status) return null;
  return (
    <span className={cn(status.needsAttention && 'text-warning')}>
      {quoteStatusText(t, status, locale)}
    </span>
  );
}

/** Why no new closing prices arrive, and where that is fixed. */
function QuoteProblem({ uuid }: { uuid: string }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const navigate = useNavigate();
  const canWrite = useCanWrite();
  const status = useQuoteStatusQuery().data?.securities.find((s) => s.uuid === uuid);
  if (!status?.needsAttention) return null;
  const credentials = canWrite && (status.state === 'needs-login' || status.state === 'needs-key');
  return (
    <Notice
      tone="warning"
      actions={
        credentials && (
          <Button type="button" size="sm" variant="secondary" onClick={() => navigate(settingsPath('quote-sources'))}>
            {t('notices.toQuoteSources')}
          </Button>
        )
      }
    >
      <p>{quoteStatusText(t, status, locale)}</p>
      {status.error && <p className="break-words">{status.error}</p>}
    </Notice>
  );
}

function SecurityEditor({
  target,
  tab,
  findSource,
  onTab,
  instruments,
  onDeleted,
}: {
  target: string;
  tab: SecurityEditTab;
  findSource?: boolean;
  onTab: (tab: SecurityEditTab) => void;
  instruments: readonly InstrumentMetadata[];
  onDeleted: () => void;
}) {
  const { t } = useTranslation();
  const tabsAnchorRef = useRef<HTMLDivElement>(null);
  const security = instruments.find((i) => i.uuid === target);
  if (!security) {
    return <MutationError mutation={{ isError: true, error: new Error(t('data.securities.notFound')) }} />;
  }
  if (findSource) return <FindSourceStep security={security} />;
  const selectTab = (next: SecurityEditTab) => {
    onTab(next);
    if (matchesMedia(BELOW_TABLET) && tabsAnchorRef.current) {
      const anchorY = tabsAnchorRef.current.getBoundingClientRect().top + window.scrollY - 48;
      if (window.scrollY > anchorY) {
        window.scrollTo({ top: Math.max(0, anchorY), behavior: 'instant' });
      }
    }
  };
  const tabs = [
    { value: 'master' as const, label: t('data.securities.tabs.master'), icon: FileText },
    { value: 'quotes' as const, label: t('data.securities.tabs.quotes'), icon: CandlestickChart },
    { value: 'events' as const, label: t('data.securities.tabs.events'), icon: CalendarClock },
    { value: 'classification' as const, label: t('data.securities.tabs.classification'), icon: PieChart },
  ];
  const index = tabs.findIndex((x) => x.value === tab);
  return (
    <div>
      <PageSection className="px-3.5 py-3 md:px-5 md:pt-4 md:pb-3 md:rounded-b-none border-b-0">
        <PageHeader
          // folio-allow mask-title: the tabs below are part of the head, the mask is the open tab
          variant="pane"
          title={security.name}
          adornment={security.retired && <Badge className="shrink-0">{t('accounts.retired')}</Badge>}
          subtitle={<p className="text-xs text-fg-muted mt-0.5">{[security.isin, security.wkn, security.currency].filter(Boolean).join(' · ')}</p>}
        />
      </PageSection>
      <div ref={tabsAnchorRef} aria-hidden="true" />
      <div className="folio-sticky-tabs max-md:sticky max-md:top-12 max-md:z-20 bg-surface md:border-x md:border-b md:border-border md:rounded-b-xl md:px-5">
        <PageTabs value={tab} onValueChange={selectTab} tabs={tabs} ariaLabel={t('data.securities.title')} className="md:border-b-0" />
      </div>
      <TabPanel
        index={index}
        className="md:mt-5 max-md:[--folio-sticky-top:calc(3rem+45px)] max-md:min-h-[calc(100dvh-3rem-45px-1.5rem)]"
      >
        {tab === 'master' && <MasterForm security={security} instruments={instruments} onDeleted={onDeleted} />}
        {tab === 'quotes' && <QuotesTab security={security} />}
        {tab === 'events' && <EventsTab security={security} />}
        {tab === 'classification' && <ClassificationTab uuid={security.uuid} />}
      </TabPanel>
    </div>
  );
}

interface MasterValues {
  name: string;
  isin: string;
  wkn: string;
  ticker: string;
  currency: string;
  note: string;
  active: boolean;
}

/** Master data of `security`, or the empty form of "New security" (`create`), prefilled with the search text. */
function MasterForm({
  security,
  create,
  instruments,
  onDeleted,
}: { instruments: readonly InstrumentMetadata[] } & (
  | { security: InstrumentMetadata; create?: never; onDeleted: () => void }
  | { security?: never; create: { flow: NewSecurity; prefill: SecurityPrefill }; onDeleted?: never }
)) {
  const { t } = useTranslation();
  const { selectedFile, selectedFileId } = usePortfolio();
  const mutation = useDataChangesMutation();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const isNew = !security;
  const { name = '', isin = '', wkn = '', ticker = '' } = create?.prefill ?? {};
  const baseCurrency = selectedFile?.baseCurrency ?? 'EUR';

  const stored = useMemo<MasterValues>(
    () => ({
      name: security ? security.name : name,
      isin: security ? (security.isin ?? '') : isin,
      wkn: security ? (security.wkn ?? '') : wkn,
      ticker: security ? (security.ticker ?? '') : ticker,
      currency: security?.currency ?? baseCurrency,
      note: security?.note ?? '',
      active: !(security?.retired ?? false),
    }),
    [security, baseCurrency, name, isin, wkn, ticker],
  );
  // One draft per prefill: what was typed for another security must not cover this one's prefill.
  const draft = useDraft<MasterValues>(`folio.draft.${selectedFileId}.security.${security?.uuid ?? `new:${[name, isin, wkn, ticker].filter(Boolean).join('|')}`}`, stored);
  const attributes = useAttributeDraft(security?.uuid);
  const v = draft.values;
  const currencies = useMemo(
    () => currencyOptions([baseCurrency, ...instruments.map((i) => i.currency ?? '').filter(Boolean)]),
    [baseCurrency, instruments],
  );

  const save = () => {
    if (create) {
      const input: Record<string, unknown> = { name: v.name.trim(), currency: v.currency };
      for (const field of ['isin', 'wkn', 'ticker', 'note'] as const) if (v[field].trim()) input[field] = v[field].trim();
      draft.save(mutation, withWatchlist({ op: 'instrument.create', input }, create.flow.params.watchlist), {
        onSuccess: (res) => {
          const uuid = res.results[0]?.uuid;
          if (uuid) create.flow.finish(uuid);
        },
      });
      return;
    }
    const input: Record<string, unknown> = { uuid: security.uuid };
    const c = draft.changed;
    for (const field of ['name', 'isin', 'wkn', 'ticker', 'currency', 'note'] as const) {
      if (c[field] !== undefined) input[field] = v[field].trim();
    }
    if (c.active !== undefined) input.retired = !v.active;
    const changes = [
      ...(draft.dirty ? [{ op: 'instrument.update', input }] : []),
      ...(attributes.dirty ? [{ op: 'attributes.set', input: { uuid: security.uuid, values: attributes.changes } }] : []),
    ];
    draft.save(mutation, changes, { also: [attributes] });
  };

  const remove = () =>
    draft.save(mutation, [{ op: 'instrument.delete', input: { uuid: security?.uuid } }], {
      also: [attributes],
      onSuccess: () => {
        setConfirmDelete(false);
        onDeleted?.();
      },
      onError: () => setConfirmDelete(false),
    });

  const text = (field: 'name' | 'isin' | 'wkn' | 'ticker', label: string, extra?: { autoFocus?: boolean; code?: boolean }) => (
    <FormField label={label}>
      {(f) => (
        <Input
          {...f}
          autoFocus={extra?.autoFocus}
          maxLength={extra?.code ? undefined : 200}
          autoComplete="off"
          value={v[field]}
          // Spaces copied along with an identifier would push its last characters over the limit.
          onChange={(e) => draft.set(field, extra?.code ? e.target.value.replace(/\s+/g, '').slice(0, 12) : e.target.value)}
        />
      )}
    </FormField>
  );

  return (
    <>
      <EditorPane
        formId="security-master"
        variant={isNew ? 'pane' : 'embedded'}
        title={isNew ? t('data.securities.new') : stored.name}
        onSubmit={save}
        draft={joinGuards(draft, attributes.guard)}
        dirty={draft.dirty || attributes.dirty}
        isNew={isNew}
        saving={mutation.isPending}
        onDiscard={() => {
          draft.reset();
          attributes.reset();
          mutation.reset();
          create?.flow.cancel();
        }}
        onDelete={() => setConfirmDelete(true)}
        mutation={mutation}
        canSave={attributes.valid}
        blocked={v.name.trim() ? undefined : t('data.missing', { field: t('data.securities.name') })}
      >
        {text('name', t('data.securities.name'), { autoFocus: isNew })}
        <FieldRow>
          {text('isin', 'ISIN', { code: true })}
          {text('wkn', 'WKN', { code: true })}
        </FieldRow>
        <FieldRow>
          {text('ticker', t('data.securities.ticker'))}
          <FormField label={t('data.securities.currency')}>
            {(f) => (
              <Select value={v.currency} onValueChange={(next) => draft.set('currency', next)}>
                <SelectTrigger {...f} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {currencies.map((code) => (
                    <SelectItem key={code} value={code}>
                      {code}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </FormField>
        </FieldRow>
        <NoteField label={t('sheet.note')} value={v.note} onChange={(next) => draft.set('note', next)} />
        {create ? (
          <WatchlistField value={create.flow.params.watchlist} onChange={(watchlist) => create.flow.setParams({ watchlist })} />
        ) : (
          <Switch checked={v.active} onCheckedChange={(next) => draft.set('active', next)} label={t('data.accounts.active')} />
        )}
        <AttributeFields draft={attributes} />
      </EditorPane>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={t('data.accounts.deleteTitle', { name: stored.name })}
        description={t('data.securities.deleteText')}
        confirmLabel={t('data.delete')}
        cancelLabel={t('data.cancel')}
        tone="danger"
        busy={mutation.isPending}
        onConfirm={remove}
      />
    </>
  );
}

interface FeedValues {
  feed: string;
  feedUrl: string;
  latestFeed: string;
  latestFeedUrl: string;
  properties: FeedProperties;
}

/** Quote feeds (with a test download before saving) and the stored prices. */
function QuotesTab({ security }: { security: InstrumentMetadata }) {
  const { t } = useTranslation();
  const { selectedFileId, locale } = usePortfolio();
  const navigate = useNavigate();
  const feedsQuery = useQuoteFeedsQuery();
  const sources = useQuoteSourcesQuery().data?.sources;
  const mutation = useDataChangesMutation();
  const test = useTestQuoteFeedMutation();
  const writeLock = useWriteLockReason();
  // Older closes that no longer match the source, as the last save found them.
  const [differs, setDiffers] = useState<HistoryDifference | null>(null);
  const [confirmReload, setConfirmReload] = useState(false);
  const [warnings, setWarnings] = useState<WriteWarning[]>([]);
  const clearFindings = () => {
    test.reset();
    setDiffers(null);
    setWarnings([]);
  };
  const feeds = feedsQuery.data?.feeds ?? [];

  const stored = useMemo<FeedValues>(
    () => ({
      feed: security.feed || MANUAL,
      feedUrl: security.feedUrl ?? '',
      latestFeed: security.latestFeed || SAME_FEED,
      latestFeedUrl: security.latestFeedUrl ?? '',
      properties: security.feedProperties,
    }),
    [security],
  );
  const draft = useDraft<FeedValues>(feedDraftKey(selectedFileId, security.uuid), stored);
  const v = draft.values;
  const urlBased = (id: string) => feeds.find((f) => f.id === id)?.urlBased ?? false;
  // Saved feeds that PP no longer ships still show by their id; the one that was shut down only where it is set.
  const choices = (current: string) =>
    (feeds.some((f) => f.id === current) || current === SAME_FEED ? feeds : [...feeds, { id: current, name: current }]).filter(
      (f) => f.id !== DISCONTINUED_FEED || current === DISCONTINUED_FEED,
    );
  const needsKey = (id: string) => sources?.some((s) => s.id === id && s.kind === 'api_key' && s.required && !s.ready);

  const save = () => {
    const c = draft.changed;
    const input: Record<string, unknown> = { uuid: security.uuid, fetchQuotes: v.feed !== MANUAL };
    if (c.feed !== undefined) input.feed = v.feed;
    if (c.feedUrl !== undefined || c.feed !== undefined) input.feedUrl = urlBased(v.feed) ? v.feedUrl.trim() : '';
    if (c.latestFeed !== undefined) input.latestFeed = v.latestFeed === SAME_FEED ? '' : v.latestFeed;
    if (c.latestFeedUrl !== undefined || c.latestFeed !== undefined) input.latestFeedUrl = urlBased(v.latestFeed) ? v.latestFeedUrl.trim() : '';
    if (c.properties) input.feedProperties = changedProperties(stored.properties, v.properties);
    draft.save(mutation, [{ op: 'instrument.update', input }], {
      onSuccess: (res) => {
        const found = res.results[0]?.result as { historyDiffers?: HistoryDifference | null } | null;
        // A feed that only sent the newest days has nothing to compare: then the test before the save counts.
        const tested = v.feed === MANUAL ? null : (test.data?.historyDiffers ?? null);
        clearFindings();
        setDiffers(found?.historyDiffers ?? tested);
      },
    });
  };
  const reloadHistory = () =>
    mutation.mutate([{ op: 'instrument.refreshQuotes', input: { uuid: security.uuid, replaceHistory: true } }], {
      onSettled: () => setConfirmReload(false),
      onSuccess: (res) => {
        if (res.changed) clearFindings();
        setWarnings(res.warnings);
      },
    });

  const edit = <K extends keyof FeedValues>(field: K, value: FeedValues[K]) => {
    draft.set(field, value);
    clearFindings();
  };
  const difference = differs ?? test.data?.historyDiffers;
  const separate = v.latestFeed !== SAME_FEED;
  const settings = settingsFor(feeds.find((f) => f.id === v.feed), 'HISTORICAL');
  // A setting both uses share is one field.
  const latestSettings = separate
    ? settingsFor(feeds.find((f) => f.id === v.latestFeed), 'LATEST').filter((s) => !settings.some((o) => o.name === s.name))
    : [];
  const missing = missingSetting([...settings, ...latestSettings], v.properties);
  const setProperty = (name: string, value: string) => edit('properties', withProperty(v.properties, name, value));
  const hasLatestFields = urlBased(v.latestFeed) || latestSettings.length > 0;
  const hasFields = urlBased(v.feed) || settings.length > 0;

  const liveFeed = v.latestFeed === SAME_FEED ? v.feed : v.latestFeed;
  const liveState = useLiveSecurity(security.uuid);
  const canBeLive = feeds.find((f) => f.id === liveFeed)?.live && !(v.latestFeed === SAME_FEED && urlBased(liveFeed));
  const liveHint =
    !draft.dirty && liveState.quote
      ? t('live.lastQuote', {
          price: formatPrice(liveState.quote.price, security.currency, locale),
          when: liveState.quote.when,
        })
      : !draft.dirty && liveState.gap
        ? // The notice above says it for both.
          v.latestFeed === SAME_FEED && (liveState.gap === 'needs-login' || liveState.gap === 'needs-key')
          ? undefined
          : t(`live.gap.${liveState.gap}`)
        : feeds.length > 0
          ? t(liveFeed === MANUAL ? 'live.gap.manual' : canBeLive ? 'live.feedLive' : 'live.gap.end-of-day-only')
          : undefined;

  const feedSelect = (field: 'feed' | 'latestFeed', label: string, hint: string | undefined) => (
    // After saving, the notice above says it.
    <FormField label={label} hint={draft.dirty && needsKey(v[field]) ? t('data.securities.feedNeedsKey') : hint}>
      {(f) => (
        <Select
          value={v[field]}
          onValueChange={(next) => edit(field, next)}
        >
          <SelectTrigger {...f} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {field === 'latestFeed' && <SelectItem value={SAME_FEED}>{t('data.securities.sameFeed')}</SelectItem>}
            {choices(v[field]).map((feed) => (
              <SelectItem key={feed.id} value={feed.id}>
                {feedName(t, feed.id, feed.name)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </FormField>
  );
  return (
    <>
      <EditorPane
        formId="security-feed"
        variant="embedded"
        contentBelow
        result={
          <>
            {test.isSuccess && <FeedTestNotices result={test.data} currency={security.currency} />}
            <MutationError mutation={test} />
          </>
        }
        title={t('data.securities.tabs.quotes')}
        onSubmit={save}
        draft={draft}
        dirty={draft.dirty}
        isNew={false}
        saving={mutation.isPending}
        onDiscard={() => {
          draft.reset();
          mutation.reset();
          clearFindings();
        }}
        mutation={mutation}
        blocked={draft.dirty && missing ? t('data.missing', { field: t(`feedSettings.label.${settingLabel(missing)}`) }) : undefined}
        extraActions={
          (v.feed !== MANUAL || (separate && v.latestFeed !== MANUAL)) && (
            <Button
              type="button"
              variant="ghost"
              busy={test.isPending}
              onClick={() => {
                clearFindings();
                test.mutate({
                  uuid: security.uuid,
                  feed: v.feed,
                  feedUrl: urlBased(v.feed) ? v.feedUrl.trim() : undefined,
                  latestFeed: separate ? v.latestFeed : '',
                  latestFeedUrl: urlBased(v.latestFeed) ? v.latestFeedUrl.trim() : undefined,
                  feedProperties: changedProperties(stored.properties, v.properties),
                });
              }}
            >
              <FlaskConical className="h-4 w-4" aria-hidden="true" />
              {t('data.securities.test')}
            </Button>
          )
        }
      >
        {!draft.dirty && <QuoteProblem uuid={security.uuid} />}
        <FieldRow>
          {feedSelect('feed', t('data.securities.feed'), t('data.securities.feedHint'))}
          {feedSelect('latestFeed', t('data.securities.latestFeed'), liveHint)}
        </FieldRow>
        <Button type="button" variant="secondary" size="sm" onClick={() => navigate(findSourcePath(security.uuid))}>
          <Search className="h-3.5 w-3.5" aria-hidden="true" />
          {t('findSource.title')}
        </Button>
        <FeedSettingsFields
          key={`feed ${v.feed} ${settings.length}`}
          title={hasLatestFields ? t('data.securities.feed') : undefined}
          url={urlBased(v.feed) ? v.feedUrl : undefined}
          onUrl={(url) => edit('feedUrl', url)}
          settings={settings}
          values={v.properties}
          onChange={setProperty}
        />
        <FeedSettingsFields
          key={`latest ${v.latestFeed} ${latestSettings.length}`}
          title={hasFields ? t('data.securities.latestFeed') : undefined}
          url={urlBased(v.latestFeed) ? v.latestFeedUrl : undefined}
          onUrl={(url) => edit('latestFeedUrl', url)}
          settings={latestSettings}
          values={v.properties}
          onChange={setProperty}
        />
        {difference && (
          <Notice
            tone="warning"
            actions={
              !draft.dirty && (
                <Button type="button" size="sm" variant="secondary" onClick={() => setConfirmReload(true)}>
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('data.securities.reloadHistory')}
                </Button>
              )
            }
          >
            {t(draft.dirty ? 'data.securities.historyWillDiffer' : 'data.securities.historyDiffers', {
              date: formatDate(difference.date, locale),
              offered: formatPrice(difference.offered, security.currency, locale),
              stored: formatPrice(difference.stored, security.currency, locale),
            })}
          </Notice>
        )}
        {warnings.length > 0 && (
          <Notice tone="warning">
            {warnings.map((w) => (
              <p key={w.code}>{warningMessage(w, locale)}</p>
            ))}
          </Notice>
        )}
        <MissingQuotes
          uuid={security.uuid}
          onReload={draft.dirty || writeLock || v.feed === MANUAL ? undefined : () => setConfirmReload(true)}
        />
      </EditorPane>
      <ConfirmDialog
        open={confirmReload}
        onOpenChange={setConfirmReload}
        title={t('data.securities.reloadHistoryTitle')}
        description={t('data.securities.reloadHistoryText', { count: security.priceCount })}
        confirmLabel={t('data.securities.reloadHistory')}
        cancelLabel={t('data.cancel')}
        tone="danger"
        busy={mutation.isPending}
        onConfirm={reloadHistory}
      />
      <PriceTable security={security} writeLock={writeLock} />
    </>
  );
}

/** Trading days without a stored quote; nothing while there is none. */
function MissingQuotes({ uuid, onReload }: { uuid: string; onReload?: () => void }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const found = useStoredInstrumentQuery(uuid).data;
  if (found?.security.uuid !== uuid || !found.quoteCompleteness?.missing) return null;
  const { missing, gaps } = found.quoteCompleteness;
  return (
    <Disclosure label={t('data.securities.missingQuotes', { count: missing, date: formatDate(gaps[0].from, locale) })}>
      <ul
        tabIndex={0}
        aria-label={t('data.securities.missingQuotesList')}
        className="max-h-60 divide-y divide-border overflow-y-auto rounded-lg border border-border text-xs tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
      >
        {[...gaps].reverse().map((gap) => (
          <li key={gap.from} className="flex justify-between gap-3 px-3 py-2">
            <span className="text-fg">
              {gap.from === gap.to ? formatDate(gap.from, locale) : `${formatDate(gap.from, locale)} – ${formatDate(gap.to, locale)}`}
            </span>
            <span className="shrink-0 text-fg-muted">{t('data.securities.tradingDays', { count: gap.days })}</span>
          </li>
        ))}
      </ul>
      {onReload && (
        <Button type="button" size="sm" variant="secondary" className="mt-2" onClick={onReload}>
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          {t('data.securities.reloadHistory')}
        </Button>
      )}
    </Disclosure>
  );
}

const NO_PRICE = { date: '', close: '' };

function PriceTable({ security, writeLock }: { security: InstrumentMetadata; writeLock?: string }) {
  const { t } = useTranslation();
  const { selectedFileId, locale, language } = usePortfolio();
  const detail = useStoredInstrumentQuery(security.uuid);
  const mutation = useDataChangesMutation();
  // Typed numbers are read in the UI language, so the key carries it.
  const draft = useDraft(`folio.draft.${selectedFileId}.security.${security.uuid}.price.${language}`, NO_PRICE);
  const { date, close } = draft.values;
  const [range, setRange] = useState({ from: '', to: '' });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const closeValue = parseNumber(close, locale);
  // Without the latest quote, which ends the chart's line but is not in the price history: it cannot be deleted.
  const lastStored = security.priceCount > 0 ? security.latestPriceDate : null;
  const rows = useMemo(
    () => (detail.data?.prices ?? []).filter((p) => lastStored !== null && p.date <= lastStored).reverse(),
    [detail.data, lastStored],
  );
  const doomed = rows.filter((p) => (!range.from || p.date >= range.from) && (!range.to || p.date <= range.to));

  const [editing, setEditing] = useState<string | null>(null);
  const [removed, setRemoved] = useState<PricePoint | null>(null);
  const exists = rows.some((p) => p.date === date);
  const priceChange = (day: string, value: number) => [
    { op: 'instrument.setPrices', input: { uuid: security.uuid, prices: [{ date: day, close: value }] } },
  ];
  const setPrice = (day: string, value: number) => mutation.mutate(priceChange(day, value));
  const add = () => draft.save(mutation, priceChange(date, closeValue ?? 0));
  const removeOne = useCallback(
    (p: PricePoint) =>
      mutation.mutate([{ op: 'instrument.deletePrices', input: { uuid: security.uuid, from: p.date, to: p.date } }], {
        onSuccess: () => setRemoved(p),
      }),
    [mutation, security.uuid],
  );
  const removeRange = () =>
    mutation.mutate(
      [{ op: 'instrument.deletePrices', input: { uuid: security.uuid, from: range.from || undefined, to: range.to || undefined } }],
      {
        onSettled: () => setConfirmDelete(false),
        onSuccess: () => setRange({ from: '', to: '' }),
      },
    );
  const refresh = () => mutation.mutate([{ op: 'instrument.refreshQuotes', input: { uuid: security.uuid } }]);

  return (
    <PageSection
      detached
      title={t('data.securities.prices')}
      aside={
        <div className="flex items-center gap-2">
          <span className="text-xs text-fg-muted tabular-nums">{t('data.securities.priceCount', { count: security.priceCount })}</span>
          {security.feed && security.feed !== MANUAL && !writeLock && (
            <Button variant="ghost" size="sm" onClick={refresh} busy={mutation.isPending}>
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              {t('controls.refreshQuotes')}
            </Button>
          )}
        </div>
      }
    >
      {!writeLock && (
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (date && closeValue !== null && closeValue > 0) add();
          }}
          className="px-3.5 py-3 md:px-5 grid gap-x-3 gap-y-2 grid-cols-2 md:grid-cols-[1fr_1fr_auto] items-start border-b border-border"
        >
          <p className="col-span-full text-xs font-medium text-fg-muted">{t('data.securities.addPrice')}</p>
          <FormField label={t('data.securities.date')} hint={exists ? t('data.securities.overwrites') : undefined}>
            {(f) => <Input {...f} type="date" value={date} onChange={(e) => draft.set('date', e.target.value)} />}
          </FormField>
          <NumberField label={security.currency ? t('data.securities.close', { currency: security.currency }) : t('data.securities.closeNoCurrency')} value={close} onChange={(next) => draft.set('close', next)} positive />
          {/* From md beside the fields, below the height of their labels. */}
          <Button type="submit" className="max-md:col-start-2 max-md:justify-self-end md:mt-[1.375rem]" disabled={!date || closeValue === null || closeValue <= 0} busy={mutation.isPending}>
            {exists ? t('data.securities.overwrite') : t('data.securities.setPrice')}
          </Button>
        </form>
      )}
      <MutationError mutation={mutation} />
      <QueryState query={detail} loading={<ListSkeleton rows={4} className="p-3.5" />}>
        {() => (
          <PagedList<PricePoint>
            rows={rows}
            rowType="display"
            getRowKey={(p) => p.date}
            emptyTitle={t('data.securities.noPrices')}
            compact
            removable={writeLock ? undefined : { onRemove: removeOne, label: (p) => t('data.securities.removePrice', { date: formatDate(p.date, locale) }) }}
            columns={[
              { id: 'date', header: t('data.securities.date'), cell: (p) => formatDate(p.date, locale), fill: true },
              {
                id: 'close',
                header: t('data.securities.closeShort'),
                align: 'right',
                cellClassName: 'tabular-nums',
                // Like PP's price table: a close is edited in place; Enter or leaving the field saves.
                cell: (p) =>
                  editing === p.date ? (
                    <PriceInput
                      initial={formatNumberInput(p.close, locale, 8)}
                      onDone={(value) => {
                        setEditing(null);
                        if (value !== null && value !== p.close) setPrice(p.date, value);
                      }}
                      label={t('data.securities.editPrice', { date: formatDate(p.date, locale) })}
                    />
                  ) : writeLock ? (
                    formatPrice(p.close, security.currency, locale)
                  ) : (
                    <button
                      type="button"
                      onClick={() => setEditing(p.date)}
                      aria-label={t('data.securities.editPrice', { date: formatDate(p.date, locale) })}
                      className="rounded px-1.5 -mx-1.5 py-0.5 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 cursor-text"
                    >
                      {formatPrice(p.close, security.currency, locale)}
                    </button>
                  ),
              },
            ]}
          />
        )}
      </QueryState>
      <Snackbar
        message={removed ? t('data.securities.priceRemoved', { date: formatDate(removed.date, locale) }) : null}
        actionLabel={t('watchlists.undo')}
        onAction={() => {
          if (removed) setPrice(removed.date, removed.close);
          setRemoved(null);
        }}
        onTimeout={() => setRemoved(null)}
      />
      {!writeLock && rows.length > 0 && (
        <div className="px-3.5 py-3 md:px-5 grid gap-3 grid-cols-[1fr_1fr_auto] items-end border-t border-border">
          <FormField label={t('data.securities.deleteFrom')}>
            {(f) => <Input {...f} type="date" value={range.from} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} />}
          </FormField>
          <FormField label={t('data.securities.deleteTo')}>
            {(f) => <Input {...f} type="date" value={range.to} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} />}
          </FormField>
          <Button
            type="button"
            variant="danger"
            disabled={doomed.length === 0}
            title={
              range.from && range.to && range.from > range.to
                ? t('data.securities.rangeReversed')
                : doomed.length === 0
                  ? t('data.securities.noPrices')
                  : undefined
            }
            onClick={() => setConfirmDelete(true)}
          >
            {t('data.delete')}
          </Button>
        </div>
      )}
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={t('data.securities.deletePricesTitle')}
        description={
          t(doomed.length === rows.length && rows.length > 1 ? 'data.securities.deletePricesAll' : 'data.securities.deletePricesRange', {
            count: doomed.length,
            from: formatDate(doomed.at(-1)?.date, locale),
            to: formatDate(doomed[0]?.date, locale),
          })
        }
        confirmLabel={t('data.delete')}
        cancelLabel={t('data.cancel')}
        tone="danger"
        busy={mutation.isPending}
        onConfirm={removeRange}
      />
    </PageSection>
  );
}

const EVENT_TYPES = ['STOCK_SPLIT', 'NOTE'] as const;
const NO_EVENT = { date: '', type: 'NOTE' as (typeof EVENT_TYPES)[number], details: '' };

/** Chart events: stock splits (recorded only, like PP's event list) and notes; feed dividends can be removed. */
function EventsTab({ security }: { security: InstrumentMetadata }) {
  const { t } = useTranslation();
  const { selectedFileId, locale } = usePortfolio();
  const detail = useStoredInstrumentQuery(security.uuid);
  const mutation = useDataChangesMutation();
  const writeLock = useWriteLockReason();
  const draft = useDraft(`folio.draft.${selectedFileId}.security.${security.uuid}.event`, NO_EVENT);
  const form = draft.values;
  // A split adjusts bookings and prices like PP's split wizard unless switched off; it is confirmed first.
  const [adjust, setAdjust] = useState(true);
  const [confirmSplit, setConfirmSplit] = useState(false);
  const [removed, setRemoved] = useState<SecurityEventInfo | null>(null);
  const events = useMemo(
    () => [...(detail.data?.events ?? [])].sort((a, b) => b.date.localeCompare(a.date)),
    [detail.data],
  );
  const ratio = splitRatio(form.details);
  const splitOk = form.type !== 'STOCK_SPLIT' || ratio !== null;
  // Sent as "new:old" with a decimal point, the form the server and PP store (#516).
  const details = form.type === 'STOCK_SPLIT' && ratio ? `${ratio[0]}:${ratio[1]}` : form.details.trim();

  const addEvent = (e: SecurityEventInfo) =>
    mutation.mutate([{ op: 'instrument.addEvent', input: { uuid: security.uuid, date: e.date, type: e.type, details: e.details ?? '' } }]);
  const removeEvent = useCallback(
    (e: SecurityEventInfo) =>
      mutation.mutate(
        [{ op: 'instrument.deleteEvent', input: { uuid: security.uuid, date: e.date, type: e.type, details: e.details ?? undefined } }],
        { onSuccess: () => setRemoved(e) },
      ),
    [mutation, security.uuid],
  );
  const typeLabel = (type: string) => t(`data.securities.eventTypes.${type}`, { defaultValue: type });

  return (
    <PageSection detached>
      {!writeLock && (
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (!form.date || !splitOk || (form.type === 'NOTE' && !form.details.trim())) return;
            if (form.type === 'STOCK_SPLIT' && adjust) {
              setConfirmSplit(true);
              return;
            }
            draft.save(mutation, [{ op: 'instrument.addEvent', input: { uuid: security.uuid, date: form.date, type: form.type, details } }]);
          }}
          className="px-3.5 py-3 md:px-5 space-y-3 border-b border-border"
        >
          <FieldRow>
            <FormField label={t('data.securities.date')}>
              {(f) => <Input {...f} type="date" value={form.date} onChange={(e) => draft.set('date', e.target.value)} />}
            </FormField>
            <FormField label={t('data.securities.eventType')}>
              {(f) => (
                <Select value={form.type} onValueChange={(next) => draft.set('type', next as (typeof EVENT_TYPES)[number])}>
                  <SelectTrigger {...f} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {EVENT_TYPES.map((type) => (
                      <SelectItem key={type} value={type}>
                        {typeLabel(type)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </FormField>
          </FieldRow>
          <FormField
            label={form.type === 'STOCK_SPLIT' ? t('data.securities.splitRatio') : t('data.securities.eventText')}
            hint={form.type === 'STOCK_SPLIT' ? t('data.securities.splitHint') : undefined}
            error={splitOk || !form.details.trim() ? null : t('data.securities.splitInvalid')}
          >
            {(f) => (
              <Input
                {...f}
                autoComplete="off"
                value={form.details}
                maxLength={500}
                onChange={(e) => draft.set('details', e.target.value)}
              />
            )}
          </FormField>
          {form.type === 'STOCK_SPLIT' && (
            <Switch checked={adjust} onCheckedChange={setAdjust} label={t('data.securities.splitAdjust')} />
          )}
          <div className="flex justify-end">
            <Button type="submit" busy={mutation.isPending} disabled={!form.date || !splitOk || !form.details.trim()}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              {form.type === 'STOCK_SPLIT' && adjust ? t('data.securities.applySplit') : t('data.securities.addEvent')}
            </Button>
          </div>
        </form>
      )}
      <MutationError mutation={mutation} />
      <QueryState query={detail} loading={<ListSkeleton rows={3} className="p-3.5" />}>
        {() => (
          <PagedList<SecurityEventInfo>
            rows={events}
            rowType="display"
            getRowKey={(e) => `${e.date}:${e.type}:${e.details ?? ''}`}
            emptyTitle={t('data.securities.noEvents')}
            removable={writeLock ? undefined : { onRemove: removeEvent, label: (e) => t('data.securities.removeEvent', { date: formatDate(e.date, locale) }) }}
            columns={[
              { id: 'date', header: t('data.securities.date'), cellClassName: 'whitespace-nowrap tabular-nums', cell: (e) => formatDate(e.date, locale) },
              { id: 'type', header: t('data.securities.eventType'), cellClassName: 'whitespace-nowrap', cell: (e) => typeLabel(e.type) },
              { id: 'details', header: t('data.securities.eventText'), fill: true, cell: (e) => <span className="block whitespace-normal break-words">{e.details ?? ''}</span> },
            ]}
          />
        )}
      </QueryState>
      <ConfirmDialog
        open={confirmSplit}
        onOpenChange={setConfirmSplit}
        title={t('data.securities.splitConfirmTitle', { ratio: details, name: security.name })}
        description={t('data.securities.splitConfirmText', { date: form.date ? formatDate(asIsoDate(form.date), locale) : '' })}
        confirmLabel={t('data.securities.applySplit')}
        cancelLabel={t('data.cancel')}
        busy={mutation.isPending}
        onConfirm={() => {
          const [newShares, oldShares] = ratio ?? [0, 0];
          draft.save(mutation, [{ op: 'instrument.split', input: { uuid: security.uuid, date: form.date, newShares, oldShares } }], {
            onSuccess: () => setConfirmSplit(false),
            onError: () => setConfirmSplit(false),
          });
        }}
      />
      <Snackbar
        message={removed ? t('data.securities.eventRemoved') : null}
        actionLabel={t('watchlists.undo')}
        onAction={() => {
          if (removed) addEvent(removed);
          setRemoved(null);
        }}
        onTimeout={() => setRemoved(null)}
      />
    </PageSection>
  );
}

/**
 * In-place editor of one close: Enter or blur saves, Escape or an empty field cancels (`onDone(null)`). A value that
 * cannot be used stays in the field, which says why.
 */
function PriceInput({ initial, onDone, label }: { initial: string; onDone: (value: number | null) => void; label: string }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const errorId = useId();
  const [text, setText] = useState(initial);
  const [tried, setTried] = useState(false);
  const done = useRef(false);
  const problem = numberProblem(text, locale, true);
  const finish = (value: number | null) => {
    if (done.current) return;
    done.current = true;
    onDone(value);
  };
  const save = () => (problem ? setTried(true) : finish(parseNumber(text, locale)));
  return (
    <>
      <Input
        autoFocus
        aria-label={label}
        inputMode="decimal"
        autoComplete="off"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') save();
          if (e.key === 'Escape') finish(null);
        }}
        onBlur={save}
        aria-invalid={(tried && problem !== null) || undefined}
        aria-describedby={tried && problem ? errorId : undefined}
        className="h-7 w-32 ml-auto tabular-nums text-right"
      />
      {tried && problem && (
        <p id={errorId} role="alert" className="mt-1 whitespace-normal text-xs text-negative">
          {t(`data.numberProblems.${problem}`)}
        </p>
      )}
    </>
  );
}
