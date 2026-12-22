import { useId, useMemo, useRef, useState } from 'react';
import { ChevronRight, CircleAlert, CircleCheck, ExternalLink, FileUp, LogIn, TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { api } from '@/api/client';
import type { QuoteSource, QuoteSourcesStatus } from '@/api/types';
import { LiveGapsSheet } from '@/components/domain/LiveGaps';
import { YahooOfferSheet } from '@/components/domain/YahooOffer';
import { PageSection } from '@/components/layout/Page';
import { Button } from '@/components/ui/Button';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { DetailFields } from '@/components/ui/DetailSheet';
import { BottomSheet } from '@/components/ui/Dialog';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { ErrorDetail } from '@/components/ui/ErrorDetail';
import { Notice } from '@/components/ui/Notice';
import { PagedList } from '@/components/ui/PagedList';
import { ListSkeleton, MutationError, QueryState } from '@/components/ui/QueryState';
import { Switch } from '@/components/ui/Switch';
import { useLiveReport, useLiveSettingsMutation, useLiveSettingsQuery, useYahooOffer } from '@/hooks/useLive';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useQuoteSourceMutation, useQuoteSourcesQuery, useQuoteStatusQuery, useWriteLockReason } from '@/hooks/useQueries';
import { persistentStore } from '@/hooks/usePersistentState';
import { cn } from '@/lib/cn';
import { formatTimestamp } from '@/lib/format';
import { ATTENTION_FILTER_KEY } from '@/lib/quoteStatus';
import { dataSecurityPath } from '@/lib/routes';

type SourceState = 'missing' | 'rejected' | 'ready' | 'unused';

function stateOf(s: QuoteSource): SourceState {
  if (s.securities > 0 && !s.ready) return 'missing';
  if (s.keys.some((k) => k.set) && s.lastCheck && !s.lastCheck.ok) return 'rejected';
  if (s.keys.some((k) => k.set) || (s.kind === 'account' && s.ready)) return 'ready';
  return 'unused';
}

const STATE_ORDER: Record<SourceState, number> = { missing: 0, rejected: 0, ready: 1, unused: 2 };

function StateMark({ state }: { state: SourceState }) {
  if (state === 'missing') return <TriangleAlert className="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />;
  if (state === 'rejected') return <CircleAlert className="h-4 w-4 shrink-0 text-negative" aria-hidden="true" />;
  if (state === 'ready') return <CircleCheck className="h-4 w-4 shrink-0 text-positive" aria-hidden="true" />;
  return <span className="h-4 w-4 shrink-0" aria-hidden="true" />;
}

/**
 * Settings tab "Quote sources": credentials for Portfolio Performance's quote sources: the PP account login and API keys.
 * PP core still fetches every price; Folio only hands it the credentials. Keys can be typed in or
 * taken over from the desktop app's preferences file.
 */
export function QuoteSourcesSettings() {
  const query = useQuoteSourcesQuery();
  const writeLock = useWriteLockReason();

  return (
    <>
      {writeLock && (
        <Notice tone="warning" className="max-md:mx-3 max-md:mt-3">
          {writeLock}
        </Notice>
      )}
      <ClosingPricesSection />
      <QueryState query={query} loading={<ListSkeleton rows={4} className="p-3.5 md:p-0" />}>
        {(data) => (
          <>
            <PpAccountSection data={data} />
            <ApiKeysSection data={data} />
          </>
        )}
      </QueryState>
      <LiveQuotesSection />
    </>
  );
}

/** Where closing prices come from, when they were and will be loaded, and which securities get none. */
function ClosingPricesSection() {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const navigate = useNavigate();
  const query = useQuoteStatusQuery();
  const writeLock = useWriteLockReason();
  return (
    <PageSection title={t('quoteStatus.closes')} detached>
      <QueryState query={query} loading={<ListSkeleton rows={2} className="px-3.5 pb-4 md:px-5" />} errorClassName="px-3.5 pb-4 md:px-5">
        {({ lastRefresh, nextRefresh, securities }) => {
          const attention = securities.filter((s) => s.needsAttention).length;
          return (
            <div className="px-3.5 pb-4 md:px-5 md:pb-5 space-y-4">
              <p className="text-xs text-fg-muted">{t('quoteStatus.closesHint')}{!nextRefresh && !writeLock && ` ${t('quoteStatus.offHint')}`}</p>
              <DetailFields
                fields={[
                  {
                    label: t('quoteStatus.last'),
                    value: lastRefresh
                      ? `${formatTimestamp(lastRefresh.at, locale)} · ${t('quoteStatus.updated', { count: lastRefresh.updated })}${lastRefresh.failed ? `, ${t('quoteStatus.failed', { count: lastRefresh.failed })}` : ''}`
                      : t('quoteStatus.notYet'),
                  },
                  { label: t('quoteStatus.next'), value: nextRefresh ? formatTimestamp(nextRefresh, locale) : t('quoteStatus.off') },
                ]}
              />
              {attention > 0 && (
                <Notice
                  tone="warning"
                  actions={
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        persistentStore.write(ATTENTION_FILTER_KEY, true);
                        navigate(dataSecurityPath());
                      }}
                    >
                      {t('quoteStatus.show')}
                    </Button>
                  }
                >
                  {t('quoteStatus.needAttention', { count: attention })}
                </Notice>
              )}
            </div>
          );
        }}
      </QueryState>
    </PageSection>
  );
}

