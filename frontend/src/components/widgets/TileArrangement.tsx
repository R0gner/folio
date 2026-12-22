import { useEffect, useRef } from 'react';
import { CircleHelp, GripVertical } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { DashboardWidget, ReportingPeriod } from '@/api/types';
import { ReorderList } from '@/components/ui/ReorderList';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useReorder } from '@/hooks/useReorder';
import { FROM_TABLET } from '@/lib/breakpoints';
import { cn } from '@/lib/cn';
import { WIDTH_LABELS, type WidgetWidth } from '@/lib/dashboards';
import { gridDropPosition } from '@/lib/reorder';
import { periodCodeLabel } from '@/lib/reportingPeriods';
import { widgetDefinition } from './registry';
import { selectValue, widgetTitle } from './widget';

interface TileArrangementProps {
  widgets: readonly DashboardWidget[];
  periods: readonly ReportingPeriod[];
  /** Tile whose settings are open beside the arrangement. */
  selected?: string;
  onSelect: (id: string) => void;
  onReorder: (widgets: DashboardWidget[]) => void;
}

const SPAN: Record<number, string> = {
  3: 'col-span-3',
  4: 'col-span-4',
  6: 'col-span-6',
  8: 'col-span-8',
  12: 'col-span-12',
};

const widthLabel = (width: number) => WIDTH_LABELS[width as WidgetWidth] ?? '';

/**
 * The tiles of a dashboard to put in order and to open: on phones a list, from md on a grid with the widths
 * they have on wide screens. Drag by mouse anywhere on a tile, by touch at its handle; arrow keys on the handle.
 */
export function TileArrangement({ widgets, periods, selected, onSelect, onReorder }: TileArrangementProps) {
  const { t } = useTranslation();
  const asGrid = useMediaQuery(FROM_TABLET);
  const byId = new Map(widgets.map((w) => [w.id, w]));
  const props = {
    ids: widgets.map((w) => w.id),
    label: t('dashboards.tiles'),
    itemLabel: (id: string) => {
      const widget = byId.get(id);
      return widget ? widgetTitle(widget, widgetDefinition(widget.type), t) : '';
    },
    onSelect,
    onReorder: (ids: string[]) => onReorder(ids.map((id) => byId.get(id)).filter((w) => w !== undefined)),
  };
  const lines = (id: string) => {
    const widget = byId.get(id);
    return widget && <TileLines widget={widget} periods={periods} inGrid={asGrid} />;
  };
  return asGrid ? <TileGrid {...props} selected={selected} byId={byId} lines={lines} /> : <ReorderList {...props} rowContent={lines} />;
}

/** Icon, title, what else tells the tile apart, and its width. */
function TileLines({ widget, periods, inGrid }: { widget: DashboardWidget; periods: readonly ReportingPeriod[]; inGrid: boolean }) {
  const { t } = useTranslation();
  const definition = widgetDefinition(widget.type);
  const title = widgetTitle(widget, definition, t);
  const Icon = definition?.icon ?? CircleHelp;
  const details = [
    definition ? t(`dashboards.widgets.${widget.type}.name`) : t('dashboards.unknownType'),
    ...(definition?.options ?? []).map((option) => {
      if (option.kind !== 'select') return '';
      const choice = option.choices.find((c) => c.value === selectValue({ options: [option] }, widget.options, option.key));
      return choice ? t(choice.labelKey, { count: choice.count }) : '';
    }),
    widget.period ? periodCodeLabel(widget.period, periods, t) : '',
    widget.filter ? t('dashboards.ownFilter') : '',
  ].filter((text) => text && text !== title);
  return (
    <>
      {!inGrid && <Icon className="h-4 w-4 shrink-0 text-fg-muted" aria-hidden="true" />}
      <span className="min-w-0 flex-1 py-1.5">
        <span className={cn('text-sm font-medium', inGrid ? 'line-clamp-2 break-words' : 'block truncate')} title={title}>{title}</span>
        {details.length > 0 && <span className="block truncate text-xs font-normal text-fg-muted">{details.join(' · ')}</span>}
      </span>
      {/* The narrowest tiles of the grid need the room for their name, and their width is plain to see. */}
      <span className={cn('shrink-0 rounded-md border border-border px-1.5 py-0.5 text-xs font-normal text-fg-muted tabular-nums', inGrid && widget.width === 3 && 'sr-only')}>
        <span className="sr-only">{t('dashboards.width')} </span>
        {widthLabel(widget.width)}
      </span>
    </>
  );
}

function TileGrid({
  ids,
  label,
  itemLabel,
  selected,
  onSelect,
  onReorder,
  byId,
  lines,
}: {
  ids: string[];
  label: string;
  itemLabel: (id: string) => string;
  selected?: string;
  onSelect: (id: string) => void;
  onReorder: (ids: string[]) => void;
  byId: ReadonlyMap<string, DashboardWidget>;
  lines: (id: string) => React.ReactNode;
}) {
  const { t } = useTranslation();
  const listRef = useRef<HTMLOListElement>(null);
  const { drag, announcement, startDrag, onHandleKey, endedDrag } = useReorder({ ids, onReorder, itemLabel, listRef, locate: gridDropPosition });

  // A tile just added is at the end, possibly below the screen.
  useEffect(() => {
    listRef.current?.querySelector('[data-selected]')?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  return (
    <div className="relative">
      <ol ref={listRef} aria-label={label} className="grid grid-cols-12 gap-2 select-none">
        {ids.map((id) => {
          const width = byId.get(id)?.width ?? 12;
          const isSelected = id === selected;
          return (
            <li
              key={id}
              data-selected={isSelected || undefined}
              className={cn(
                'flex min-w-0 scroll-my-24 items-stretch rounded-lg border bg-surface',
                SPAN[width],
                width === 3 ? 'min-h-16' : 'min-h-20',
                drag?.id === id ? 'border-accent bg-accent/15' : isSelected ? 'border-accent bg-accent/8' : 'border-border hover:border-border-strong',
              )}
            >
              <button
                type="button"
                data-swipe-ignore=""
                aria-label={t('reorder.handle', { name: itemLabel(id) })}
                title={t('reorder.handle', { name: itemLabel(id) })}
                className="flex w-7 tap:w-11 shrink-0 cursor-grab touch-none items-center justify-center rounded-lg text-fg-subtle active:cursor-grabbing focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                onPointerDown={(e) => startDrag(e, id)}
                onKeyDown={(e) => onHandleKey(e, id)}
                onClick={(e) => !endedDrag(e) && onSelect(id)}
              >
                <GripVertical className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-current={isSelected || undefined}
                className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg pr-2 text-left text-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                // A finger scrolls the page here; only the handle drags by touch.
                onPointerDown={(e) => e.pointerType === 'mouse' && startDrag(e, id)}
                onClick={(e) => !endedDrag(e) && onSelect(id)}
              >
                {lines(id)}
              </button>
            </li>
          );
        })}
      </ol>
      {drag?.line && (
        <div
          aria-hidden="true"
          className={cn('pointer-events-none absolute rounded-full bg-accent', drag.line.vertical ? 'w-1' : 'h-1')}
          style={
            drag.line.vertical
              ? { left: drag.line.left + (drag.line.left === 0 ? -6 : 2), top: drag.line.top, height: drag.line.length }
              : { left: drag.line.left, top: drag.line.top + (drag.line.top === 0 ? -6 : 2), width: drag.line.length }
          }
        />
      )}
      <span role="status" className="sr-only">
        {announcement}
      </span>
    </div>
  );
}
