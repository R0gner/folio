import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import type { InstrumentMetadata, SecurityHit } from '@/api/types';
import { PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { EditorPane } from '@/components/maintenance/MaskLayout';
import { HitFacts, SilentSources, SourceChoice, VenueChoice } from '@/components/maintenance/OfferChoices';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { EmptyState, ListSkeleton, QueryState } from '@/components/ui/QueryState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useDataChangesMutation, useStoredInstrumentQuery, useWriteLockReason } from '@/hooks/useQueries';
import { useQuotePreviews, useSearchHitQuery } from '@/hooks/useSecuritySearch';
import { overlayHistory } from '@/hooks/useOverlayEntry';
import { holdStoredDraft } from '@/hooks/useDraft';
import { formatDate, formatPrice } from '@/lib/format';
import { dataSecurityPath } from '@/lib/routes';
import { MANUAL_QUOTES, currentOffer, feedDraftKey, fileHitKey, isSilent, listingId, listingsIn, preselectOffer } from '@/lib/securitySearch';

/** Finds quote sources for a security of the file by its ISIN or ticker; taking one changes nothing but the source. */
export function FindSourceStep({ security }: { security: InstrumentMetadata }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const writeLock = useWriteLockReason();
  const quotesTab = dataSecurityPath(security.uuid, 'quotes');
  const leave = () => (overlayHistory.pageIndex() > 0 ? navigate(-1) : navigate(quotesTab, { replace: true }));
  if (writeLock || !(security.isin || security.ticker)) {
    return (
      <Frame security={security}>
        <div className="px-3.5 pb-4 md:px-5">
          {writeLock ? (
            <Notice tone="warning">{writeLock}</Notice>
          ) : (
            <Notice
              actions={
                <Button size="sm" variant="secondary" onClick={() => navigate(dataSecurityPath(security.uuid), { replace: true })}>
                  {t('findSource.toMasterData')}
                </Button>
              }
            >
              {t('findSource.noIdentifier')}
            </Notice>
          )}
        </div>
      </Frame>
    );
  }
  return <Search security={security} leave={leave} />;
}

function Frame({ security, children }: { security: InstrumentMetadata; children: React.ReactNode }) {
  const { t } = useTranslation();
  return (
    <PageSection>
      <div className="px-3.5 py-3 md:px-5 md:py-4">
        <PageHeader variant="pane" title={t('findSource.title')} subtitle={<SecurityFacts security={security} />} />
      </div>
      {children}
    </PageSection>
  );
}

/** Which security it is and its last stored close, to compare the offered quotes with. */
function SecurityFacts({ security }: { security: InstrumentMetadata }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const stored = useStoredInstrumentQuery(security.uuid).data?.prices;
  const last = stored?.at(-1);
  return (
    <div className="mt-0.5 space-y-0.5 text-xs text-fg-muted">
      <p>{[security.name, security.isin, security.ticker].filter(Boolean).join(' · ')}</p>
      {/* Holds its line while the prices load. */}
      <p className="min-h-4 tabular-nums">
        {last
          ? t('findSource.lastClose', { price: formatPrice(last.close, security.currency, locale), date: formatDate(last.date, locale) })
          : stored && t('data.securities.noPrices')}
      </p>
    </div>
  );
}

function Search({ security, leave }: { security: InstrumentMetadata; leave: () => void }) {
  const { t } = useTranslation();
  const query = useSearchHitQuery(fileHitKey(security.uuid));
  const report = query.isPlaceholderData ? undefined : query.data;
  const incomplete = report && report.sources.some(isSilent) && <SilentSources report={report} query={query} />;
  // A venue nobody has quotes for leaves nothing to choose here.
  const hit = report && { ...report.hit, listings: listingsIn(report.hit.listings, security).filter((l) => l.offers.length > 0) };
  if (hit?.listings.length) return <OfferForm security={security} hit={hit} incomplete={incomplete} leave={leave} />;
  return (
    <Frame security={security}>
      <QueryState
        query={{ ...query, data: report }}
        loading={<ListSkeleton rows={4} className="px-3.5 pb-4 md:px-5" />}
        errorClassName="px-3.5 pb-4 md:px-5"
      >
        {() => (
          <EmptyState title={security.currency ? t('findSource.noneIn', { currency: security.currency }) : t('findSource.none')} />
        )}
      </QueryState>
      {incomplete && <div className="px-3.5 pb-4 md:px-5">{incomplete}</div>}
    </Frame>
  );
}

function OfferForm({
  security,
  hit,
  incomplete,
  leave,
}: {
  security: InstrumentMetadata;
  hit: SecurityHit;
  incomplete: React.ReactNode;
  leave: () => void;
}) {
  const { t } = useTranslation();
  const { selectedFileId } = usePortfolio();
  const mutation = useDataChangesMutation();
  const [chosen, setChosen] = useState({ listing: '', offer: '' });

  const listing = hit.listings.find((l) => listingId(l) === chosen.listing) ?? hit.listings[0];
  const ready = useMemo(() => listing.offers.filter((o) => o.state === 'READY').map((o) => o.id), [listing]);
  const previews = useQuotePreviews(ready);
  const current = currentOffer(listing, security);
  // A source that works stays selected; only one without quotes gives way to the best other offer.
  const now = current ? previews.get(current) : undefined;
  const keeps = now && (now.isPending || now.data?.prices.length) ? current : undefined;
  const preselected = keeps ?? preselectOffer(listing.offers, true, (id) => previews.get(id));
  const offer = ready.includes(chosen.offer) ? chosen.offer : preselected === MANUAL_QUOTES ? null : preselected;

  const preview = offer ? previews.get(offer) : undefined;
  const quoted = preview?.data?.currency ?? null;
  const blocked = !offer
    ? t('newSecurity.chooseSource')
    : offer === current
      ? t('findSource.isCurrent')
      : preview?.isPending
        ? t('newSecurity.quotesLoading')
        : !preview?.data?.prices.length
          ? t('findSource.noQuotes')
          : security.currency && quoted !== security.currency
            ? t('findSource.otherCurrency', { quoted: quoted ?? '?', currency: security.currency })
            : undefined;

  const save = () => {
    // Unsaved edits of the old source must not lie over the new one.
    const putBack = holdStoredDraft(feedDraftKey(selectedFileId, security.uuid));
    mutation
      .mutateAsync([{ op: 'instrument.setQuoteSource', input: { uuid: security.uuid, offer } }], { onSuccess: leave })
      .catch(putBack);
  };

  return (
    <EditorPane
      formId="find-source"
      title={t('findSource.title')}
      subtitle={<SecurityFacts security={security} />}
      onSubmit={save}
      draft={null}
      dirty={false}
      isNew
      submitLabel={t('findSource.take')}
      saving={mutation.isPending}
      onDiscard={leave}
      mutation={mutation}
      blocked={blocked}
    >
      {incomplete}
      <p className="text-sm text-fg-muted">{t('findSource.hint')}</p>
      {hit.listings.length > 1 ? (
        <VenueChoice listings={hit.listings} selected={listing} onSelect={(next) => setChosen({ listing: listingId(next), offer: '' })} />
      ) : (
        <HitFacts hit={hit} venue={listing} />
      )}
      <SourceChoice
        offers={listing.offers}
        previews={previews}
        value={offer}
        currency={listing.currency}
        current={current}
        onSelect={(id) => setChosen({ listing: listingId(listing), offer: id })}
      />
    </EditorPane>
  );
}
