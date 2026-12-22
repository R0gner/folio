import { useMemo, type ReactNode } from 'react';
import { PencilLine } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { SecurityHit } from '@/api/types';
import { PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { EditorPane } from '@/components/maintenance/MaskLayout';
import { HitFacts, SilentSources, SourceChoice, VenueChoice } from '@/components/maintenance/OfferChoices';
import { WatchlistField } from '@/components/maintenance/WatchlistField';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { Notice } from '@/components/ui/Notice';
import { EmptyState, ListSkeleton, QueryState } from '@/components/ui/QueryState';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';
import { useDraft } from '@/hooks/useDraft';
import type { NewSecurity } from '@/hooks/useNewSecurity';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useDataChangesMutation } from '@/hooks/useQueries';
import { useQuotePreviews, useSearchHitQuery } from '@/hooks/useSecuritySearch';
import { currencyOptions } from '@/lib/currencies';
import { MANUAL_QUOTES, createFromHit, isSilent, listingId, prefillFrom, prefillFromHit, preselectOffer, withWatchlist } from '@/lib/securitySearch';

/** New security, step 2: where one search hit trades and which source delivers its quotes. */
export function SecurityOfferStep({ hitKey, flow }: { hitKey: string; flow: NewSecurity }) {
  const { t } = useTranslation();
  const query = useSearchHitQuery(hitKey);
  // The list's version names the security right away, but its venues are not complete yet.
  const report = query.isPlaceholderData ? undefined : query.data;
  const known = query.data?.hit;
  const byHand = (
    <Button type="button" variant="secondary" size="sm" onClick={() => flow.createByHand(known ? prefillFromHit(known) : prefillFrom(flow.params.q))}>
      <PencilLine className="h-3.5 w-3.5" aria-hidden="true" />
      {t('newSecurity.byHand')}
    </Button>
  );
  const incomplete = report && report.sources.some(isSilent) && <SilentSources report={report} query={query} />;
  if (report?.hit.listings.length) {
    return <OfferForm key={report.hit.key} hit={report.hit} incomplete={incomplete} flow={flow} byHand={byHand} />;
  }
  return (
    <PageSection>
      <div className="px-3.5 pt-3 md:px-5 md:pt-4">
        <PageHeader
          variant="pane"
          title={known?.name ?? t('data.securities.new')}
          subtitle={known && <HitFacts hit={known} />}
        />
      </div>
      <QueryState
        query={{ ...query, data: report }}
        loading={<ListSkeleton rows={4} className="px-3.5 py-4 md:px-5" />}
        errorClassName="px-3.5 py-4 md:px-5"
      >
        {() => <EmptyState title={t('newSecurity.noVenue')} />}
      </QueryState>
      <div className="space-y-4 px-3.5 pb-4 md:px-5">
        {incomplete}
        {byHand}
      </div>
    </PageSection>
  );
}

interface OfferChoice {
  /** `listingId`, an offer id or `MANUAL_QUOTES`, and a currency; empty while the preselection stands. */
  listing: string;
  offer: string;
  currency: string;
}
const NO_CHOICE: OfferChoice = { listing: '', offer: '', currency: '' };

function OfferForm({
  hit,
  incomplete,
  flow,
  byHand,
}: {
  hit: SecurityHit;
  /** Says which source did not answer, so the user knows that venues and quote sources may be missing. */
  incomplete: ReactNode;
  flow: NewSecurity;
  byHand: ReactNode;
}) {
  const { t } = useTranslation();
  const { selectedFile, selectedFileId } = usePortfolio();
  const mutation = useDataChangesMutation();
  const draft = useDraft<OfferChoice>(`folio.draft.${selectedFileId}.new-security.${hit.key}`, NO_CHOICE);
  const chosen = draft.values;

  const listing = hit.listings.find((l) => listingId(l) === chosen.listing) ?? hit.listings.find((l) => l.offers.length > 0) ?? hit.listings[0];
  const ready = useMemo(() => listing.offers.filter((o) => o.state === 'READY').map((o) => o.id), [listing]);
  const previews = useQuotePreviews(ready);
  const offer =
    chosen.offer === MANUAL_QUOTES || ready.includes(chosen.offer)
      ? chosen.offer
      : preselectOffer(listing.offers, Boolean(incomplete), (id) => previews.get(id));

  // The unit of the quotes goes before what the venue says (pence, not pounds), and nobody stating one is never
  // a silent default: a wrong currency makes every value of the security wrong.
  const preview = offer ? previews.get(offer) : undefined;
  const stated = preview?.data?.currency ?? listing.currency;
  const askCurrency = !stated && !preview?.isPending;
  const currency = stated ?? (askCurrency ? chosen.currency : '');
  const blocked = !offer
    ? t('newSecurity.chooseSource')
    : currency
      ? undefined
      : t(askCurrency ? 'newSecurity.chooseCurrency' : 'newSecurity.quotesLoading');

  const currencies = useMemo(() => currencyOptions([selectedFile?.baseCurrency ?? 'EUR']), [selectedFile]);
  const single = hit.listings.length === 1 ? listing : undefined;

  const save = () => {
    if (!offer) return;
    draft.save(mutation, withWatchlist(createFromHit(hit, listing, offer, currency), flow.params.watchlist), {
      onSuccess: (res) => {
        const uuid = res.results[0]?.uuid;
        if (uuid) flow.finish(uuid);
      },
    });
  };

  return (
    <EditorPane
      formId="new-security-offer"
      title={hit.name}
      subtitle={<HitFacts hit={hit} venue={single} />}
      onSubmit={save}
      draft={null}
      dirty={draft.dirty}
      isNew
      saving={mutation.isPending}
      onDiscard={() => {
        draft.reset();
        flow.cancel();
      }}
      mutation={mutation}
      blocked={blocked}
    >
      {hit.securityUuid && (
        <Notice
          actions={
            <Button type="button" variant="secondary" size="sm" onClick={() => flow.takeExisting(hit.securityUuid!)}>
              {t('newSecurity.takeExisting')}
            </Button>
          }
        >
          {t('newSecurity.alreadyInFile')}
        </Notice>
      )}
      {incomplete}
      {!single && (
        <VenueChoice
          listings={hit.listings}
          selected={listing}
          onSelect={(next) => {
            draft.set('listing', listingId(next));
            draft.set('offer', '');
            draft.set('currency', '');
          }}
        />
      )}
      <SourceChoice offers={listing.offers} previews={previews} value={offer} currency={currency || null} onSelect={(id) => draft.set('offer', id)} byHand />
      {askCurrency && (
        <FormField label={t('data.securities.currency')} hint={t('newSecurity.currencyHint')}>
          {(field) => (
            <Select value={chosen.currency} onValueChange={(code) => draft.set('currency', code)}>
              <SelectTrigger {...field} className="w-full">
                <SelectValue placeholder={t('data.transactions.choose')} />
              </SelectTrigger>
              <SelectContent>
                {currencies.map((code) => (
                  <SelectItem key={code} value={code}>
                    {code}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </FormField>
      )}
      <WatchlistField value={flow.params.watchlist} onChange={(watchlist) => flow.setParams({ watchlist })} />
      {byHand}
    </EditorPane>
  );
}