/** Switch for live quotes, and what has none. */
function LiveQuotesSection() {
  const { t } = useTranslation();
  const settings = useLiveSettingsQuery();
  const save = useLiveSettingsMutation();
  const { report } = useLiveReport('all', {});
  const offer = useYahooOffer(report?.gaps ?? []);
  const [offerOpen, setOfferOpen] = useState(false);
  const [gapsOpen, setGapsOpen] = useState(false);
  const writeLock = useWriteLockReason();
  const enabled = save.isPending ? save.variables : (settings.data?.enabled ?? false);
  return (
    <PageSection
      title={t('live.title')}
      detached
      aside={
        <Switch
          checked={enabled}
          onCheckedChange={(next) => save.mutate(next)}
          disabled={Boolean(writeLock) || !settings.data || save.isPending}
          title={writeLock}
          label={t(enabled ? 'live.on' : 'live.off')}
        />
      }
    >
      <div className="px-3.5 pb-4 md:px-5 md:pb-5 space-y-2 text-xs text-fg-muted">
        <p>{t('live.hint')}</p>
        <MutationError mutation={save} />
        {enabled && report && report.gaps.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-2">
            <Button size="sm" variant="secondary" onClick={() => setGapsOpen(true)}>
              {t('live.gapCount', { count: report.gaps.length })}
            </Button>
            {offer && (
              <Button size="sm" variant="secondary" onClick={() => setOfferOpen(true)}>
                {t('live.yahoo.open', { count: offer.securities.length })}
              </Button>
            )}
          </div>
        )}
      </div>
      <LiveGapsSheet gaps={report?.gaps ?? []} open={gapsOpen} onOpenChange={setGapsOpen} inSettings />
      <YahooOfferSheet offer={offer} open={offerOpen} onOpenChange={setOfferOpen} />
    </PageSection>
  );
}

