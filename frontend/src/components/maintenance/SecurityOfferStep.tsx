import { useMemo, useState, type ReactNode } from 'react';
import { ChevronDown, KeyRound, PencilLine } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import type { QuoteOffer, SecurityHit, SecurityListing } from '@/api/types';
import { Sparkline } from '@/components/charts/Sparkline';
import { PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { EditorPane } from '@/components/maintenance/MaskLayout';
import { WatchlistField } from '@/components/maintenance/WatchlistField';
import { Button } from '@/components/ui/Button';
import { ChoiceList, type Choice } from '@/components/ui/ChoiceList';
import { FormField } from '@/components/ui/FormField';
import { Notice } from '@/components/ui/Notice';
import { EmptyState, ListSkeleton, QueryState } from '@/components/ui/QueryState';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';
import { Skeleton } from '@/components/ui/Skeleton';
import { useDraft } from '@/hooks/useDraft';
import type { NewSecurity } from '@/hooks/useNewSecurity';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useDataChangesMutation } from '@/hooks/useQueries';
import { useQuotePreviews, useSearchHitQuery, type OfferPreview } from '@/hooks/useSecuritySearch';
import { currencyOptions } from '@/lib/currencies';
import { errorMessage } from '@/lib/errors';
import { formatDate, formatPrice } from '@/lib/format';
import { settingsPath } from '@/lib/routes';
import { MANUAL_QUOTES, createFromHit, isSilent, listingId, preselectOffer, withWatchlist } from '@/lib/securitySearch';

/** Venues shown before the rest folds away. */
const VENUES_SHOWN = 5;
/** A button or link as the last row of a `ChoiceList`. */
const LIST_ACTION = 'w-full justify-start rounded-none px-3';

/** New security, step 2: where one search hit trades and which source delivers its quotes. */
export function SecurityOfferStep({ hitKey, flow }: { hitKey: string; flow: NewSecurity }) {
  const { t } = useTranslation();
  const query = useSearchHitQuery(hitKey);
  // The list's version names the security right away, but its venues are not complete yet.
  const report = query.isPlaceholderData ? undefined : query.data;
  const known = query.data?.hit;
  const byHand = (
    <Button type="button" variant="secondary" size="sm" onClick={() => flow.createByHand(known?.isin ?? known?.name ?? flow.params.q)}>
      <PencilLine className="h-3.5 w-3.5" aria-hidden="true" />
      {t('newSecurity.byHand')}
    </Button>
  );
  const silent = report?.sources.filter(isSilent) ?? [];
  const incomplete = silent.length > 0 && (
    <Notice
      tone="warning"
      actions={
        <Button type="button" variant="secondary" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}>
          {t('common.retry')}
        </Button>
      }
    >
      {t('newSecurity.incomplete', { sources: silent.map((s) => s.name).join(', ') })}
    </Notice>
  );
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

