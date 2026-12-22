import { useTranslation } from 'react-i18next';
import { SelectGroup, SelectItem, SelectLabel } from '@/components/ui/Select';
import type { ScopeGroup } from '@/lib/scopeOptions';

/** The depots, grouped accounts and accounts of a file as groups of a select menu. */
export function ScopeSelectItems({ groups }: { groups: readonly ScopeGroup[] }) {
  const { t } = useTranslation();
  return groups.map((g) => (
    <SelectGroup key={g.id}>
      <SelectLabel>{t(`controls.scopeGroups.${g.id}`)}</SelectLabel>
      {g.options.map((o) => (
        <SelectItem key={o.value} value={o.value}>
          {o.label}
        </SelectItem>
      ))}
    </SelectGroup>
  ));
}
