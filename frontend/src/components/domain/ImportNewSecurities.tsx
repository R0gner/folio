import { useState } from 'react';
import { ArrowRight, Check, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ImportResponse, InstrumentMetadata } from '@/api/types';
import { SecurityPickerSheet } from '@/components/domain/SecurityPicker';
import { Button } from '@/components/ui/Button';
import { PagedList } from '@/components/ui/PagedList';

type NewSecurity = ImportResponse['newSecurities'][number];

interface ImportNewSecuritiesProps {
  securities: readonly NewSecurity[];
  instruments: readonly InstrumentMetadata[] | undefined;
  disabled: boolean;
  /** `null`: the import creates it. */
  onAssign: (key: string, uuid: string | null) => void;
  /** Leaves for the online search. */
  onSearch: (security: NewSecurity, text: string) => void;
}

const nameOf = (s: NewSecurity) => s.name || s.isin || s.wkn || s.ticker || '—';

/** Securities only the documents know: the import creates them, or books on one of the file chosen here. */
export function ImportNewSecurities({ securities, instruments, disabled, onAssign, onSearch }: ImportNewSecuritiesProps) {
  const { t } = useTranslation();
  const [picking, setPicking] = useState<NewSecurity | null>(null);
  const assignedName = (s: NewSecurity) =>
    s.securityUuid && (instruments?.find((i) => i.uuid === s.securityUuid)?.name ?? '…');
  const assign = (key: string, uuid: string | null) => {
    setPicking(null);
    onAssign(key, uuid);
  };
  return (
    <section className="rounded-lg border border-border overflow-hidden" aria-labelledby="import-new-securities">
      <div className="px-3 py-2.5">
        <h3 id="import-new-securities" className="text-xs font-semibold text-fg">
          {t('import.newSecurities')}
        </h3>
        <p className="mt-0.5 text-xs text-fg-muted">{t('import.newSecuritiesHint')}</p>
      </div>
      <PagedList
        rows={securities}
        rowType="event"
        getRowKey={(s) => s.key}
        getRowAriaLabel={(s) => t('import.assignSecurity', { name: nameOf(s) })}
        isRowClickable={() => !disabled}
        onRowClick={setPicking}
        compact
        borderedTop
        columns={[
          {
            id: 'name',
            header: t('transactions.security'),
            fill: true,
            cell: (s) => (
              <>
                <div className="truncate font-medium text-fg">{nameOf(s)}</div>
                <div className="flex min-w-0 items-center gap-1 text-[11px] text-fg-subtle">
                  {s.securityUuid ? (
                    <>
                      <ArrowRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span className="truncate font-medium text-accent">{assignedName(s)}</span>
                    </>
                  ) : (
                    <span className="truncate">{[s.isin ?? s.wkn ?? s.ticker, t('import.willBeCreated')].filter(Boolean).join(' · ')}</span>
                  )}
                </div>
              </>
            ),
          },
          {
            id: 'pick',
            header: '',
            align: 'right',
            cell: () => <ChevronRight className="inline h-4 w-4 text-fg-subtle" aria-hidden="true" />,
          },
        ]}
      />
      {picking && (
        <SecurityPickerSheet
          open
          onOpenChange={(open) => !open && setPicking(null)}
          title={nameOf(picking)}
          intro={
            <div className="space-y-2 text-xs text-fg-muted">
              <p>{t('import.assignHint', { currency: picking.currency })}</p>
              {picking.securityUuid && (
                <Button type="button" variant="secondary" size="sm" onClick={() => assign(picking.key, null)}>
                  {t('import.createInstead')}
                </Button>
              )}
            </div>
          }
          // PP refuses a booking whose security is in another currency.
          offered={(i) => i.uuid === picking.securityUuid || (!i.retired && i.currency === picking.currency)}
          onPick={(uuid) => assign(picking.key, uuid)}
          icon={(uuid) => (uuid === picking.securityUuid ? Check : null)}
          search={(text) => onSearch(picking, text)}
        />
      )}
    </section>
  );
}
