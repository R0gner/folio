import { useState } from 'react';
import { ChevronDown, KeyRound } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import type { QuoteOffer, SecurityHit, SecurityHitReport, SecurityListing } from '@/api/types';
import { Sparkline } from '@/components/charts/Sparkline';
import { Button } from '@/components/ui/Button';
import { ChoiceList, type Choice } from '@/components/ui/ChoiceList';
import { Notice } from '@/components/ui/Notice';
import { Skeleton } from '@/components/ui/Skeleton';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useRepeatGuard } from '@/hooks/useRepeatGuard';
import type { OfferPreview } from '@/hooks/useSecuritySearch';
import { errorMessage } from '@/lib/errors';
import { feedName } from '@/lib/feedName';
import { formatDate, formatPrice } from '@/lib/format';
import { settingsPath } from '@/lib/routes';
import { MANUAL_QUOTES, isSilent, listingId } from '@/lib/securitySearch';

/** Venues shown before the rest folds away. */
const VENUES_SHOWN = 5;
/** A button or link as the last row of a `ChoiceList`. */
const LIST_ACTION = 'w-full justify-start rounded-none px-3';

/** Names the sources that did not answer, so the user knows that venues and quote sources may be missing. */
export function SilentSources({ report, query }: { report: SecurityHitReport; query: { isFetching: boolean; refetch: () => unknown } }) {
  const { t } = useTranslation();
  return (
    <Notice
      tone="warning"
      actions={
        <Button type="button" variant="secondary" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}>
          {t('common.retry')}
        </Button>
      }
    >
      {t('newSecurity.incomplete', { sources: report.sources.filter(isSilent).map((s) => s.name).join(', ') })}
    </Notice>
  );
}

export function HitFacts({ hit, venue }: { hit: SecurityHit; venue?: SecurityListing }) {
  const { t } = useTranslation();
  const type = hit.type !== 'OTHER' && t(`newSecurity.types.${hit.type}`);
  return <p className="mt-0.5 text-xs text-fg-muted">{[hit.isin, hit.wkn, type, venue && venueLine(venue, t)].filter(Boolean).join(' · ')}</p>;
}

type Translate = ReturnType<typeof useTranslation>['t'];

const venueName = (l: SecurityListing, t: Translate) => l.exchangeName ?? l.exchange ?? t('newSecurity.unknownVenue');
/** One venue in a line. */
const venueLine = (l: SecurityListing, t: Translate) => [venueName(l, t), l.ticker, l.currency].filter(Boolean).join(' · ');

export function VenueChoice({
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
  const acceptPress = useRepeatGuard();
  const hidden = all ? 0 : listings.length - VENUES_SHOWN;
  const shown = hidden > 0 ? listings.slice(0, VENUES_SHOWN) : listings;
  return (
    <ChoiceList
      label={t('newSecurity.venue')}
      value={listingId(selected)}
      onValueChange={(id) => {
        const next = listings.find((l) => listingId(l) === id);
        // The second click of a double click on "more venues" lands on the venue that took its place.
        if (next && acceptPress()) onSelect(next);
      }}
      options={shown.map((l) => ({
        value: listingId(l),
        label: venueName(l, t),
        description: [l.ticker, l.currency ?? t('newSecurity.unknownCurrency')].filter(Boolean).join(' · '),
      }))}
      footer={
        hidden > 0 && (
          <Button type="button" variant="ghost" className={LIST_ACTION} onClick={() => acceptPress() && setAll(true)}>
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
            {t('newSecurity.otherVenues', { count: hidden })}
          </Button>
        )
      }
    />
  );
}

export function SourceChoice({
  offers,
  previews,
  value,
  currency,
  onSelect,
  current,
  byHand,
}: {
  offers: readonly QuoteOffer[];
  previews: ReadonlyMap<string, OfferPreview>;
  value: string | null;
  currency: string | null;
  onSelect: (offer: string) => void;
  /** The offer that is the security's quote source already. */
  current?: string;
  /** Also offers to have no quote source. */
  byHand?: boolean;
}) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();

  const choice = (offer: QuoteOffer): Choice<string> => {
    const name = feedName(t, offer.feed, offer.feedName);
    const base = { value: offer.id, label: offer.id === current ? t('findSource.current', { name }) : name };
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
      aside: <Sparkline prices={prices} label={name} className="h-9 w-24 md:w-40" />,
    };
  };

  return (
    <ChoiceList
      label={t('newSecurity.source')}
      value={value}
      onValueChange={onSelect}
      options={[
        ...offers.map(choice),
        ...(byHand ? [{ value: MANUAL_QUOTES, label: t('newSecurity.noSource'), description: t('newSecurity.noSourceHint') }] : []),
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