function HitFacts({ hit, venue }: { hit: SecurityHit; venue?: string }) {
  const { t } = useTranslation();
  const type = hit.type !== 'OTHER' && t(`newSecurity.types.${hit.type}`);
  return <p className="mt-0.5 text-xs text-fg-muted">{[hit.isin, hit.wkn, type, venue].filter(Boolean).join(' · ')}</p>;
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

  const listing = hit.listings.find((l) => listingId(l) === chosen.listing) ?? hit.listings[0];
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
    mutation.mutate(withWatchlist(createFromHit(hit, listing, offer, currency), flow.params.watchlist), {
      onSuccess: (res) => {
        const uuid = res.results[0]?.uuid;
        draft.reset();
        if (uuid) flow.finish(uuid);
      },
    });
  };

  return (
    <EditorPane
      formId="new-security-offer"
      title={hit.name}
      subtitle={<HitFacts hit={hit} venue={single && [venueName(single, t), venueCode(single)].filter(Boolean).join(' · ')} />}
      onSubmit={save}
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
      <SourceChoice offers={listing.offers} previews={previews} value={offer} currency={currency || null} onSelect={(id) => draft.set('offer', id)} />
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

type Translate = ReturnType<typeof useTranslation>['t'];

const venueName = (l: SecurityListing, t: Translate) => l.exchangeName ?? l.exchange ?? t('newSecurity.unknownVenue');
const venueCode = (l: SecurityListing) => [l.ticker, l.currency].filter(Boolean).join(' · ');

function VenueChoice({
  listings,
  selected,
  onSelect,
}: {
  listings: readonly SecurityListing[];
  selected: SecurityListing;
  onSelect: (listing: SecurityListing) => void;
}) {
  const { t } = useTranslation();
  const [all, setAll] = useState(listings.indexOf(selected) >= VENUES_SHOWN);
  const hidden = all ? 0 : listings.length - VENUES_SHOWN;
  const shown = hidden > 0 ? listings.slice(0, VENUES_SHOWN) : listings;
  return (
    <ChoiceList
      label={t('newSecurity.venue')}
      value={listingId(selected)}
      onValueChange={(id) => {
        const next = listings.find((l) => listingId(l) === id);
        if (next) onSelect(next);
      }}
      options={shown.map((l) => ({
        value: listingId(l),
        label: venueName(l, t),
        description: [l.ticker, l.currency ?? t('newSecurity.unknownCurrency')].filter(Boolean).join(' · '),
      }))}
      footer={
        hidden > 0 && (
          <Button type="button" variant="ghost" className={LIST_ACTION} onClick={() => setAll(true)}>
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
            {t('newSecurity.otherVenues', { count: hidden })}
          </Button>
        )
      }
    />
  );
}

function SourceChoice({
  offers,
  previews,
  value,
  currency,
  onSelect,
}: {
  offers: readonly QuoteOffer[];
  previews: ReadonlyMap<string, OfferPreview>;
  value: string | null;
  currency: string | null;
  onSelect: (offer: string) => void;
}) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();

  const choice = (offer: QuoteOffer): Choice<string> => {
    const base = { value: offer.id, label: offer.feedName };
    if (offer.state !== 'READY') {
      return {
        ...base,
        disabled: true,
        description: t(offer.state === 'NEEDS_LOGIN' ? 'newSecurity.needsLogin' : 'newSecurity.needsKey'),
      };
    }
    const preview = previews.get(offer.id);
    if (!preview || preview.isPending) {
      return { ...base, description: t('newSecurity.quotesLoading'), aside: <Skeleton className="h-9 w-24 md:w-40" /> };
    }
    const prices = preview.data?.prices ?? [];
    const last = prices.at(-1);
    if (!last) {
      const reason = preview.data ? preview.data.errors[0] : errorMessage(preview.error);
      return {
        ...base,
        description: (
          <>
            <span className="block">{t('newSecurity.noQuotes')}</span>
            {reason && <span className="line-clamp-2">{reason}</span>}
          </>
        ),
      };
    }
    return {
      ...base,
      description: (
        <>
          <span className="block">
            {formatPrice(last.close, preview.data?.currency ?? currency, locale)} · {formatDate(last.date, locale)}
          </span>
          <span className="block">
            {t('newSecurity.priceCount', { count: prices.length, date: formatDate(prices[0].date, locale) })}
          </span>
          <span className="block">{t(offer.live ? 'live.feedLive' : 'live.gap.end-of-day-only')}</span>
        </>
      ),
      aside: <Sparkline prices={prices} label={offer.feedName} className="h-9 w-24 md:w-40" />,
    };
  };

  return (
    <ChoiceList
      label={t('newSecurity.source')}
      value={value}
      onValueChange={onSelect}
      options={[
        ...offers.map(choice),
        { value: MANUAL_QUOTES, label: t('newSecurity.noSource'), description: t('newSecurity.noSourceHint') },
      ]}
      footer={
        offers.some((o) => o.state !== 'READY') && (
          <Button asChild variant="ghost" className={LIST_ACTION}>
            <Link to={settingsPath('quote-sources')}>
              <KeyRound className="h-4 w-4" aria-hidden="true" />
              {t('newSecurity.setUpSources')}
            </Link>
          </Button>
        )
      }
    />
  );
}
