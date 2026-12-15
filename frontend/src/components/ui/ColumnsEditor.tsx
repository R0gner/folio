import { useRef, useState, type Dispatch, type KeyboardEvent, type PointerEvent, type ReactNode, type SetStateAction } from 'react';
import { GripVertical, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { BottomSheet } from '@/components/ui/Dialog';
import { FilterGroup } from '@/components/ui/ListHeader';
import { cn } from '@/lib/cn';

export interface ColumnOption {
  id: string;
  /** Full name, in the list of shown columns ("Kursänderung 1 Jahr"). */
  label: string;
  /** Chip text inside its group ("1J"); defaults to `label`. */
  short?: string;
  group: string;
}

/**
 * Picks and orders the columns of a `ConfigurableList`: the shown columns on top (drag the grip, or
 * focus it and use the arrow keys; ✕ hides one), then every available column as chips by group (a tap
 * shows or hides it, new ones go to the end). Nothing is written until "Übernehmen". Dialog on desktop,
 * bottom sheet on phones.
 */
export function ColumnsEditor({
  open,
  onOpenChange,
  options,
  value,
  defaults,
  onApply,
  busy = false,
  error,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  options: readonly ColumnOption[];
  value: readonly string[];
  defaults: readonly string[];
  onApply: (ids: string[]) => void;
  busy?: boolean;
  /** E.g. a `MutationError` of the save. */
  error?: ReactNode;
}) {
  const { t } = useTranslation();
  const [prevOpen, setPrevOpen] = useState(open);
  const [ids, setIds] = useState<string[]>(() => value.filter((id) => options.some((o) => o.id === id)));
  if (open && !prevOpen) {
    setPrevOpen(true);
    setIds(value.filter((id) => options.some((o) => o.id === id)));
  } else if (!open && prevOpen) {
    setPrevOpen(false);
  }
  const unchanged = ids.length === value.length && ids.every((id, i) => id === value[i]);

  return (
    <BottomSheet
      open={open}
      onOpenChange={(o) => !busy && onOpenChange(o)}
      title={t('columns.title')}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={() => setIds([...defaults])}>
            {t('columns.reset')}
          </Button>
          <Button busy={busy} disabled={unchanged} onClick={() => onApply(ids)}>
            {t('columns.apply')}
          </Button>
        </>
      }
    >
      <Draft options={options} ids={ids} setIds={setIds} error={error} />
    </BottomSheet>
  );
}

function Draft({
  options,
  ids,
  setIds,
  error,
}: {
  options: readonly ColumnOption[];
  ids: string[];
  setIds: Dispatch<SetStateAction<string[]>>;
  error?: ReactNode;
}) {
  const { t } = useTranslation();
  const [dragging, setDragging] = useState<string | null>(null);
  const itemRefs = useRef(new Map<string, HTMLLIElement>());
  const label = (id: string) => options.find((o) => o.id === id)?.label ?? id;
  const groups = [...new Set(options.map((o) => o.group))];

  const move = (id: string, to: number) =>
    setIds((list) => {
      const from = list.indexOf(id);
      if (from < 0 || to < 0 || to >= list.length || to === from) return list;
      const next = [...list];
      next.splice(from, 1);
      next.splice(to, 0, id);
      return next;
    });

  const onGripMove = (e: PointerEvent) => {
    if (!dragging) return;
    // Swap into the slot of the row under the pointer.
    const to = ids.findIndex((id) => {
      const rect = itemRefs.current.get(id)?.getBoundingClientRect();
      return rect !== undefined && e.clientY >= rect.top && e.clientY < rect.bottom;
    });
    if (to < 0) return;
    move(dragging, to);
  };

  const onGripKey = (e: KeyboardEvent, id: string) => {
    const step = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
    if (!step) return;
    e.preventDefault();
    move(id, ids.indexOf(id) + step);
  };

  return (
    <div className="space-y-2">
      {ids.length > 0 && (
        <ol className="rounded-lg border border-border divide-y divide-border" aria-label={t('columns.shown')}>
          {ids.map((id) => (
            <li
              key={id}
              ref={(el) => {
                if (el) itemRefs.current.set(id, el);
                else itemRefs.current.delete(id);
              }}
              className={cn('flex items-center gap-1 pr-1 text-sm text-fg bg-surface', dragging === id && 'bg-surface-hover')}
            >
              <button
                type="button"
                data-swipe-ignore=""
                aria-label={t('columns.move', { name: label(id) })}
                title={t('columns.move', { name: label(id) })}
                className="flex h-9 w-8 tap:h-11 tap:w-10 shrink-0 items-center justify-center text-fg-subtle cursor-grab active:cursor-grabbing touch-none focus:outline-none focus-visible:ring-1 focus-visible:ring-accent rounded-md"
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setDragging(id);
                }}
                onPointerMove={onGripMove}
                onPointerUp={() => setDragging(null)}
                onPointerCancel={() => setDragging(null)}
                onKeyDown={(e) => onGripKey(e, id)}
              >
                <GripVertical className="h-4 w-4" aria-hidden="true" />
              </button>
              <span className="flex-1 min-w-0 truncate">{label(id)}</span>
              <Button
                variant="ghost"
                size="iconSm"
                aria-label={t('columns.hide', { name: label(id) })}
                title={t('columns.hide', { name: label(id) })}
                onClick={() => setIds((list) => list.filter((x) => x !== id))}
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ol>
      )}
      <div className="divide-y divide-border">
        {groups.map((group) => {
          const chips = options.filter((o) => o.group === group).map((o) => ({ value: o.id, label: o.short ?? o.label }));
          const inGroup = new Set(chips.map((c) => c.value));
          return (
            <FilterGroup
              key={group}
              label={group}
              multiple
              chips={chips}
              value={ids.filter((id) => inGroup.has(id))}
              onChange={(selected) =>
                setIds((list) => [
                  ...list.filter((id) => !inGroup.has(id) || selected.includes(id)),
                  ...selected.filter((id) => !list.includes(id)),
                ])
              }
            />
          );
        })}
      </div>
      {error}
    </div>
  );
}
