import { Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { WIDGET_TYPES, widgetDefinition } from './registry';
import { WIDGET_GROUPS } from './widget';

/** Every tile there is, by kind, to add one. */
export function TileTypeList({ onAdd }: { onAdd: (type: string) => void }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-4">
      {WIDGET_GROUPS.map((group) => {
        const label = t(`dashboards.groups.${group}`);
        return (
          <div key={group} className="space-y-1.5">
            <h3 className="text-xs font-medium text-fg-muted">{label}</h3>
            <ul aria-label={label} className="divide-y divide-border overflow-hidden rounded-lg border border-border">
            {WIDGET_TYPES.filter((type) => widgetDefinition(type)?.group === group).map((type) => {
              const Icon = widgetDefinition(type)?.icon ?? Plus;
              return (
                <li key={type}>
                  <button
                    type="button"
                    onClick={() => onAdd(type)}
                    className="flex min-h-14 w-full cursor-pointer items-center gap-3 px-3 py-2 text-left hover:bg-surface-hover focus:outline-none focus-visible:bg-surface-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent/12 text-accent">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-fg">{t(`dashboards.widgets.${type}.name`)}</span>
                      <span className="block text-xs text-fg-muted">{t(`dashboards.widgets.${type}.description`)}</span>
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
