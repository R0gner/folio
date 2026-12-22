import { useTranslation } from 'react-i18next';
import type { SecurityInfo } from '@/api/types';
import { AttributeValue } from '@/components/domain/AttributeValue';
import { PageSection } from '@/components/layout/Page';
import { Badge } from '@/components/ui/Badge';
import { CardContent } from '@/components/ui/Card';
import { DetailFields, type DetailField } from '@/components/ui/DetailSheet';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useAttributesQuery } from '@/hooks/useQueries';
import { securityAttributeTypes } from '@/lib/attributes';
import { feedName } from '@/lib/feedName';
import { formatDate } from '@/lib/format';

/** Calm master-data block at the end of a security detail page. */
export function InstrumentMasterDataSection({ security }: { security: SecurityInfo }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();

  const { data: attributes } = useAttributesQuery();
  const values = attributes?.values.find((v) => v.uuid === security.uuid)?.values ?? {};
  const attributeFields: DetailField[] = securityAttributeTypes(attributes?.types ?? [])
    .filter((type) => values[type.id] !== undefined)
    .map((type) => ({
      label: type.name,
      value: (
        <AttributeValue
          type={type}
          value={values[type.id]}
          limit={attributes?.limits.find((l) => l.uuid === security.uuid && l.typeId === type.id)}
          currency={security.currency}
        />
      ),
    }));

  const quoteSource = feedName(t, security.feed ?? 'MANUAL', security.feedName);

  const latestQuoteSource =
    security.latestFeed && security.latestFeed !== security.feed
      ? feedName(t, security.latestFeed, security.latestFeedName)
      : null;

  const fields: DetailField[] = [
    {
      label: t('instrument.status'),
      value: security.retired ? <Badge>{t('instrument.inactive')}</Badge> : null,
    },
    { label: t('instrument.isin'), value: security.isin, mono: true, copy: security.isin ?? undefined },
    { label: t('instrument.wkn'), value: security.wkn, mono: true, copy: security.wkn ?? undefined },
    { label: t('instrument.ticker'), value: security.ticker, mono: true, copy: security.ticker ?? undefined },
    { label: t('instrument.currency'), value: security.currency },
    { label: t('instrument.targetCurrency'), value: security.targetCurrency },
    { label: t('instrument.quoteSource'), value: quoteSource },
    { label: t('instrument.latestQuoteSource'), value: latestQuoteSource },
    {
      label: t('instrument.lastQuoteDate'),
      value: security.latestPriceDate ? formatDate(security.latestPriceDate, locale) : null,
    },
    { label: t('instrument.calendar'), value: security.calendar },
    ...attributeFields,
    {
      label: t('instrument.note'),
      value: security.note ? (
        <span className="whitespace-pre-line select-text text-left block">{security.note}</span>
      ) : null,
    },
  ];

  return (
    <PageSection detached title={t('instrument.masterData')}>
      <CardContent className="pt-0 pb-2 md:pb-3">
        <DetailFields fields={fields} />
      </CardContent>
    </PageSection>
  );
}
