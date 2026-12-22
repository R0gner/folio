import { ChevronRight, Lock } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { LockedPortfolioFile } from '@/api/types';
import { FileUnlockForm } from '@/components/domain/FileUnlock';
import { Card } from '@/components/ui/Card';
import { FolioLogo } from '@/components/ui/FolioLogo';
import { useOpenSection } from '@/hooks/useAppNavigation';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useLockedFiles } from '@/hooks/useQueries';

/** The file used last is locked: asks for its password instead of showing the numbers of another file. */
export function LockedFileScreen({ file }: { file: LockedPortfolioFile }) {
  const { t } = useTranslation();
  const { files, setSelectedFileId, locale } = usePortfolio();
  const locked = useLockedFiles();
  const openSection = useOpenSection();
  const others = [
    ...files.map((f) => ({ ...f, isLocked: false })),
    ...locked.filter((f) => f.id !== file.id).map((f) => ({ ...f, isLocked: true })),
  ].sort((a, b) => a.name.localeCompare(b.name, locale));

  return (
    <main className="min-h-screen flex items-center justify-center bg-bg px-4 py-8">
      <div className="w-full max-w-sm space-y-5">
        <Card className="p-6">
          <div className="flex flex-col items-center text-center mb-6">
            <FolioLogo className="h-11 w-11 mb-3" />
            <h1 className="max-w-full text-lg font-semibold tracking-tight text-fg wrap-anywhere">{file.name}</h1>
            <p className="text-xs text-fg-muted mt-1">{t('fileUnlock.lockedDesc')}</p>
          </div>
          <FileUnlockForm file={file} />
        </Card>
        {others.length > 0 && (
          <Card className="overflow-hidden">
            <h2 className="px-4 pt-3.5 pb-2 text-xs font-medium text-fg-muted">{t('fileUnlock.useOther')}</h2>
            <ul className="divide-y divide-border border-t border-border">
              {others.map((other) => (
                <li key={other.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedFileId(other.id);
                      openSection('/');
                    }}
                    className="flex min-h-11 w-full cursor-pointer items-center gap-2 px-4 py-2.5 text-left text-sm text-fg hover:bg-surface-hover focus:outline-none focus-visible:bg-surface-hover"
                  >
                    <span className="min-w-0 flex-1 wrap-anywhere">{other.name}</span>
                    {other.isLocked && (
                      <Lock className="h-3.5 w-3.5 shrink-0 text-fg-muted" role="img" aria-label={t('fileUnlock.locked')} />
                    )}
                    <ChevronRight className="h-4 w-4 shrink-0 text-fg-subtle" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </main>
  );
}