/** PP account: the browser's redirect lands on localhost, so its address is pasted back here. */
function PpAccountSection({ data }: { data: QuoteSourcesStatus }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const account = data.ppAccount;
  const pp = data.sources.find((s) => s.kind === 'account');
  const [started, setStarted] = useState(false);
  const [redirect, setRedirect] = useState('');
  const start = useQuoteSourceMutation(() => api.startPpLogin());
  const complete = useQuoteSourceMutation((url: string) => api.completePpLogin(url));
  const check = useQuoteSourceMutation(() => api.checkPpLogin());
  const logout = useQuoteSourceMutation(() => api.logoutPp());
  const writeLock = useWriteLockReason();

  const begin = () => {
    // Open the tab inside the click (popup blockers), then point it at PP's login page.
    const tab = window.open('about:blank', '_blank');
    start.mutate(undefined, {
      onSuccess: ({ authorizeUrl }) => {
        if (tab) tab.location.href = authorizeUrl;
        else window.location.assign(authorizeUrl);
        setStarted(true);
      },
      onError: () => tab?.close(),
    });
  };

  const needed = pp?.securities ?? 0;
  const status = account.loggedIn ? 'ok' : account.expired ? 'expired' : needed > 0 ? 'missing' : 'off';

  return (
    <PageSection title={t('quoteSources.ppAccount')} detached>
      <div className="px-3.5 pb-4 md:px-5 md:pb-5 space-y-4">
        <div className="flex items-start gap-3">
          {status === 'ok' && <CircleCheck className="h-5 w-5 shrink-0 text-positive" aria-hidden="true" />}
          {status === 'expired' && <CircleAlert className="h-5 w-5 shrink-0 text-negative" aria-hidden="true" />}
          {status === 'missing' && <TriangleAlert className="h-5 w-5 shrink-0 text-warning" aria-hidden="true" />}
          {status === 'off' && <LogIn className="h-5 w-5 shrink-0 text-fg-subtle" aria-hidden="true" />}
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium text-fg">
              {status === 'ok'
                ? t('quoteSources.loggedIn')
                : status === 'expired'
                  ? t('quoteSources.loginExpired')
                  : t('quoteSources.notLoggedIn')}
            </div>
            <div className="text-xs text-fg-muted">
              {status === 'ok'
                ? [account.email, planLabel(account.plan, t)].filter(Boolean).join(' · ') || t('quoteSources.ppName')
                : needed > 0
                  ? t('quoteSources.securitiesNeedLogin', { count: needed })
                  : t('quoteSources.loginNotNeeded')}
            </div>
            {status === 'ok' && account.lastCheckAt && (
              <CheckResult
                key={account.lastCheckAt}
                result={account.lastCheckResult}
                at={formatTimestamp(account.lastCheckAt, locale, true)}
              />
            )}
          </div>
        </div>

        {account.loggedIn ? (
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" busy={check.isPending} onClick={() => check.mutate(undefined)}>
              {t('quoteSources.check')}
            </Button>
            <Button
              variant="danger"
              size="sm"
              disabled={Boolean(writeLock)}
              title={writeLock}
              busy={logout.isPending}
              onClick={() => {
                setStarted(false);
                logout.mutate(undefined);
              }}
            >
              {t('quoteSources.logout')}
            </Button>
          </div>
        ) : (
          <ol className="space-y-3">
            <li className="flex items-center gap-3">
              <StepNumber n={1} done={started} />
              <Button size="sm" disabled={Boolean(writeLock)} title={writeLock} busy={start.isPending} onClick={begin}>
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
                {t('quoteSources.login')}
              </Button>
            </li>
            <li className="flex items-start gap-3">
              <StepNumber n={2} done={false} />
              <form
                className="flex-1 min-w-0 space-y-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (redirect.trim()) complete.mutate(redirect.trim(), { onSuccess: () => setRedirect('') });
                }}
              >
                <FormField label={t('quoteSources.pasteLabel')} hint={t('quoteSources.pasteHint')}>
                  {(field) => (
                    <Input
                      {...field}
                      value={redirect}
                      disabled={Boolean(writeLock)}
                      inputMode="url"
                      autoComplete="off"
                      // eslint-disable-next-line no-restricted-syntax -- example of the URL to paste, not language
                      placeholder="http://localhost:49968/success?code=…"
                      onChange={(e) => setRedirect(e.target.value)}
                    />
                  )}
                </FormField>
                <Button type="submit" size="sm" disabled={Boolean(writeLock) || !redirect.trim()} busy={complete.isPending}>
                  {t('quoteSources.connect')}
                </Button>
              </form>
            </li>
          </ol>
        )}
        <MutationError mutation={start} />
        <MutationError mutation={complete} />
        <MutationError mutation={check} />
        <MutationError mutation={logout} />
      </div>
    </PageSection>
  );
}

/** Last login check: result in its color and the exact time, so a click on "Check" visibly lands. */
function CheckResult({ result, at }: { result: string | null; at: string }) {
  const { t } = useTranslation();
  const tone =
    result === 'OK' ? 'text-positive' : result === 'EXPIRED' ? 'text-negative' : 'text-warning';
  const label =
    result === 'OK'
      ? t('quoteSources.checkOk')
      : result === 'EXPIRED'
        ? t('quoteSources.checkExpired')
        : t('quoteSources.checkUnreachable');
  return (
    <div role="status" className="text-[11px] text-fg-subtle">
      <span className={cn('font-medium', tone)}>{label}</span> · {t('quoteSources.checkedAt', { time: at })}
    </div>
  );
}

/** The masked key (monospace) and what is wrong with it, or that there is none. */
function KeyStatus({ source }: { source: QuoteSource }) {
  const { t } = useTranslation();
  const set = source.keys.find((k) => k.set);
  if (!set) return t(source.securities > 0 && source.required ? 'quoteSources.keyMissing' : 'quoteSources.noKey');
  return (
    <>
      {set.hint ? <span className="font-mono">{set.hint}</span> : t('quoteSources.keySet')}
      {source.lastCheck && !source.lastCheck.ok && ` · ${t('quoteSources.keyRejected')}`}
    </>
  );
}

