import { useContext, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { useCanWrite } from '@/hooks/useQueries';
import { dataDashboardPath } from '@/lib/routes';
import { WidgetDashboardContext } from './widgetScope';

/** Why a tile shows nothing (its depot is gone, its type unknown, …), with the way to where that is changed. */
export function WidgetMessage({ children, action }: { children: ReactNode; /** Instead of the edit button; null: none. */ action?: ReactNode }) {
  const { t } = useTranslation();
  const canWrite = useCanWrite();
  const dashboardId = useContext(WidgetDashboardContext);
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 px-4 pt-1 pb-5 text-center">
      <p className="max-w-sm text-xs text-fg-muted break-words">{children}</p>
      {action !== undefined
        ? action
        : canWrite && dashboardId && (
          <Button variant="secondary" size="sm" asChild>
            <Link to={dataDashboardPath(dashboardId)} state={{ fromDashboard: true }}>{t('dashboards.edit')}</Link>
          </Button>
        )}
    </div>
  );
}
