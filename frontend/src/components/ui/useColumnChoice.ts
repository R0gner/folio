import { useMemo, useState } from 'react';
import { Columns3 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ColumnOption } from '@/components/ui/ColumnsEditor';
import { isString, usePersistentState } from '@/hooks/usePersistentState';
import type { PageAction } from '@/lib/pageActions';

/**
 * The columns of a list as chosen on this device: the ids to show, the ⋯ menu entry that opens the choice and the
 * props of its `ColumnsEditor`. Without a choice (or back at the standard) `isDefault` is true. `defaults` is a
 * module constant.
 */
export function useColumnChoice(storageKey: string, options: readonly ColumnOption[], defaults: readonly string[]) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [stored, setStored] = usePersistentState<string[] | null>(storageKey, null, {
    storage: 'local',
    isValid: (v) => v === null || (Array.isArray(v) && v.every(isString)),
  });
  // Ids of a newer Folio, or of columns this list no longer has.
  const ids = useMemo(() => stored?.filter((id) => options.some((o) => o.id === id)) ?? defaults, [stored, options, defaults]);
  const action = useMemo<PageAction>(
    () => ({ id: 'columns', label: t('watchlists.columns'), icon: Columns3, onSelect: () => setOpen(true) }),
    [t],
  );
  return {
    ids,
    isDefault: stored === null,
    action,
    editor: {
      open,
      onOpenChange: setOpen,
      options,
      value: ids,
      defaults,
      onApply: (next: string[]) => {
        const standard = next.length === defaults.length && next.every((id, i) => id === defaults[i]);
        setStored(standard ? null : next);
        setOpen(false);
      },
    },
  };
}