/** PP's `plan` claim: "none" for a free account, otherwise the subscription name. */
function planLabel(plan: string | null, t: (key: string, opts?: Record<string, unknown>) => string): string | null {
  if (!plan || plan.toLowerCase() === 'none') return t('quoteSources.planFree');
  return t('quoteSources.planPaid', { plan });
}

function StepNumber({ n, done }: { n: number; done: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums',
        done ? 'bg-positive/15 text-positive' : 'bg-accent/12 text-accent',
      )}
    >
      {n}
    </span>
  );
}

function ApiKeysSection({ data }: { data: QuoteSourcesStatus }) {
  const { t } = useTranslation();
  const [editingId, setEditingId] = useState<string | null>(null);
  const rows = useMemo(
    () =>
      data.sources
        .filter((s) => s.kind === 'api_key')
        .sort((a, b) => STATE_ORDER[stateOf(a)] - STATE_ORDER[stateOf(b)] || b.securities - a.securities),
    [data],
  );
  const editing = rows.find((s) => s.id === editingId);
  const configured = rows.filter((s) => s.keys.some((k) => k.set)).length;

  const columns = useMemo<DataTableColumn<QuoteSource>[]>(
    () => [
      // Own column, so the provider names line up with their header.
      {
        id: 'state',
        header: '',
        headerClassName: 'w-px !pr-0',
        cellClassName: 'w-px !pr-0',
        cell: (s) => <StateMark state={stateOf(s)} />,
      },
      {
        id: 'name',
        header: t('quoteSources.provider'),
        cell: (s) => <span className="font-medium text-fg">{s.name}</span>,
      },
      {
        id: 'key',
        header: t('quoteSources.key'),
        cellClassName: 'text-xs text-fg-muted',
        cell: (s) => <KeyStatus source={s} />,
      },
      {
        id: 'securities',
        header: t('quoteSources.securities'),
        align: 'right',
        cellClassName: 'tabular-nums text-fg-muted',
        cell: (s) => (s.securities > 0 ? s.securities : '–'),
      },
    ],
    [t],
  );

  return (
    <PageSection title={t('quoteSources.apiKeys')} aside={t('quoteSources.configured', { count: configured })} detached>
      <PagedList
        rows={rows}
        columns={columns}
        getRowKey={(s) => s.id}
        rowType="event"
        onRowClick={(s) => setEditingId(s.id)}
        getRowAriaLabel={(s) => s.name}
        compact
        borderedTop
        renderMobileRow={(s) => ({
          main: (
            <div className="flex items-center gap-2.5 min-w-0">
              <StateMark state={stateOf(s)} />
              <div className="min-w-0">
                <div className="text-sm font-medium text-fg truncate">{s.name}</div>
                {stateOf(s) !== 'unused' && (
                  <div className="text-[11px] text-fg-muted truncate"><KeyStatus source={s} /></div>
                )}
              </div>
            </div>
          ),
          aside:
            s.securities > 0 ? (
              <div className="text-xs text-fg-muted tabular-nums">
                {t('quoteSources.securitiesCount', { count: s.securities })}
              </div>
            ) : undefined,
        })}
      />
      <PrefsImport data={data} />
      {editing && <KeyDialog source={editing} onClose={() => setEditingId(null)} />}
    </PageSection>
  );
}

