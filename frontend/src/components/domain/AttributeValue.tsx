import { useTranslation } from 'react-i18next';
import type { AttributeTypeInfo, LimitState } from '@/api/types';
import { Badge } from '@/components/ui/Badge';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { parseLink } from '@/lib/attributes';
import { asIsoDate } from '@/lib/dates';
import { formatCurrency, formatDate, formatPercent, formatPrice, formatRatio, formatShares } from '@/lib/format';

const SIGNS: Record<string, string> = { '>=': '≥', '<=': '≤' };

/** One attribute value of a security, by its kind; a limit also says how far the price is from it. */
export function AttributeValue({
  type,
  value,
  limit,
  currency,
}: {
  type: AttributeTypeInfo;
  value: unknown;
  limit?: LimitState;
  currency: string | null;
}) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  if (limit) {
    return (
      <span className="inline-flex flex-wrap items-baseline justify-end gap-x-2 gap-y-1">
        <span>{`${SIGNS[limit.operator] ?? limit.operator} ${formatPrice(limit.price, currency, locale)}`}</span>
        {limit.reached ? (
          <Badge variant="warning">{t('attributes.limitReached')}</Badge>
        ) : (
          limit.distance !== null && (
            <span className="text-xs text-fg-muted">
              {t('attributes.limitDistance', { distance: formatPercent(limit.distance, locale, { isRatio: true, signed: true }) })}
            </span>
          )
        )}
      </span>
    );
  }
  if (typeof value === 'boolean') return value ? t('activity.yes') : t('activity.no');
  if (typeof value === 'number') {
    switch (type.kind) {
      case 'AMOUNT':
        return formatCurrency(value, null, locale);
      case 'SHARES':
        return formatShares(value, locale);
      case 'PRICE':
        return formatPrice(value, null, locale);
      case 'PERCENT':
        return formatPercent(value, locale, { isRatio: true });
      default:
        return formatRatio(value, locale);
    }
  }
  const text = String(value);
  if (type.kind === 'DATE') return formatDate(asIsoDate(text), locale);
  const link = type.kind === 'LINK' ? parseLink(text) : null;
  if (link) {
    return (
      <a href={link.url} target="_blank" rel="noreferrer" className="text-accent hover:underline break-words">
        {link.label}
      </a>
    );
  }
  return <span className="whitespace-pre-line select-text break-words">{text}</span>;
}
