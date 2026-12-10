import { AlertCircle, Inbox, RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';

export function ErrorBanner({
  message,
  onRetry,
}: {
  message?: string;
  onRetry?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Card
      role="alert"
      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-negative/40 bg-negative-bg p-4"
    >
      <div className="flex items-start gap-2.5">
        <AlertCircle className="h-4 w-4 text-negative shrink-0 mt-0.5" />
        <div className="text-sm">
          <p className="font-medium text-fg">{t('common.error')}</p>
          {message && <p className="text-xs text-fg-muted mt-0.5">{message}</p>}
        </div>
      </div>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          <RefreshCw className="h-3.5 w-3.5" />
          {t('common.retry')}
        </Button>
      )}
    </Card>
  );
}

export function EmptyState({
  title,
  description,
}: {
  title: string;
  description?: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
      <div className="flex h-11 w-11 items-center justify-center rounded-full bg-surface-hover text-fg-subtle mb-3">
        <Inbox className="h-5 w-5" />
      </div>
      <p className="text-sm font-medium text-fg">{title}</p>
      {description && <p className="text-xs text-fg-muted mt-1 max-w-sm">{description}</p>}
    </div>
  );
}
