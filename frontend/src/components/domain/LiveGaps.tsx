import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import type { LiveGap } from '@/api/types';
import { Button } from '@/components/ui/Button';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { BottomSheet } from '@/components/ui/Dialog';
import { PagedList } from '@/components/ui/PagedList';
import { useOpenSecurity } from '@/hooks/useAppNavigation';
import { useCanWrite } from '@/hooks/useQueries';
import { dataSecurityPath, securityPath, settingsPath } from '@/lib/routes';

/** Securities without a live quote, each with the reason. A row opens where its quote sources are set. */
function LiveGapList({ gaps, onOpen }: { gaps: readonly LiveGap[]; onOpen?: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const openSecurity = useOpenSecurity();
  const canWrite = useCanWrite();
  const columns = useMemo<DataTableColumn<LiveGap>[]>(
    () => [
      { id: 'name', header: t('transactions.security'), fill: true, cell: (g) => <span className="block truncate font-medium text-fg">{g.name}</span> },
      { id: 'reason', header: t('live.reason'), cellClassName: 'text-xs text-fg-muted whitespace-nowrap', cell: (g) => t(`live.gap.${g.reason}`) },
    ],
    [t],
  );
  return (
    <PagedList
      rows={gaps}
      columns={columns}
      getRowKey={(g) => g.securityUuid}
      rowType="object"
      getRowHref={(g) => (canWrite ? dataSecurityPath(g.securityUuid, 'quotes') : securityPath(g.securityUuid))}
      onRowClick={(g) => {
        onOpen?.();
        if (canWrite) navigate(dataSecurityPath(g.securityUuid, 'quotes'));
        else openSecurity(g.securityUuid);
      }}
      getRowAriaLabel={(g) => g.name}
      compact
      borderedTop
      renderMobileRow={(g) => ({
        main: (
          <div className="min-w-0 text-left">
            <div className="text-sm font-medium text-fg truncate">{g.name}</div>
            <div className="text-[11px] text-fg-muted">{t(`live.gap.${g.reason}`)}</div>
          </div>
        ),
      })}
    />
  );
}

/** What the total value counts with its last closing price. `inSettings`: opened from there, so no way back to it. */
export function LiveGapsSheet({
  gaps,
  open,
  onOpenChange,
  inSettings,
}: {
  gaps: readonly LiveGap[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  inSettings?: boolean;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const close = () => onOpenChange(false);
  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title={t('live.gapsTitle')}
      footer={
        !inSettings && (
          <Button
            variant="secondary"
            className="w-full"
            onClick={() => {
              close();
              navigate(settingsPath('quote-sources'));
            }}
          >
            {t('notices.toQuoteSources')}
          </Button>
        )
      }
    >
      <p className="pb-3 text-sm text-fg-muted">{t('live.gapsHint')}</p>
      <div className="-mx-5">
        <LiveGapList gaps={gaps} onOpen={close} />
      </div>
    </BottomSheet>
  );
}
