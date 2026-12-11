import { useCallback, useMemo, useRef, useState } from 'react';
import { ChevronRight, CircleAlert, CircleCheck, ExternalLink, FileUp, LogIn, TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { api } from '@/api/client';
import type { QuoteSource, QuoteSourcesStatus } from '@/api/types';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/Button';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { ModalDialog } from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Notice } from '@/components/ui/Notice';
import { PagedList } from '@/components/ui/PagedList';
import { ListSkeleton, MutationError, QueryState } from '@/components/ui/QueryState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useQuoteSourceMutation, useQuoteSourcesQuery } from '@/hooks/useQueries';
import { cn } from '@/lib/cn';
import { formatTimestamp } from '@/lib/format';

type SourceState = 'missing' | 'ready' | 'unused';

function stateOf(s: QuoteSource): SourceState {
  if (s.securities > 0 && !s.ready) return 'missing';
  if (s.keys.some((k) => k.set) || (s.kind === 'account' && s.ready)) return 'ready';
  return 'unused';
}

const STATE_ORDER: Record<SourceState, number> = { missing: 0, ready: 1, unused: 2 };

function StateMark({ state }: { state: SourceState }) {
  if (state === 'missing') return <TriangleAlert className="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />;
  if (state === 'ready') return <CircleCheck className="h-4 w-4 shrink-0 text-positive" aria-hidden="true" />;
  return <span className="h-4 w-4 shrink-0" aria-hidden="true" />;
}

/**
 * Credentials for Portfolio Performance's quote sources: the PP account login and API keys.
 * PP core still fetches every price; Folio only hands it the credentials. Keys can be typed in or
 * taken over from the desktop app's preferences file.
 */
export function QuoteSourcesPage() {
  const { t } = useTranslation();
  const query = useQuoteSourcesQuery();

  return (
    <Page>
      <PageHeader title={t('quoteSources.title')} />

      <QueryState query={query} loading={<ListSkeleton rows={4} className="p-3.5 md:p-0" />}>
        {(data) => (
          <>
            <PpAccountSection data={data} />
            <PrefsImportSection data={data} />
            <ApiKeysSection data={data} />
          </>
        )}
      </QueryState>
    </Page>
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
                : t('quoteSources.securitiesNeedLogin', { count: needed })}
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
              variant="ghost"
              size="sm"
              className="text-negative hover:text-negative"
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
              <Button size="sm" busy={start.isPending} onClick={begin}>
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
                {t('quoteSources.login')}
              </Button>
            </li>
            <li className={cn('flex items-start gap-3', !started && 'opacity-50')}>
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
                      disabled={!started}
                      inputMode="url"
                      autoComplete="off"
                      placeholder="http://localhost:49968/success?code=…"
                      onChange={(e) => setRedirect(e.target.value)}
                    />
                  )}
                </FormField>
                <Button type="submit" size="sm" disabled={!started || !redirect.trim()} busy={complete.isPending}>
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

