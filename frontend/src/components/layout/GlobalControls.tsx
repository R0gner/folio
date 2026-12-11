import { useMemo } from 'react';
import { Check, LogOut, Moon, RefreshCw, Sun, Upload } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { IS_DEMO_MODE } from '@/api/client';
import type { TaxonomyCategory } from '@/api/types';
import { Button } from '@/components/ui/Button';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/Select';
import { useAuth } from '@/hooks/useAuth';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import {
  useAccountsQuery,
  useHealthQuery,
  useRefreshQuotesMutation,
  useTaxonomyTreeQuery,
} from '@/hooks/useQueries';
import { cn } from '@/lib/cn';

const COMMON_CURRENCIES = ['EUR', 'USD', 'CHF', 'GBP', 'JPY', 'CAD', 'AUD'];
const ALL_CATEGORIES = '__all__';
/** PP's pseudo category for unclassified holdings; not a filterable category. */
const UNASSIGNED_ID = '$unassigned$';

function flattenCategories(
  categories: TaxonomyCategory[],
  depth: number,
): { id: string; name: string; depth: number }[] {
  return categories.filter((c) => c.id !== UNASSIGNED_ID).flatMap((c) => [
    { id: c.id, name: c.name, depth },
    ...flattenCategories(c.children, depth + 1),
  ]);
}

interface ControlLayoutProps {
  layout: 'desktop' | 'mobile';
  onOpenImport?: () => void;
}

