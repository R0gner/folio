import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Briefcase, Layers, Pencil, Plus, SlidersHorizontal, Wallet } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { PageAction } from '@/lib/pageActions';
import { dataAccountPath, dataClientFilterPath, dataDashboardPath, dataPlanPath, dataSecurityPath, dataTaxonomyPath, dataTransactionPath, newDashboardPath } from '@/lib/routes';
import { useAccountsQuery, useCanWrite } from './useQueries';

/**
 * The ⋯ menu entries that lead from a view into a maintenance mask, in one place: pages and sections only
 * say what they show, so moving an entry between the top bar and a section menu stays a one-line change.
 * Without write access every list is empty (no menu).
 */
export type EditContext =
  /** Bookings list (and other views of all bookings): a new booking. */
  | { kind: 'transactions' }
  /** Savings plans, `selected` = the name of the plan on screen. */
  | { kind: 'plans'; selected?: string }
  /** Dividends view: a new booking preset to type dividend. */
  | { kind: 'dividends' }
  /** Accounts & depots view, `selected` = the account or depot whose statement is open. */
  | { kind: 'accounts'; selected?: string }
  /** Security detail page. */
  | { kind: 'security'; uuid: string }
  /** Allocation view, `selected` = the taxonomy on screen. */
  | { kind: 'taxonomies'; selected?: string }
  /** The overview: a dashboard of one's own to put next to it. */
  | { kind: 'overview' }
  /** One of the user's dashboards. */
  | { kind: 'dashboard'; id: string };

export function useEditActions(context: EditContext): readonly PageAction[] {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const canWrite = useCanWrite();
  const accounts = useAccountsQuery().data;
  const key = JSON.stringify(context);

  return useMemo(() => {
    if (!canWrite) return [];
    const newBooking = (params?: Record<string, string>): PageAction => ({
      id: 'new-booking',
      label: t('data.newBooking'),
      icon: Plus,
      onSelect: () => navigate(dataTransactionPath('new', params)),
    });
    const newDashboard: PageAction = {
      id: 'new-dashboard',
      label: t('dashboards.new'),
      icon: Plus,
      onSelect: () => navigate(newDashboardPath()),
    };
    switch (context.kind) {
      case 'overview':
        return [newDashboard];
      case 'dashboard':
        return [
          { id: 'edit', label: t('dashboards.edit'), icon: Pencil, group: 'item', onSelect: () => navigate(dataDashboardPath(context.id), { state: { fromDashboard: true } }) },
          newDashboard,
        ];
      case 'transactions':
        return [newBooking()];
      case 'plans': {
        const { selected } = context;
        return [
          selected
            ? { id: 'edit', label: t('plans.edit'), icon: Pencil, group: 'item', onSelect: () => navigate(dataPlanPath(selected)) }
            : { id: 'manage-plans', label: t('plans.manage'), icon: SlidersHorizontal, group: 'item', onSelect: () => navigate(dataPlanPath()) },
          { id: 'new-plan', label: t('data.plans.new'), icon: Plus, onSelect: () => navigate(dataPlanPath(undefined, true)) },
        ];
      }
      case 'dividends':
        return [{ ...newBooking({ type: 'DIVIDENDS' }), id: 'new-dividend', label: t('data.newDividend') }];
      case 'security':
        return [
          newBooking({ security: context.uuid }),
          { id: 'edit', label: t('data.securities.edit'), icon: Pencil, onSelect: () => navigate(dataSecurityPath(context.uuid)) },
        ];
      case 'taxonomies': {
        const items: PageAction[] = [];
        if (context.selected) {
          const id = context.selected;
          items.push({ id: 'edit', label: t('data.taxonomies.edit'), icon: Pencil, group: 'item', onSelect: () => navigate(dataTaxonomyPath(id)) });
        }
        items.push({ id: 'new-taxonomy', label: t('data.taxonomies.new'), icon: Plus, onSelect: () => navigate(dataTaxonomyPath('new')) });
        return items;
      }
      case 'accounts': {
        const { selected } = context;
        const isDepot = Boolean(selected && accounts?.portfolios.some((p) => p.uuid === selected));
        const isAccount = Boolean(selected && accounts?.accounts.some((a) => a.uuid === selected));
        const items: PageAction[] = [];
        if (selected && (isDepot || isAccount)) {
          items.push({ ...newBooking(isDepot ? { depot: selected } : { account: selected }), group: 'item' });
        }
        items.push({
          group: 'item',
          id: 'manage-accounts',
          label: t('data.accounts.manage'),
          icon: SlidersHorizontal,
          onSelect: () => navigate(dataAccountPath()),
        });
        items.push({
          group: 'item',
          id: 'manage-groups',
          label: t('data.groups.manage'),
          icon: Layers,
          onSelect: () => navigate(dataClientFilterPath()),
        });
        items.push(
          { id: 'new-account', label: t('data.accounts.newAccount'), icon: Wallet, onSelect: () => navigate(dataAccountPath('new-account')) },
          { id: 'new-depot', label: t('data.accounts.newDepot'), icon: Briefcase, onSelect: () => navigate(dataAccountPath('new-depot')) },
        );
        return items;
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for the context's contents
  }, [key, canWrite, accounts, t, navigate]);
}
