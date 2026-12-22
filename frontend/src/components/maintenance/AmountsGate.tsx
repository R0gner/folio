import { EyeOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/Button';
import { usePortfolio } from '@/hooks/usePortfolioContext';

/**
 * Stands in for the editor of a stored object with amounts while amounts are hidden: fields hold the real
 * numbers, so they stay closed until the user shows amounts again. Masks for new objects have no need for it.
 */
export function AmountsGate({ title, variant = 'pane' }: { title: string; variant?: 'pane' | 'detail' }) {
  const { t } = useTranslation();
  const { setAmountsHidden } = usePortfolio();
  return (
    <>
      {variant === 'detail' && <PageHeader variant="detail" title={title} />}
      <PageSection>
        {variant === 'pane' && (
          <div className="px-3.5 pt-3 md:px-5 md:pt-4">
            <PageHeader variant="pane" title={title} />
          </div>
        )}
        <div className="flex flex-col items-center px-4 py-12 text-center">
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-surface-hover text-fg-subtle">
            <EyeOff className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="text-sm font-medium text-fg">{t('controls.amountsHidden')}</p>
          <p className="mt-1 max-w-sm text-xs text-fg-muted">{t('controls.amountsHiddenHint')}</p>
          <Button className="mt-4" onClick={() => setAmountsHidden(false)}>
            {t('controls.showAmounts')}
          </Button>
        </div>
      </PageSection>
    </>
  );
}
