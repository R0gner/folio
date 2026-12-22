import { ArrowRight, Pencil } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { IsoDate } from '@/api/types';
import { Button } from '@/components/ui/Button';
import { DetailFields, DetailSheet } from '@/components/ui/DetailSheet';
import { TransactionBadge } from '@/components/ui/TransactionBadge';
import { useOpenSecurity } from '@/hooks/useAppNavigation';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useCanWrite } from '@/hooks/useQueries';
import { dataTransactionPath } from '@/lib/routes';
import { formatCurrency, formatDate, formatExchangeRate, formatPrice, formatShares } from '@/lib/format';

/** One booking as every list knows it (transactions, account statement, security activity). */
export interface Booking {
  /** Either side of the booking; opens it in the data maintenance mask ("Bearbeiten"). */
  uuid?: string;
  type: string;
  date: IsoDate;
  amount: number;
  currency: string;
  /** Converted amount when the list shows the reporting currency. */
  reporting?: { amount: number; currency: string };
  shares?: number | null;
  /** Price per share before fees and taxes, in the currency it was paid in. */
  paidPrice?: number | null;
  paidPriceCurrency?: string | null;
  /** Booking currency per unit of `paidPriceCurrency`. */
  fxRate?: number | null;
  fees?: number;
  taxes?: number;
  /** Running account balance after this booking. */
  balance?: number | null;
  securityUuid?: string | null;
  securityName?: string | null;
  securityIsin?: string | null;
  portfolioName?: string | null;
  accountName?: string | null;
  /** Other side of a cross entry (depot of a buy, other account of a transfer). */
  counterpartyName?: string | null;
  note?: string | null;
  /** Ex-dividend date of a dividend. */
  exDate?: IsoDate | null;
  /** Where the booking comes from (PP's source), e.g. the imported file. */
  bookingSource?: string | null;
}

/** Source the web UI writes on its own bookings: says nothing to the reader. */
const OWN_SOURCE = 'web-ui';

/**
 * Detail sheet of one booking (event row), rendered inside `<RowSheet>`. "Zum Wertpapier" leads to the security unless the list
 * already sits on that security's page (`showSecurityAction={false}`).
 */
export function BookingSheet({
  booking,
  open,
  onClose,
  showSecurityAction = true,
}: {
  booking: Booking | null;
  open: boolean;
  onClose: () => void;
  showSecurityAction?: boolean;
}) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const openSecurity = useOpenSecurity();
  const navigate = useNavigate();
  const canWrite = useCanWrite();
  const b = booking;
  const money = (v: number | undefined) => (v ? formatCurrency(v, b?.currency ?? 'EUR', locale) : null);

  return (
    <DetailSheet
      open={open && Boolean(b)}
      onOpenChange={(open) => !open && onClose()}
      title={
        b?.securityName ??
        b?.counterpartyName ??
        t(`transactions.types.${b?.type ?? ''}`, { defaultValue: b?.type ?? '' })
      }
      subtitle={
        b && (
          <span className="inline-flex items-center gap-2">
            <TransactionBadge type={b.type} compact />
            <span className="tabular-nums">{formatDate(b.date, locale)}</span>
          </span>
        )
      }
      actions={
        b && (
          <>
            {b.uuid && canWrite && (
              <Button
                variant="edit"
                onClick={() => {
                  onClose();
                  if (b.uuid) navigate(dataTransactionPath(b.uuid));
                }}
              >
                <Pencil className="h-4 w-4" aria-hidden="true" />
                {t('data.edit')}
              </Button>
            )}
            {b.securityUuid && showSecurityAction && (
              <Button
                variant="secondary"
                onClick={() => {
                  onClose();
                  openSecurity(b.securityUuid!);
                }}
              >
                {t('sheet.toSecurity')}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            )}
          </>
        )
      }
    >
      {b && (
        <DetailFields
          fields={[
            { label: t('transactions.amount'), value: formatCurrency(b.amount, b.currency, locale) },
            {
              label: t('sheet.amountReporting'),
              value:
                b.reporting && b.reporting.currency !== b.currency
                  ? formatCurrency(b.reporting.amount, b.reporting.currency, locale)
                  : null,
            },
            {
              label: t('transactions.shares'),
              value:
                b.shares !== null && b.shares !== undefined && b.shares !== 0 ? formatShares(b.shares, locale) : null,
            },
            {
              label: t(b.type === 'DIVIDENDS' ? 'sheet.perShare' : 'sheet.price'),
              value: b.paidPrice ? formatPrice(b.paidPrice, b.paidPriceCurrency, locale) : null,
            },
            {
              label: t('data.transactions.fxRateShort'),
              value:
                b.fxRate && b.paidPriceCurrency && b.paidPriceCurrency !== b.currency
                  ? `1 ${b.paidPriceCurrency} = ${formatExchangeRate(b.fxRate, locale)} ${b.currency}`
                  : null,
            },
            { label: t('transactions.fees'), value: money(b.fees) },
            { label: t('transactions.taxes'), value: money(b.taxes) },
            {
              label: t('accounts.runningBalance'),
              value:
                b.balance !== null && b.balance !== undefined ? formatCurrency(b.balance, b.currency, locale) : null,
            },
            { label: t('transactions.security'), value: b.securityName },
            { label: 'ISIN', value: b.securityIsin, mono: true, copy: b.securityIsin ?? undefined },
            { label: t('transactions.portfolio'), value: b.portfolioName },
            { label: t('transactions.cashAccount'), value: b.accountName },
            {
              label: t('sheet.counterparty'),
              // Shown only when it adds a name the depot/account fields do not already carry.
              value:
                b.securityUuid && b.counterpartyName !== b.accountName && b.counterpartyName !== b.portfolioName
                  ? b.counterpartyName
                  : null,
            },
            { label: t('transactions.exDate'), value: b.exDate ? formatDate(b.exDate, locale) : null },
            { label: t('sheet.note'), value: b.note },
            { label: t('sheet.source'), value: b.bookingSource === OWN_SOURCE ? null : b.bookingSource },
          ]}
        />
      )}
    </DetailSheet>
  );
}
