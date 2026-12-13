import { AlertTriangle, Check, LogOut, RefreshCw, Upload } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { IS_DEMO_MODE } from '@/api/client';
import { CategoryFilter } from '@/components/domain/CategoryFilter';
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
import { useScopeOptions } from '@/hooks/useScopeOptions';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import {
  useHealthQuery,
  useRefreshQuotesMutation,
} from '@/hooks/useQueries';
import { cn } from '@/lib/cn';
import { errorMessage } from '@/lib/errors';

interface ControlLayoutProps {
  layout: 'desktop' | 'mobile';
  onOpenImport?: () => void;
}

/** Desktop header filters; phones get the same choices as levels of `MobileFilterSheet`. */
function FilterControls() {
  const { t } = useTranslation();
  const { files, selectedFileId, setSelectedFileId, depotFilter, setDepotFilter } = usePortfolio();
  const { portfolios, accounts } = useScopeOptions();

  return (
    <div className="flex items-center gap-2">
      {/* File switcher: rendered ONLY when >1 portfolio file exists */}
      {files.length > 1 && selectedFileId && (
        <Select value={selectedFileId} onValueChange={setSelectedFileId}>
          <SelectTrigger aria-label={t('controls.portfolioFile')} className="max-w-[170px]">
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
      )}

      <Select value={depotFilter} onValueChange={setDepotFilter}>
        <SelectTrigger aria-label={t('controls.depotFilter')} className="max-w-[200px]">
          <SelectValue placeholder={t('controls.allDepots')} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{t('controls.allDepots')}</SelectItem>
          {portfolios.length > 0 && (
            <>
              <SelectSeparator />
              <SelectGroup>
                <SelectLabel>{t('nav.holdings')}</SelectLabel>
                {portfolios.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </>
          )}
          {accounts.length > 0 && (
            <>
              <SelectSeparator />
              <SelectGroup>
                <SelectLabel>{t('overview.cash')}</SelectLabel>
                {accounts.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </>
          )}
        </SelectContent>
      </Select>

      <CategoryFilter />
    </div>
  );
}

export function SettingsControls({ layout, onOpenImport }: ControlLayoutProps) {
  const { t } = useTranslation();
  const { authMode, logout } = useAuth();
  const { selectedFileId } = usePortfolio();
  const healthQuery = useHealthQuery();
  const refreshMutation = useRefreshQuotesMutation();

  const isReadOnly = IS_DEMO_MODE || Boolean(healthQuery.data?.readOnly);
  const isMobile = layout === 'mobile';

  const failedCount = refreshMutation.data?.failedSecurities ?? 0;
  const refresh = refreshMutation.isPending
    ? 'busy'
    : refreshMutation.isError
      ? 'failed'
      : refreshMutation.isSuccess
        ? failedCount > 0 ? 'partial' : 'done'
        : 'idle';
  const refreshLabel = {
    busy: t('controls.refreshingQuotes'),
    failed: t('controls.quotesRefreshFailed'),
    partial: t('controls.quotesPartlyRefreshed', { count: failedCount }),
    done: t('controls.quotesRefreshed'),
    idle: t('controls.refreshQuotes'),
  }[refresh];
  const refreshDetail = refresh === 'failed' ? errorMessage(refreshMutation.error) : undefined;
  // The label stays fixed so the header never jumps; the state shows in the icon, tooltip and status line.
  // Only a failure keeps its text visible: that is the state that must stand out.
  const refreshTitle = refresh === 'idle' ? refreshLabel : [refreshLabel, refreshDetail].filter(Boolean).join(': ');

  return (
    <div className={cn(isMobile ? 'flex flex-col gap-4' : 'flex items-center gap-2')}>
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

      {/* Manual EoD Quote Refresh (hidden in read-only mode like Import; the demo explains itself) */}
      {(IS_DEMO_MODE || !isReadOnly) && (
        <Button
          variant="secondary"
          size={isMobile ? 'lg' : 'sm'}
          onClick={() => {
            if (!isReadOnly) refreshMutation.mutate();
          }}
          disabled={isReadOnly || !selectedFileId}
          busy={refreshMutation.isPending}
          aria-label={IS_DEMO_MODE ? t('controls.demoRefreshDisabled') : t('controls.refreshQuotes')}
          title={IS_DEMO_MODE ? t('controls.demoRefreshDisabled') : refreshTitle}
          className={cn(isMobile && 'w-full h-11')}
        >
          {refresh === 'done' ? (
            <Check className="h-3.5 w-3.5 text-positive" />
          ) : refresh === 'partial' ? (
            <AlertTriangle className="h-3.5 w-3.5 text-warning" />
          ) : refresh === 'failed' ? (
            <AlertTriangle className="h-3.5 w-3.5 text-negative" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" />
          )}
          <span className={cn(!isMobile && 'hidden xl:inline', refresh === 'failed' && 'text-negative')}>
            {refresh === 'failed' ? refreshLabel : t('controls.refreshQuotes')}
          </span>
        </Button>
      )}
      {/* Announces the result: the label above stays fixed (and is hidden on narrower desktops) */}
      <span role="status" className="sr-only">
        {refresh === 'idle' || refresh === 'busy' ? '' : [refreshLabel, refreshDetail].filter(Boolean).join(': ')}
      </span>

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
      {layout === 'desktop' && (
        <>
          <FilterControls />
          <div className="h-4 w-px bg-border" aria-hidden="true" />
        </>
      )}
      <SettingsControls layout={layout} onOpenImport={onOpenImport} />
    </div>
  );
}
