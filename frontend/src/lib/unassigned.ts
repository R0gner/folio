import type { TFunction } from 'i18next';
import type { HoldingsResponse, OverviewResponse, TaxonomiesResponse, TaxonomyCategory, TaxonomyHistoryResponse } from '@/api/types';

/** PP's pseudo category for unclassified holdings (the API sends an English name for it). */
export const UNASSIGNED_ID = '$unassigned$';

const named = <T extends { id: string; name: string }>(item: T, label: string): T =>
  item.id === UNASSIGNED_ID ? { ...item, name: label } : item;

const localizeCategories = (categories: TaxonomyCategory[], label: string): TaxonomyCategory[] =>
  categories.map((c) => named(c, label));

export const localizeTaxonomies = (data: TaxonomiesResponse, t: TFunction): TaxonomiesResponse => ({
  ...data,
  taxonomies: data.taxonomies.map((tax) => ({
    ...tax,
    categories: localizeCategories(tax.categories, t('taxonomies.unassigned')),
  })),
});

export const localizeTaxonomyHistory = (data: TaxonomyHistoryResponse, t: TFunction): TaxonomyHistoryResponse => ({
  ...data,
  categories: data.categories.map((c) => named(c, t('taxonomies.unassigned'))),
});

export const localizeHoldings = (data: HoldingsResponse, t: TFunction): HoldingsResponse => ({
  ...data,
  grouping: data.grouping && {
    ...data.grouping,
    groups: data.grouping.groups.map((g) => named(g, t('taxonomies.unassigned'))),
  },
});

export const localizeOverview = (data: OverviewResponse, t: TFunction): OverviewResponse => ({
  ...data,
  allocation: {
    ...data.allocation,
    slices: data.allocation.slices.map((s) => named(s, t('taxonomies.unassigned'))),
  },
});