export function FilterControls({ layout }: ControlLayoutProps) {
  const { t } = useTranslation();
  const {
    files,
    selectedFileId,
    selectedFile,
    setSelectedFileId,
    depotFilter,
    setDepotFilter,
    categoryFilter,
    setCategoryFilter,
    currency,
    setCurrency,
  } = usePortfolio();

  const { data: accountsData } = useAccountsQuery();
  const { data: taxonomyData } = useTaxonomyTreeQuery();
  const categoryGroups = useMemo(
    () =>
      (taxonomyData?.taxonomies ?? [])
        .map((tax) => ({ id: tax.id, name: tax.name, categories: flattenCategories(tax.categories, 0) }))
        .filter((group) => group.categories.length > 0),
    [taxonomyData],
  );

  const currencies = useMemo(() => {
    const set = new Set<string>(COMMON_CURRENCIES);
    if (selectedFile?.baseCurrency) set.add(selectedFile.baseCurrency);
    if (accountsData?.accounts) {
      for (const acc of accountsData.accounts) {
        if (acc.currency) set.add(acc.currency);
      }
    }
    return Array.from(set);
  }, [selectedFile, accountsData]);

  const isMobile = layout === 'mobile';

  return (
    <div className={cn(isMobile ? 'flex flex-col gap-4' : 'flex items-center gap-2')}>
      {/* File switcher: rendered ONLY when >1 portfolio file exists */}
      {files.length > 1 && selectedFileId && (
        <div className={cn(isMobile && 'space-y-1.5')}>
          {isMobile && (
            <span className="text-xs font-medium text-fg-muted">{t('controls.portfolioFile')}</span>
          )}
          <Select value={selectedFileId} onValueChange={setSelectedFileId}>
            <SelectTrigger
              aria-label={t('controls.portfolioFile')}
              className={cn(isMobile ? 'w-full h-11' : 'max-w-[170px]')}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {files.map((f) => (
                <SelectItem key={f.id} value={f.id}>
                  {f.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {/* Depot / Account Filter */}
      <div className={cn(isMobile && 'space-y-1.5')}>
        {isMobile && (
          <span className="text-xs font-medium text-fg-muted">{t('controls.depotFilter')}</span>
        )}
        <Select value={depotFilter} onValueChange={setDepotFilter}>
          <SelectTrigger
            aria-label={t('controls.depotFilter')}
            className={cn(isMobile ? 'w-full h-11' : 'max-w-[200px]')}
          >
            <SelectValue placeholder={t('controls.allDepots')} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t('controls.allDepots')}</SelectItem>
            {accountsData && accountsData.portfolios.length > 0 && (
              <>
                <SelectSeparator />
                <SelectGroup>
                  <SelectLabel>{t('nav.holdings')}</SelectLabel>
                  {accountsData.portfolios
                    .filter((p) => !p.retired)
                    .map((p) => (
                      <SelectItem key={p.uuid} value={p.uuid}>
                        {p.name}
                      </SelectItem>
                    ))}
                </SelectGroup>
              </>
            )}
            {accountsData && accountsData.accounts.length > 0 && (
              <>
                <SelectSeparator />
                <SelectGroup>
                  <SelectLabel>{t('overview.cash')}</SelectLabel>
                  {accountsData.accounts
                    .filter((a) => !a.retired)
                    .map((a) => (
                      <SelectItem key={a.uuid} value={a.uuid}>
                        {a.name} ({a.currency})
                      </SelectItem>
                    ))}
                </SelectGroup>
              </>
            )}
          </SelectContent>
        </Select>
      </div>

      {/* Category filter: narrows every view to the securities of one taxonomy category */}
      {categoryGroups.length > 0 && (
        <div className={cn(isMobile && 'space-y-1.5')}>
          {isMobile && (
            <span className="text-xs font-medium text-fg-muted">{t('controls.categoryFilter')}</span>
          )}
          <Select
            value={categoryFilter ?? ALL_CATEGORIES}
            onValueChange={(v) => setCategoryFilter(v === ALL_CATEGORIES ? null : v)}
          >
            <SelectTrigger
              aria-label={t('controls.categoryFilter')}
              className={cn(isMobile ? 'w-full h-11' : 'max-w-[180px]', categoryFilter && 'border-accent text-accent')}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_CATEGORIES}>{t('controls.allCategories')}</SelectItem>
              {categoryGroups.map((group) => (
                <SelectGroup key={group.id}>
                  <SelectSeparator />
                  <SelectLabel>{group.name}</SelectLabel>
                  {group.categories.map((c) => (
                    <SelectItem key={c.id} value={`${group.id}:${c.id}`} style={{ paddingLeft: `${1.75 + c.depth * 0.75}rem` }}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {/* Reporting Currency */}
      <div className={cn(isMobile && 'space-y-1.5')}>
        {isMobile && (
          <span className="text-xs font-medium text-fg-muted">{t('controls.currency')}</span>
        )}
        <Select value={currency} onValueChange={setCurrency}>
          <SelectTrigger
            aria-label={t('controls.currency')}
            className={cn(isMobile ? 'w-full h-11' : 'w-[78px]')}
          >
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
      </div>
    </div>
  );
}

export function SettingsControls({ layout, onOpenImport }: ControlLayoutProps) {
  const { t } = useTranslation();
  const { authMode, logout } = useAuth();
  const { selectedFileId, theme, toggleTheme, locale, setLocale } = usePortfolio();
  const healthQuery = useHealthQuery();
  const refreshMutation = useRefreshQuotesMutation();

  const isReadOnly = IS_DEMO_MODE || Boolean(healthQuery.data?.readOnly);
  const isMobile = layout === 'mobile';

  return (
    <div className={cn(isMobile ? 'flex flex-col gap-4' : 'flex items-center gap-2')}>
      {/* Language Toggle (EN / DE) */}
      <div className={cn(isMobile ? 'flex items-center justify-between' : 'flex items-center')}>
        {isMobile && (
          <span className="text-xs font-medium text-fg-muted">{t('controls.language')}</span>
        )}
        <div
          role="group"
          aria-label={t('controls.language')}
          className="inline-flex rounded-lg border border-border bg-surface p-0.5"
        >
          <button
            type="button"
            onClick={() => setLocale('en')}
            aria-pressed={locale === 'en'}
            className={cn(
              'px-2.5 py-1.5 md:px-2 md:py-1 text-xs font-medium rounded-md transition-colors cursor-pointer',
              locale === 'en' ? 'bg-accent/15 text-accent' : 'text-fg-muted hover:text-fg',
            )}
          >
            EN
          </button>
          <button
            type="button"
            onClick={() => setLocale('de')}
            aria-pressed={locale === 'de'}
            className={cn(
              'px-2.5 py-1.5 md:px-2 md:py-1 text-xs font-medium rounded-md transition-colors cursor-pointer',
              locale === 'de' ? 'bg-accent/15 text-accent' : 'text-fg-muted hover:text-fg',
            )}
          >
            DE
          </button>
        </div>
      </div>

      {/* Theme Toggle */}
      <div className={cn(isMobile && 'flex items-center justify-between')}>
        {isMobile && (
          <span className="text-xs font-medium text-fg-muted">{t('controls.theme')}</span>
        )}
        <Button
          variant="secondary"
          size={isMobile ? 'default' : 'iconSm'}
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? t('controls.lightMode') : t('controls.darkMode')}
          title={theme === 'dark' ? t('controls.lightMode') : t('controls.darkMode')}
          className={cn(isMobile && 'h-11')}
        >
          {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          {isMobile && (
            <span>{theme === 'dark' ? t('controls.lightMode') : t('controls.darkMode')}</span>
          )}
        </Button>
      </div>

      {/* Import PDF / CSV (hidden cleanly in Demo Mode or Read-Only mode) */}
      {!isReadOnly && onOpenImport && (
        <Button
          variant="secondary"
          size={isMobile ? 'lg' : 'sm'}
          onClick={onOpenImport}
          disabled={!selectedFileId}
          aria-label={t('controls.import')}
          title={t('import.title')}
          className={cn(isMobile && 'w-full h-11')}
        >
          <Upload className="h-3.5 w-3.5" />
          <span className={cn(!isMobile && 'hidden xl:inline')}>{t('controls.import')}</span>
        </Button>
      )}

      {/* Manual EoD Quote Refresh */}
      <Button
        variant="secondary"
        size={isMobile ? 'lg' : 'sm'}
        onClick={() => {
          if (!isReadOnly) refreshMutation.mutate();
        }}
        disabled={isReadOnly || !selectedFileId}
        busy={refreshMutation.isPending}
        aria-label={IS_DEMO_MODE ? t('controls.demoRefreshDisabled') : t('controls.refreshQuotes')}
        title={IS_DEMO_MODE ? t('controls.demoRefreshDisabled') : t('controls.refreshQuotes')}
        className={cn(isMobile && 'w-full h-11')}
      >
        {refreshMutation.isSuccess && !refreshMutation.isPending ? (
          <Check className="h-3.5 w-3.5 text-positive" />
        ) : (
          <RefreshCw className="h-3.5 w-3.5" />
        )}
        <span className={cn(!isMobile && 'hidden xl:inline')}>
          {refreshMutation.isPending
            ? t('controls.refreshingQuotes')
            : refreshMutation.isSuccess
              ? t('controls.quotesRefreshed')
              : t('controls.refreshQuotes')}
        </span>
      </Button>

      {/* Logout (only when password auth is active) */}
      {authMode === 'password' && (
        <Button
          variant="ghost"
          size={isMobile ? 'lg' : 'iconSm'}
          onClick={() => void logout()}
          aria-label={t('controls.logout')}
          title={t('controls.logout')}
          className={cn(isMobile && 'w-full h-11')}
        >
          <LogOut className="h-3.5 w-3.5" />
          {isMobile && <span>{t('controls.logout')}</span>}
        </Button>
      )}
    </div>
  );
}

export function GlobalControls({ layout, onOpenImport }: ControlLayoutProps) {
  return (
    <div
      className={cn(
        layout === 'mobile'
          ? 'flex flex-col gap-4'
          : 'flex items-center gap-3 flex-wrap justify-end',
      )}
    >
      <FilterControls layout={layout} />
      {layout === 'desktop' && <div className="h-4 w-px bg-border" aria-hidden="true" />}
      <SettingsControls layout={layout} onOpenImport={onOpenImport} />
    </div>
  );
}