function KeyDialog({ source, onClose }: { source: QuoteSource; onClose: () => void }) {
  const { t } = useTranslation();
  const [values, setValues] = useState<Record<string, string>>({});
  // The keys' version the dialog was opened with: a change made elsewhere since is a conflict (409 keys-changed), not overwritten.
  const [base, setBase] = useState(source.version);
  const sourcesQuery = useQuoteSourcesQuery();
  const save = useQuoteSourceMutation((keys: Record<string, string>) => api.setQuoteSourceKeys(source.id, keys, base));
  const clear = useQuoteSourceMutation(() => api.clearQuoteSourceKeys(source.id, base));
  const reload = () => {
    save.reset();
    clear.reset();
    void sourcesQuery.refetch().then(({ data }) => {
      const fresh = data?.sources.find((s) => s.id === source.id);
      if (fresh) setBase(fresh.version);
    });
  };
  const check = useQuoteSourceMutation(() => api.checkQuoteSourceKey(source.id));
  const writeLock = useWriteLockReason();
  const [confirmRemove, setConfirmRemove] = useState(false);
  const { locale } = usePortfolio();
  // Enter in a field submits through the Save button, so it shares the button's repeat guard.
  const formId = useId();
  // The dialog keeps the row it was opened with; a check returns the fresh status.
  const current = check.data?.sources.find((s) => s.id === source.id) ?? source;
  const lastCheck = current.lastCheck;
  const anySet = source.keys.some((k) => k.set);
  const changed = Object.fromEntries(Object.entries(values).filter(([, v]) => v.trim()));
  const busy = save.isPending || clear.isPending;
  const submit = () => {
    if (Object.keys(changed).length) save.mutate(changed, { onSuccess: onClose });
  };

  return (
    <BottomSheet
      open
      onOpenChange={(open) => !open && !busy && onClose()}
      title={source.name}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            {t('import.cancel')}
          </Button>
          <Button
            type="submit"
            form={formId}
            disabled={Boolean(writeLock) || clear.isPending || !Object.keys(changed).length}
            title={writeLock}
            busy={save.isPending}
          >
            {t('watchlists.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <form
          id={formId}
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          {source.id === 'COINGECKO' && <p className="text-xs text-fg-muted">{t('quoteSources.coinGeckoHint')}</p>}
          {source.keys.map((k, i) => (
            <FormField
              key={k.key}
              label={t(`quoteSources.keyLabel.${k.key}`, { defaultValue: t('quoteSources.key') })}
              hint={k.set ? t('quoteSources.storedHint', { hint: k.hint }) : undefined}
            >
              {(field) => (
                <Input
                  {...field}
                  type="password"
                  autoFocus={i === 0}
                  autoComplete="off"
                  spellCheck={false}
                  className="font-mono"
                  placeholder={k.hint ?? ''}
                  value={values[k.key] ?? ''}
                  onChange={(e) => setValues((v) => ({ ...v, [k.key]: e.target.value }))}
                />
              )}
            </FormField>
          ))}
          {anySet && source.securities > 0 && (
            <div className="space-y-2">
              <div className="flex items-center gap-3">
                <Button type="button" variant="secondary" size="sm" className="shrink-0" busy={check.isPending} onClick={() => check.mutate(undefined)}>
                  {t('quoteSources.check')}
                </Button>
                {lastCheck && (
                  <div role="status" className="min-w-0 text-[11px] text-fg-subtle">
                    <span className={cn('font-medium', lastCheck.ok ? 'text-positive' : 'text-negative')}>
                      {lastCheck.ok ? t('quoteSources.keyWorks') : t('quoteSources.keyRejected')}
                    </span>{' '}
                    · {t('quoteSources.checkedAt', { time: formatTimestamp(lastCheck.at, locale, true) })}
                    {lastCheck.security && <> · {lastCheck.security}</>}
                  </div>
                )}
              </div>
              {/* The provider's raw answer (HTTP status, URL) as a copyable technical detail under the short line. */}
              {lastCheck && !lastCheck.ok && lastCheck.error && (
                <ErrorDetail text={lastCheck.error} maxHeightClassName="max-h-24" />
              )}
            </div>
          )}
          {source.helpUrl && (
            <a
              href={source.helpUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-xs text-accent hover:underline tap:min-h-11"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              {t('quoteSources.getKey')}
            </a>
          )}
        </form>
        {anySet && (
          <div className="border-t border-border pt-3">
            <Button
              type="button"
              variant="danger"
              size="sm"
              disabled={Boolean(writeLock) || save.isPending}
              title={writeLock}
              onClick={() => setConfirmRemove(true)}
            >
              {t('quoteSources.removeKey')}
            </Button>
            <ConfirmDialog
              open={confirmRemove}
              onOpenChange={setConfirmRemove}
              tone="danger"
              title={t('quoteSources.removeKeyTitle', { name: source.name })}
              description={t('quoteSources.removeKeyHint')}
              confirmLabel={t('quoteSources.removeKey')}
              busy={clear.isPending}
              onConfirm={() => clear.mutate(undefined, { onSuccess: onClose, onError: () => setConfirmRemove(false) })}
            />
          </div>
        )}
        <MutationError mutation={save} onReload={reload} />
        <MutationError mutation={clear} onReload={reload} />
        <MutationError mutation={check} />
      </div>
    </BottomSheet>
  );
}

/** Where the desktop app keeps the keys; mounting the file next to the portfolio imports it at start. */
function PrefsImport({ data }: { data: QuoteSourcesStatus }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const fileInput = useRef<HTMLInputElement>(null);
  const importMutation = useQuoteSourceMutation((file: File) => api.importPpPrefs(file));
  const writeLock = useWriteLockReason();
  const names = (ids: string[]) =>
    ids.map((id) => data.sources.find((s) => s.id === id)?.name ?? id).join(', ');

  return (
      <div className="border-t border-border px-3.5 py-4 md:px-5 space-y-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <input
            ref={fileInput}
            type="file"
            accept=".prefs,text/plain"
            className="hidden"
            aria-hidden="true"
            tabIndex={-1}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) importMutation.mutate(file);
              e.target.value = '';
            }}
          />
          <Button
            variant="secondary"
            size="sm"
            disabled={Boolean(writeLock)}
            title={writeLock}
            busy={importMutation.isPending}
            onClick={() => fileInput.current?.click()}
          >
            <FileUp className="h-4 w-4" aria-hidden="true" />
            {t('quoteSources.importPrefs')}
          </Button>
          {data.prefsFile.importedAt && (
            <span className="text-[11px] text-fg-subtle">
              {t('quoteSources.prefsImportedAt', { date: formatTimestamp(data.prefsFile.importedAt, locale) })}
            </span>
          )}
        </div>

        {importMutation.data && (
          <Notice tone="success" onDismiss={() => importMutation.reset()}>
            {t('quoteSources.imported', { count: importMutation.data.keys, names: names(importMutation.data.imported) })}
          </Notice>
        )}
        <MutationError mutation={importMutation} />

        <details className="group text-xs text-fg-muted">
          <summary className="inline-flex cursor-pointer select-none items-center gap-1 text-accent hover:underline list-none [&::-webkit-details-marker]:hidden">
            <ChevronRight className="h-3.5 w-3.5 transition-transform group-open:rotate-90" aria-hidden="true" />
            {t('quoteSources.whereIsFile')}
          </summary>
          <div className="mt-2.5 space-y-2.5">
            <p>{t('quoteSources.prefsHint')}</p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5">
              {prefsPaths().map(({ os, path, current }) => (
                <div key={os} className={cn('contents', !current && detectedOs && 'opacity-60')}>
                  <dt className={cn('font-medium', current ? 'text-accent' : 'text-fg')}>{os}</dt>
                  {/* Breaks after a path separator, mid-name only when a single name is wider than the line. */}
                  <dd className="font-mono wrap-anywhere">
                    {path.split(/(?<=[/\\])/).flatMap((part, i) => [part, <wbr key={i} />])}
                  </dd>
                </div>
              ))}
            </dl>
            <p>{t('quoteSources.prefsMerge')}</p>
            <p>
              {data.prefsFile.present
                ? t('quoteSources.prefsMounted', { path: data.prefsFile.path })
                : t('quoteSources.prefsMountHint', { path: data.prefsFile.path })}
            </p>
          </div>
        </details>
      </div>
  );
}

