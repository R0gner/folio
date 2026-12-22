import { useRef, useState } from 'react';
import { AlertTriangle, Check, Lock, LogOut, RefreshCw, Upload } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { LockedPortfolioFile } from '@/api/types';
import { CategoryFilter } from '@/components/domain/CategoryFilter';
import { FileUnlockSheet } from '@/components/domain/FileUnlock';
import { ScopeSelectItems } from '@/components/domain/ScopeSelectItems';
import { Button } from '@/components/ui/Button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/Select';
import { useAuth } from '@/hooks/useAuth';
import { useHasUnsavedEdits } from '@/hooks/useUnsavedEdits';
import { useScopeOptions } from '@/hooks/useScopeOptions';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useLockedFiles, useRefreshQuotesMutation, useWriteLockReason } from '@/hooks/useQueries';
import { cn } from '@/lib/cn';
import { errorMessage } from '@/lib/errors';
import type { TopBarScope } from '@/lib/routes';

interface ControlLayoutProps {
  layout: 'desktop' | 'mobile';
  onOpenImport?: () => void;
  /** Desktop top bar: which portfolio controls the page gets (`topBarScope`); default all. */
  scope?: TopBarScope;
}

/** Desktop header filters; phones get the same choices as levels of `MobileFilterSheet`. */
function FilterControls({ filters }: { filters: boolean }) {
  const { t } = useTranslation();
  const { files, selectedFileId, setSelectedFileId, depotFilter, setDepotFilter } = usePortfolio();
  const { groups, nameOf } = useScopeOptions();
  const unsaved = useHasUnsavedEdits();
  const locked = useLockedFiles();
  const [unlocking, setUnlocking] = useState<LockedPortfolioFile | null>(null);
  const opensUnlock = useRef(false);
  const fileSwitcher = files.length + locked.length > 1 && selectedFileId !== null;
  if (!fileSwitcher && !filters) return null;

  return (
    <>
      {/* The names give way when the bar is full, so that no button behind them leaves the screen. */}
      <div className="flex min-w-0 items-center gap-2">
        {fileSwitcher && (
          <Select
            value={selectedFileId}
            onValueChange={(id) => {
              const file = locked.find((f) => f.id === id);
              opensUnlock.current = Boolean(file);
              if (file) setUnlocking(file);
              else setSelectedFileId(id);
            }}
            disabled={unsaved}
          >
            <SelectTrigger
              size="sm"
              aria-label={t('controls.portfolioFile')}
              title={unsaved ? t('controls.fileLockedUnsaved') : undefined}
              className="min-w-0 max-w-24 lg:max-w-[170px]"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent
              onCloseAutoFocus={(e) => {
                // The password field takes the focus, not the closed switcher.
                if (opensUnlock.current) e.preventDefault();
                opensUnlock.current = false;
              }}
            >
              {files.map((f) => (
                <SelectItem key={f.id} value={f.id}>
                  {f.name}
                </SelectItem>
              ))}
              {locked.map((f) => (
                <SelectItem key={f.id} value={f.id}>
                  <span className="flex items-center gap-1.5 text-fg-muted">
                    <Lock className="h-3.5 w-3.5 shrink-0" role="img" aria-label={t('fileUnlock.locked')} />
                    {f.name}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <FileUnlockSheet file={unlocking} onClose={() => setUnlocking(null)} />

        {filters && (
        <>
        <Select value={depotFilter} onValueChange={setDepotFilter}>
          <SelectTrigger
            size="sm"
            aria-label={t('controls.depotFilter')}
            title={depotFilter === 'all' ? undefined : (nameOf(depotFilter) ?? undefined)}
            className="min-w-0 max-w-28 lg:max-w-[200px]"
          >
            <SelectValue placeholder={t('controls.allDepots')} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t('controls.allDepots')}</SelectItem>
            {groups.length > 0 && <SelectSeparator />}
            <ScopeSelectItems groups={groups} />
          </SelectContent>
        </Select>

        <CategoryFilter />
        </>
        )}
      </div>
      <div className="h-4 w-px shrink-0 bg-border" aria-hidden="true" />
    </>
  );
}

export function SettingsControls({ layout, onOpenImport, scope = 'analysis' }: ControlLayoutProps) {
  const { t } = useTranslation();
  const { authMode, logout } = useAuth();
  const { selectedFileId } = usePortfolio();
  const refreshMutation = useRefreshQuotesMutation();

  const writeLock = useWriteLockReason();
  const isMobile = layout === 'mobile';

  const failedCount = refreshMutation.data?.failedSecurities ?? 0;
  // Not asked at all: no failure, but no new prices either.
  const lockedCount = refreshMutation.data?.missingCredentials ?? 0;
  const refresh = refreshMutation.isPending
    ? 'busy'
    : refreshMutation.isError
      ? 'failed'
      : refreshMutation.isSuccess
        ? failedCount + lockedCount > 0 ? 'partial' : 'done'
        : 'idle';
  const refreshLabel = {
    busy: t('controls.refreshingQuotes'),
    failed: t('controls.quotesRefreshFailed'),
    partial: [
      failedCount > 0 && t('controls.quotesPartlyRefreshed', { count: failedCount }),
      lockedCount > 0 && t('controls.quotesNotAsked', { count: lockedCount }),
    ].filter(Boolean).join(', '),
    done: t('controls.quotesRefreshed'),
    idle: t('controls.refreshQuotes'),
  }[refresh];
  const refreshDetail = refresh === 'failed' ? errorMessage(refreshMutation.error) : undefined;
  // The label stays fixed so the header never jumps; the state shows in the icon, tooltip and status line.
  // Only a failure keeps its text visible: that is the state that must stand out. The full-width phone button has
  // no tooltip and room for every state.
  const refreshTitle = refresh === 'idle' ? refreshLabel : [refreshLabel, refreshDetail].filter(Boolean).join(': ');

  return (
    <div className={cn(isMobile ? 'flex flex-col gap-4' : 'flex shrink-0 items-center gap-2')}>
      {/* Import PDF / CSV (disabled in demo / read-only mode, never hidden on portfolio pages) */}
      {onOpenImport && scope !== 'app' && (
        <Button
          variant="secondary"
          size={isMobile ? 'lg' : 'sm'}
          onClick={onOpenImport}
          disabled={Boolean(writeLock) || !selectedFileId}
          aria-label={t('controls.import')}
          title={writeLock ?? t('import.title')}
          className={cn(isMobile && 'w-full h-11')}
        >
          <Upload className="h-3.5 w-3.5" />
          <span className={cn(!isMobile && 'hidden xl:inline')}>{t('controls.import')}</span>
        </Button>
      )}

      {/* Manual EoD Quote Refresh (disabled in demo / read-only mode) */}
      {scope !== 'app' && (
      <Button
        variant="secondary"
        size={isMobile ? 'lg' : 'sm'}
        onClick={() => {
          if (!writeLock) refreshMutation.mutate();
        }}
        disabled={Boolean(writeLock) || !selectedFileId}
        busy={refreshMutation.isPending}
        aria-label={t('controls.refreshQuotes')}
        title={writeLock ?? refreshTitle}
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
          {refresh === 'failed' || isMobile ? refreshLabel : t('controls.refreshQuotes')}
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

export function GlobalControls({ layout, onOpenImport, scope = 'analysis' }: ControlLayoutProps) {
  return (
    <div
      className={cn(
        layout === 'mobile'
          ? 'flex flex-col gap-4'
          : 'flex min-w-0 items-center gap-2 lg:gap-3 justify-end',
      )}
    >
      {layout === 'desktop' && scope !== 'app' && <FilterControls filters={scope === 'analysis'} />}
      <SettingsControls layout={layout} onOpenImport={onOpenImport} scope={scope} />
    </div>
  );
}
