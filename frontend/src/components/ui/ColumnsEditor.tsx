import { useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { BottomSheet } from '@/components/ui/Dialog';
import { FilterGroup } from '@/components/ui/ListHeader';
import { ReorderList } from '@/components/ui/ReorderList';

export interface ColumnOption {
  id: string;
  /** Full name, in the list of shown columns ("Kursänderung 1 Jahr"). */
  label: string;
  /** Chip text inside its group ("1J"); defaults to `label`. */
  short?: string;
  group: string;
}

/**
 * Picks and orders the columns of a `ConfigurableList`: the shown columns on top (a `ReorderList`; ✕ hides
 * one), then every available column as chips by group (a tap shows or hides it, new ones go to the end).
 * Nothing is written until "Übernehmen". Dialog on desktop, bottom sheet on phones.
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
  phoneHint,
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
  /** What phones show of the choice, when that is not simply the first two columns. */
  phoneHint?: string;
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
      {phoneHint && <p className="mb-2 text-xs text-fg-muted md:hidden">{phoneHint}</p>}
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
  const label = (id: string) => options.find((o) => o.id === id)?.label ?? id;
  const groups = [...new Set(options.map((o) => o.group))];

  return (
    <div className="space-y-2">
      {ids.length > 0 && (
        <ReorderList
          ids={ids}
          onReorder={setIds}
          label={t('columns.shown')}
          itemLabel={label}
          action={(id) => (
            <Button
              variant="ghost"
              size="iconSm"
              aria-label={t('columns.hide', { name: label(id) })}
              title={t('columns.hide', { name: label(id) })}
              onClick={() => setIds((list) => list.filter((x) => x !== id))}
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          )}
        />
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