type DesktopOs = 'Windows' | 'macOS' | 'Linux';

/** The OS this browser runs on, to list its path first (null on phones and when unknown). */
function detectOs(): DesktopOs | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as Navigator & { userAgentData?: { platform?: string; mobile?: boolean } };
  if (nav.userAgentData?.mobile) return null;
  const p = `${nav.userAgentData?.platform ?? ''} ${navigator.userAgent}`.toLowerCase();
  if (/android|iphone|ipad/.test(p)) return null;
  if (p.includes('win')) return 'Windows';
  if (p.includes('mac')) return 'macOS';
  if (p.includes('linux')) return 'Linux';
  return null;
}

const detectedOs = detectOs();

function prefsPaths(): { os: DesktopOs; path: string; current: boolean }[] {
  const all: { os: DesktopOs; path: string }[] = [
    { os: 'Windows', path: `%LOCALAPPDATA%\\PortfolioPerformance\\workspace\\${PREFS_SUBPATH_WIN}` },
    { os: 'macOS', path: `~/Library/Application Support/name.abuchen.portfolio.product/workspace/${PREFS_SUBPATH}` },
    { os: 'Linux', path: `~/.PortfolioPerformance/workspace/${PREFS_SUBPATH}` },
  ];
  return all
    .map((p) => ({ ...p, current: p.os === detectedOs }))
    .sort((a, b) => Number(b.current) - Number(a.current));
}

const PREFS_SUBPATH = '.metadata/.plugins/org.eclipse.core.runtime/.settings/name.abuchen.portfolio.ui.prefs';
const PREFS_SUBPATH_WIN = PREFS_SUBPATH.replaceAll('/', '\\');
