import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { EmptyState } from '@/components/ui/QueryState';
import { SearchInput } from '@/components/ui/SearchInput';
import { KPI_FIGURES } from './KpiWidget';
import { WIDGET_TYPES, widgetDefinition } from './registry';
import { WIDGET_GROUPS, type WidgetOptions } from './widget';

interface Offer {
  type: string;
  options?: WidgetOptions;
  name: string;
  description: string;
}

/** Every tile there is, by subject, to add one. The search also finds the single figures of the figure tile. */
export function TileTypeList({ onAdd }: { onAdd: (type: string, options?: WidgetOptions) => void }) {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const found = ({ name, description }: Offer) => {
    const text = `${name} ${description}`.toLowerCase();
    return words.every((word) => text.includes(word));
  };
  const offers: Offer[] = WIDGET_TYPES.map((type) => ({
    type,
    name: t(`dashboards.widgets.${type}.name`),
    description: t(`dashboards.widgets.${type}.description`),
  }));
  if (words.length > 0) {
    const description = t('dashboards.widgets.kpi.name');
    offers.push(...KPI_FIGURES.map((metric) => ({ type: 'kpi', options: { metric }, name: t(`dashboards.kpis.${metric}`), description })));
  }
  const shown = offers.filter(found);
  return (
    <div className="space-y-4">
      <SearchInput value={search} onValueChange={setSearch} label={t('dashboards.searchTiles')} />
      {shown.length === 0 && <EmptyState title={t('dashboards.noTileFound')} />}
      {WIDGET_GROUPS.map((group) => {
        const label = t(`dashboards.groups.${group}`);
        const ofGroup = shown.filter(({ type }) => widgetDefinition(type)?.group === group);
        if (ofGroup.length === 0) return null;
        return (
          <div key={group} className="space-y-1.5">
            <h3 className="text-xs font-medium text-fg-muted">{label}</h3>
            <ul aria-label={label} className="divide-y divide-border overflow-hidden rounded-lg border border-border">
              {ofGroup.map(({ type, options, name, description }) => {
                const Icon = widgetDefinition(type)?.icon ?? Plus;
                return (
                  <li key={`${type}-${options?.metric ?? ''}`}>
                    <button
                      type="button"
                      onClick={() => onAdd(type, options)}
                      className="flex min-h-14 w-full cursor-pointer items-center gap-3 px-3 py-2 text-left hover:bg-surface-hover focus:outline-none focus-visible:bg-surface-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent/12 text-accent">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-fg">{name}</span>
                        <span className="block text-xs text-fg-muted">{description}</span>
                      </span>
                      <Plus className="h-4 w-4 shrink-0 text-fg-subtle" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