const hasKey = (s: QuoteSource) => s.keys.some((k) => k.set);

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
  const [editing, setEditing] = useState<QuoteSource | null>(null);
  const rows = useMemo(
    () =>
      data.sources
        .filter((s) => s.kind === 'api_key')
        .sort((a, b) => STATE_ORDER[stateOf(a)] - STATE_ORDER[stateOf(b)] || b.securities - a.securities),
    [data],
  );
  const configured = rows.filter((s) => s.keys.some((k) => k.set)).length;

  const statusText = useCallback(
    (s: QuoteSource) => {
      const set = s.keys.find((k) => k.set);
      if (set) return set.hint ?? t('quoteSources.keySet');
      return s.securities > 0 && s.required ? t('quoteSources.keyMissing') : t('quoteSources.noKey');
    },
    [t],
  );

  const columns = useMemo<DataTableColumn<QuoteSource>[]>(
    () => [
      {
        id: 'name',
        header: t('quoteSources.provider'),
        cell: (s) => (
          <div className="flex items-center gap-2.5">
            <StateMark state={stateOf(s)} />
            <span className="font-medium text-fg">{s.name}</span>
          </div>
        ),
      },
      {
        id: 'key',
        header: t('quoteSources.key'),
        cellClassName: 'text-xs text-fg-muted',
        cell: (s) => <span className={cn(hasKey(s) && 'font-mono')}>{statusText(s)}</span>,
      },
      {
        id: 'securities',
        header: t('quoteSources.securities'),
        align: 'right',
        cellClassName: 'tabular-nums text-fg-muted',
        cell: (s) => (s.securities > 0 ? s.securities : '–'),
      },
    ],
    [t, statusText],
  );

  return (
    <PageSection title={t('quoteSources.apiKeys')} aside={t('quoteSources.configured', { count: configured })} detached>
      <PagedList
        rows={rows}
        columns={columns}
        getRowKey={(s) => s.id}
        rowType="event"
        onRowClick={setEditing}
        getRowAriaLabel={(s) => s.name}
        compact
        borderedTop
        renderMobileRow={(s) => ({
          main: (
            <div className="flex items-center gap-2.5 min-w-0">
              <StateMark state={stateOf(s)} />
              <div className="min-w-0">
                <div className="text-sm font-medium text-fg truncate">{s.name}</div>
                <div className={cn('text-[11px] text-fg-muted truncate', hasKey(s) && 'font-mono')}>{statusText(s)}</div>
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
      {editing && <KeyDialog source={editing} onClose={() => setEditing(null)} />}
    </PageSection>
  );
}

function KeyDialog({ source, onClose }: { source: QuoteSource; onClose: () => void }) {
  const { t } = useTranslation();
  const [values, setValues] = useState<Record<string, string>>({});
  const save = useQuoteSourceMutation((keys: Record<string, string>) => api.setQuoteSourceKeys(source.id, keys));
  const clear = useQuoteSourceMutation(() => api.clearQuoteSourceKeys(source.id));
  const anySet = source.keys.some((k) => k.set);
  const changed = Object.fromEntries(Object.entries(values).filter(([, v]) => v.trim()));
  const busy = save.isPending || clear.isPending;
  const submit = () => {
    if (Object.keys(changed).length) save.mutate(changed, { onSuccess: onClose });
  };

  return (
    <ModalDialog
      open
      onOpenChange={(open) => !open && !busy && onClose()}
      title={source.name}
      footer={
        <>
          {anySet && (
            <Button
              variant="ghost"
              size="sm"
              className="mr-auto text-negative hover:text-negative"
              disabled={save.isPending}
              busy={clear.isPending}
              onClick={() => clear.mutate(undefined, { onSuccess: onClose })}
            >
              {t('quoteSources.removeKey')}
            </Button>
          )}
          <Button variant="ghost" size="sm" disabled={busy} onClick={onClose}>
            {t('import.cancel')}
          </Button>
          <Button size="sm" disabled={clear.isPending || !Object.keys(changed).length} busy={save.isPending} onClick={submit}>
            {t('watchlists.save')}
          </Button>
        </>
      }
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {source.keys.map((k, i) => (
          <FormField
            key={k.key}
            label={t(`quoteSources.keyLabel.${k.key}`, { defaultValue: t('quoteSources.key') })}
            hint={k.set ? t('quoteSources.storedHint', { hint: k.hint }) : undefined}
          >
            {(field) => (
              <Input
                {...field}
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
        {source.helpUrl && (
          <a
            href={source.helpUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-xs text-accent hover:underline"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            {t('quoteSources.getKey')}
          </a>
        )}
      </form>
      <MutationError mutation={save} />
      <MutationError mutation={clear} />
    </ModalDialog>
  );
}

/** Where the desktop app keeps the keys; mounting the file next to the portfolio imports it at start. */
function PrefsImportSection({ data }: { data: QuoteSourcesStatus }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const fileInput = useRef<HTMLInputElement>(null);
  const importMutation = useQuoteSourceMutation((file: File) => api.importPpPrefs(file));
  const names = (ids: string[]) =>
    ids.map((id) => data.sources.find((s) => s.id === id)?.name ?? id).join(', ');

  return (
    <PageSection title={t('quoteSources.prefsTitle')} detached>
      <div className="px-3.5 pb-4 md:px-5 md:pb-5 space-y-3">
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
          <Button variant="secondary" size="sm" busy={importMutation.isPending} onClick={() => fileInput.current?.click()}>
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
              <dt className="font-medium text-fg">Windows</dt>
              <dd className="font-mono break-all">%LOCALAPPDATA%\PortfolioPerformance\workspace\{PREFS_SUBPATH_WIN}</dd>
              <dt className="font-medium text-fg">macOS</dt>
              <dd className="font-mono break-all">
                ~/Library/Application Support/name.abuchen.portfolio.product/workspace/{PREFS_SUBPATH}
              </dd>
              <dt className="font-medium text-fg">Linux</dt>
              <dd className="font-mono break-all">~/.PortfolioPerformance/workspace/{PREFS_SUBPATH}</dd>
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
    </PageSection>
  );
}

const PREFS_SUBPATH = '.metadata/.plugins/org.eclipse.core.runtime/.settings/name.abuchen.portfolio.ui.prefs';
const PREFS_SUBPATH_WIN = PREFS_SUBPATH.replaceAll('/', '\\');
