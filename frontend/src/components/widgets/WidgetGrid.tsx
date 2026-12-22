import type { DashboardWidget, ReportingPeriod } from '@/api/types';
import { cn } from '@/lib/cn';
import { placeTiles } from '@/lib/dashboards';
import { WidgetTile } from './WidgetTile';

const DESKTOP_SPAN: Record<number, string> = {
  3: 'lg:col-span-3',
  4: 'lg:col-span-4',
  6: 'lg:col-span-6',
  8: 'lg:col-span-8',
  12: 'lg:col-span-12',
};

/** The tiles of a dashboard in their order; `placeTiles` says how many stand side by side at each width. */
export function WidgetGrid({ widgets, periods, fixed }: { widgets: readonly DashboardWidget[]; periods: readonly ReportingPeriod[]; fixed?: boolean }) {
  const places = placeTiles(widgets.map((w) => w.width));
  return (
    <div className="grid grid-cols-2 md:gap-5 lg:grid-cols-12">
      {widgets.map((widget, i) => {
        const place = places[i];
        return (
          <WidgetTile
            key={widget.id}
            widget={widget}
            periods={periods}
            fixed={fixed}
            className={cn(
              // Phones: edge to edge, tiles divided by lines, blocks by a gap.
              'border-b border-border',
              !place.phoneJoined && i > 0 && 'mt-3 border-t md:mt-0',
              place.phoneRight && 'border-l',
              place.phone === 2 && 'col-span-2',
              place.tablet === 2 ? 'md:col-span-2' : 'md:col-span-1',
              DESKTOP_SPAN[place.desktop],
            )}
          />
        );
      })}
    </div>
  );
}
