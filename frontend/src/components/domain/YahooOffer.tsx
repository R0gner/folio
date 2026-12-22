import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { YahooAnswer, YahooOffer } from '@/api/types';
import { Button } from '@/components/ui/Button';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { BottomSheet } from '@/components/ui/Dialog';
import { Notice } from '@/components/ui/Notice';
import { PagedList } from '@/components/ui/PagedList';
import { MutationError } from '@/components/ui/QueryState';
import { feedName } from '@/lib/feedName';
import { useAnswerYahooOffer, useLiveGaps, useYahooOffer } from '@/hooks/useLive';

interface Row {
  securityUuid: string;
  name: string;
  ticker: string;
  reason: string;
}

function SecurityCell({ row }: { row: Row }) {
  return (
    <div className="min-w-0 text-left">
      <div className="text-sm font-medium text-fg truncate">{row.name}</div>
      <div className="text-[11px] text-fg-muted">
        {row.ticker} · {row.reason}
      </div>
    </div>
  );
}

function SecurityList({ rows }: { rows: readonly Row[] }) {
  const { t } = useTranslation();
  // One column: a sheet is too narrow for the reason beside the name.
  const columns = useMemo<DataTableColumn<Row>[]>(
    () => [{ id: 'name', header: t('transactions.security'), fill: true, cell: (r) => <SecurityCell row={r} /> }],
    [t],
  );
  return (
    <div className="-mx-5">
      <PagedList
        rows={rows}
        columns={columns}
        getRowKey={(r) => r.securityUuid}
        rowType="display"
        compact
        borderedTop
        renderMobileRow={(r) => ({ main: <SecurityCell row={r} /> })}
      />
    </div>
  );
}

/** What accepting does and for which securities; afterwards what Yahoo knew. One confirmation for all. */
export function YahooOfferSheet({ offer, open, onOpenChange }: { offer: YahooOffer | undefined; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t } = useTranslation();
  const answer = useAnswerYahooOffer();
  const [done, setDone] = useState<YahooAnswer | null>(null);
  const change = (next: boolean) => {
    if (!next && answer.isPending) return;
    onOpenChange(next);
    if (!next) {
      setDone(null);
      answer.reset();
    }
  };
  const securities = offer?.securities ?? [];
  return (
    <BottomSheet
      open={open}
      onOpenChange={change}
      title={t('live.yahoo.title')}
      footer={
        done ? (
          <Button className="w-full" onClick={() => change(false)}>
            {t('common.close')}
          </Button>
        ) : (
          <>
            <Button variant="secondary" disabled={answer.isPending} onClick={() => change(false)}>
              {t('common.cancel')}
            </Button>
            <Button busy={answer.isPending} onClick={() => answer.mutate(securities.map((s) => s.securityUuid), { onSuccess: setDone })}>
              {t('live.yahoo.accept')}
            </Button>
          </>
        )
      }
    >
      {done ? (
        <div className="space-y-3">
          {done.switched.length > 0 && <Notice tone="success">{t('live.yahoo.switched', { count: done.switched.length })}</Notice>}
          {done.refused.length > 0 && (
            <>
              <p className="text-sm text-fg-muted">{t('live.yahoo.refusedHint', { count: done.refused.length })}</p>
              <SecurityList rows={done.refused.map((r) => ({ ...r, reason: t(`live.yahoo.refused.${r.reason}`) }))} />
            </>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-fg-muted">{t('live.yahoo.explain')}</p>
          {/* Above the list: the button is in the pinned footer, a long list would hide the error below it. */}
          <MutationError mutation={answer} />
          <SecurityList rows={securities.map((s) => ({ ...s, reason: `${feedName(t, s.feed, s.source)}: ${t(`live.yahoo.why.${s.reason}`)}` }))} />
        </div>
      )}
    </BottomSheet>
  );
}

/** The one-time question on the overview; once answered it is only found in the settings. */
export function YahooOfferNotice() {
  const { t } = useTranslation();
  const offer = useYahooOffer(useLiveGaps());
  const decline = useAnswerYahooOffer();
  const [open, setOpen] = useState(false);
  // The sheet stays for its result after the offer is answered.
  return (
    <>
      {offer && !offer.answered && (
        <Notice
          tone="hint"
          className="max-md:mx-3 max-md:mt-3"
          actions={
            <>
              <Button size="sm" onClick={() => setOpen(true)}>
                {t('live.yahoo.show')}
              </Button>
              <Button size="sm" variant="secondary" busy={decline.isPending} onClick={() => decline.mutate([])}>
                {t('live.yahoo.decline')}
              </Button>
            </>
          }
        >
          {t('live.yahoo.question', { count: offer.securities.length })}
        </Notice>
      )}
      <YahooOfferSheet offer={offer} open={open} onOpenChange={setOpen} />
    </>
  );
}
