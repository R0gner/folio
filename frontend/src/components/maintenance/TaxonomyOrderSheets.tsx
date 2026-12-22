import { useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Change, StructureCategory, StructureTaxonomy } from '@/api/types';
import { Button } from '@/components/ui/Button';
import { BottomSheet } from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/FormField';
import { MutationError } from '@/components/ui/QueryState';
import { ReorderList } from '@/components/ui/ReorderList';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';
import { Switch } from '@/components/ui/Switch';
import { useDataChangesMutation } from '@/hooks/useQueries';
import { siblingsOf, TOP_LEVEL, type FlatCategory } from '@/lib/taxonomyForm';

interface SheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Order of the classifications of a file, as every picker and PP's navigation lists them. */
export function TaxonomyOrderSheet({ taxonomies, ...props }: SheetProps & { taxonomies: readonly StructureTaxonomy[] }) {
  const { t } = useTranslation();
  const [ids, setIds] = useDraftWhileOpen<string[] | null>(props.open, null);
  const names = useMemo(() => new Map(taxonomies.map((x) => [x.id, x.name])), [taxonomies]);
  return (
    <OrderSheet
      {...props}
      title={t('data.taxonomies.orderTitle')}
      changes={ids ? [{ op: 'taxonomy.reorder', input: { ids } }] : []}
    >
      <ReorderList
        ids={ids ?? taxonomies.map((x) => x.id)}
        onReorder={setIds}
        label={t('data.taxonomies.orderTitle')}
        itemLabel={(id) => names.get(id) ?? ''}
      />
    </OrderSheet>
  );
}

type SortMode = 'HAND' | 'NAME' | 'VALUE';

interface CategoryDraft {
  level: string;
  mode: SortMode;
  deep: boolean;
  /** Levels ordered by hand, by the id of their parent. */
  hand: Record<string, string[]>;
}

const UNSORTED: CategoryDraft = { level: TOP_LEVEL, mode: 'HAND', deep: true, hand: {} };

/** Sorts the categories of a classification: a level by hand, or it and all below by name or value as in PP. */
export function CategoryOrderSheet({
  taxonomy,
  flat,
  ...props
}: SheetProps & { taxonomy: StructureTaxonomy; flat: readonly FlatCategory[] }) {
  const { t } = useTranslation();
  const [draft, setDraft] = useDraftWhileOpen<CategoryDraft>(props.open, UNSORTED);
  const set = (next: Partial<CategoryDraft>) => setDraft({ ...draft, ...next });
  const { level, mode, deep, hand } = draft;

  const categories = siblingsOf(flat, taxonomy.categories, level);
  const names = new Map(categories.map((c) => [c.id, c.name]));
  const parents = flat.filter((c) => isSortable(c.node));
  const hasLevelsBelow = categories.some(isSortable);
  const parentInput = (id: string) => (id === TOP_LEVEL ? {} : { parentId: id });

  const changes: Change[] =
    mode === 'HAND'
      ? Object.entries(hand).map(([id, ids]) => ({
          op: 'category.reorder',
          input: { taxonomyId: taxonomy.id, ...parentInput(id), ids },
        }))
      : [
          {
            op: 'category.sort',
            input: { taxonomyId: taxonomy.id, ...parentInput(level), by: mode, recursive: deep },
          },
        ];

  return (
    <OrderSheet {...props} title={t('data.taxonomies.sortTitle')} changes={changes}>
      {parents.length > 0 && (
        <FormField label={t('data.taxonomies.sortLevel')}>
          {(f) => (
            <Select value={level} onValueChange={(next) => set({ level: next })}>
              <SelectTrigger {...f} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={TOP_LEVEL}>{t('data.taxonomies.topLevelNamed', { name: taxonomy.name })}</SelectItem>
                {parents.map((c) => (
                  <SelectItem key={c.node.id} value={c.node.id}>
                    {c.path}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </FormField>
      )}
      <SegmentedControl<SortMode>
        value={mode}
        onValueChange={(next) => set({ mode: next })}
        ariaLabel={t('data.taxonomies.sortBy')}
        options={[
          { value: 'HAND', label: t('data.taxonomies.sortHand') },
          { value: 'NAME', label: t('data.taxonomies.sortName') },
          { value: 'VALUE', label: t('data.taxonomies.sortValue') },
        ]}
      />
      {mode === 'HAND' ? (
        <ReorderList
          key={level}
          ids={hand[level] ?? categories.map((c) => c.id)}
          onReorder={(ids) => set({ hand: { ...hand, [level]: ids } })}
          label={t('data.taxonomies.sortTitle')}
          itemLabel={(id) => names.get(id) ?? ''}
        />
      ) : (
        <div className="space-y-2">
          <p className="text-sm text-fg-muted">
            {t(mode === 'NAME' ? 'data.taxonomies.sortNameHint' : 'data.taxonomies.sortValueHint')}
          </p>
          {hasLevelsBelow && (
            <Switch
              checked={deep}
              onCheckedChange={(next) => set({ deep: next })}
              label={t('data.taxonomies.sortDeep')}
              className="w-full justify-between text-sm text-fg"
            />
          )}
        </div>
      )}
    </OrderSheet>
  );
}

function isSortable(node: StructureCategory): boolean {
  return node.children.length > 1;
}

/** Sheet around an order that is saved in one go. */
function OrderSheet({
  open,
  onOpenChange,
  title,
  changes,
  children,
}: SheetProps & { title: string; changes: Change[]; children: ReactNode }) {
  const { t } = useTranslation();
  const mutation = useDataChangesMutation();
  const close = (next: boolean) => {
    if (mutation.isPending) return;
    mutation.reset();
    onOpenChange(next);
  };
  return (
    <BottomSheet
      open={open}
      onOpenChange={close}
      title={title}
      footer={
        <>
          <Button type="button" variant="secondary" disabled={mutation.isPending} onClick={() => close(false)}>
            {t('data.cancel')}
          </Button>
          <Button
            type="button"
            busy={mutation.isPending}
            disabled={changes.length === 0}
            onClick={() => mutation.mutate(changes, { onSuccess: () => onOpenChange(false) })}
          >
            {t('data.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {children}
        <MutationError mutation={mutation} />
      </div>
    </BottomSheet>
  );
}

/** State that starts over each time the sheet opens. */
function useDraftWhileOpen<T>(open: boolean, initial: T) {
  const [wasOpen, setWasOpen] = useState(open);
  const state = useState<T>(initial);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) state[1](initial);
  }
  return state;
}
