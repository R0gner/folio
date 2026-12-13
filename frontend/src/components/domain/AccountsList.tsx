import type { ReactNode } from 'react';
import { Briefcase, ChevronRight, Wallet } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type {
  AccountsResponse,
  CashAccountSummary,
  PortfolioAccountSummary,
} from '@/api/types';
import { Badge } from '@/components/ui/Badge';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { cn } from '@/lib/cn';
import { formatCurrency } from '@/lib/format';

export type AccountsListItem =
  | { kind: 'ACCOUNT'; item: CashAccountSummary }
  | { kind: 'PORTFOLIO'; item: PortfolioAccountSummary };

export interface AccountsListProps {
  data: AccountsResponse;
  /** Show retired items; the selected one stays listed either way. */
  showRetired: boolean;
  selectedUuid?: string;
  onSelect: (uuid: string) => void;
  /** Extra per-row controls (e.g. edit buttons in the data-maintenance view). */
  renderRowActions?: (entry: AccountsListItem) => ReactNode;
  className?: string;
}

/**
 * Read-only list of cash accounts and depots with their current balance / value.
 * Shared by the "Accounts & Depots" analysis view and, later, the data-maintenance view.
 */
export function AccountsList({
  data,
  showRetired,
  selectedUuid,
  onSelect,
  renderRowActions,
  className,
}: AccountsListProps) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const listed = (item: { uuid: string; retired: boolean }) => showRetired || !item.retired || item.uuid === selectedUuid;
  const accounts = data.accounts.filter(listed);
  const portfolios = data.portfolios.filter(listed);
  const accountNames = new Map(data.accounts.map((a) => [a.uuid, a.name]));

  if (accounts.length === 0 && portfolios.length === 0) {
    return (
      <p className="px-3.5 py-6 md:px-4 text-sm text-fg-muted">
        {data.accounts.length + data.portfolios.length === 0
          ? t('accounts.empty')
          : t('accounts.noneActive')}
      </p>
    );
  }

  return (
    <div className={cn('divide-y divide-border', className)}>
      {accounts.length > 0 && (
        <Section
          title={t('accounts.cashAccounts')}
          total={formatCurrency(showRetired ? data.cashTotal : data.activeCashTotal, data.currency, locale)}
        >
          {accounts.map((a) => (
            <Row
              key={a.uuid}
              icon={<Wallet className="h-4 w-4" aria-hidden="true" />}
              name={a.name}
              retired={a.retired}
              subline={a.currency}
              value={formatCurrency(a.balance, a.currency, locale)}
              subValue={
                a.currency !== data.currency
                  ? formatCurrency(a.balanceInReportingCurrency, data.currency, locale)
                  : undefined
              }
              negative={a.balance < 0}
              selected={a.uuid === selectedUuid}
              onSelect={() => onSelect(a.uuid)}
              actions={renderRowActions?.({ kind: 'ACCOUNT', item: a })}
            />
          ))}
        </Section>
      )}
      {portfolios.length > 0 && (
        <Section
          title={t('accounts.depots')}
          total={formatCurrency(showRetired ? data.securitiesTotal : data.activeSecuritiesTotal, data.currency, locale)}
        >
          {portfolios.map((p) => {
            const refName = p.referenceAccountUuid ? accountNames.get(p.referenceAccountUuid) : undefined;
            return (
              <Row
                key={p.uuid}
                icon={<Briefcase className="h-4 w-4" aria-hidden="true" />}
                name={p.name}
                retired={p.retired}
                subline={[t('accounts.positionsCount', { count: p.positionsCount }), refName]
                  .filter(Boolean)
                  .join(' · ')}
                value={formatCurrency(p.marketValue, data.currency, locale)}
                selected={p.uuid === selectedUuid}
                onSelect={() => onSelect(p.uuid)}
                actions={renderRowActions?.({ kind: 'PORTFOLIO', item: p })}
              />
            );
          })}
        </Section>
      )}
    </div>
  );
}

function Section({ title, total, children }: { title: string; total: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <div className="flex items-baseline justify-between gap-2 px-3.5 md:px-4 pt-3 pb-1.5">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-fg-muted">{title}</h2>
        <span className="text-xs font-medium tabular-nums text-fg-muted">{total}</span>
      </div>
      <ul className="pb-1.5">{children}</ul>
    </section>
  );
}

interface RowProps {
  icon: ReactNode;
  name: string;
  retired: boolean;
  subline: string;
  value: string;
  subValue?: string;
  negative?: boolean;
  selected: boolean;
  onSelect: () => void;
  actions?: ReactNode;
}

function Row({ icon, name, retired, subline, value, subValue, negative, selected, onSelect, actions }: RowProps) {
  const { t } = useTranslation();
  return (
    <li className="flex items-center">
      <button
        type="button"
        onClick={onSelect}
        aria-current={selected ? 'true' : undefined}
        aria-label={t('accounts.openItem', { name })}
        className={cn(
          'flex-1 min-w-0 flex items-center gap-3 px-3.5 md:px-4 py-2.5 min-h-[56px] text-left cursor-pointer transition-[background-color] duration-100 focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent',
          selected ? 'bg-accent/10' : 'hover:bg-surface-hover active:bg-surface-hover',
        )}
      >
        <span
          className={cn(
            'h-8 w-8 shrink-0 rounded-lg flex items-center justify-center',
            selected ? 'bg-accent/15 text-accent' : 'bg-surface-hover text-fg-muted',
          )}
        >
          {icon}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 min-w-0">
            <span className={cn('text-sm font-medium truncate', retired ? 'text-fg-muted' : 'text-fg')}>
              {name}
            </span>
            {retired && (
              <Badge className="text-[10px] px-1.5 py-0 shrink-0">{t('accounts.retired')}</Badge>
            )}
          </span>
          <span className="block text-[11px] text-fg-muted truncate">{subline}</span>
        </span>
        <span className="text-right shrink-0">
          <span
            className={cn(
              'block text-sm font-semibold tabular-nums',
              negative ? 'text-negative' : 'text-fg',
            )}
          >
            {value}
          </span>
          {subValue && <span className="block text-[11px] tabular-nums text-fg-muted">{subValue}</span>}
        </span>
        <ChevronRight className="h-4 w-4 text-fg-subtle shrink-0 lg:hidden" aria-hidden="true" />
      </button>
      {actions}
    </li>
  );
}
