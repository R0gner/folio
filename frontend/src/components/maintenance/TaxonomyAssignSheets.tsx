import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Landmark, Layers } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { StructureTaxonomy } from '@/api/types';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { BottomSheet } from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { EmptyState, MutationError } from '@/components/ui/QueryState';
import { SearchInput } from '@/components/ui/SearchInput';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useDataChangesMutation } from '@/hooks/useQueries';
import { cn } from '@/lib/cn';
import {
  buildBulkAssignChange,
  buildVehicleAssignmentsMap,
  toPercent,
  type FlatCategory,
  type VehicleRef,
} from '@/lib/taxonomyForm';

const UNSELECTED = '__none';

/** Clean sheet to rename a classification (opened from the topbar ⋯ menu). */
export function RenameTaxonomySheet({
  open,
  onOpenChange,
  taxonomy,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  taxonomy: StructureTaxonomy;
}) {
  const { t } = useTranslation();
  const mutation = useDataChangesMutation();
  const [name, setName] = useState(taxonomy.name);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (open && !wasOpen.current) {
      setName(taxonomy.name);
      mutation.reset();
    }
    wasOpen.current = open;
  }, [open, taxonomy.name, mutation]);

  const trimmed = name.trim();
  const canSave = Boolean(trimmed) && trimmed !== taxonomy.name;

  const submit = () => {
    if (!canSave || mutation.isPending) return;
    mutation.mutate([{ op: 'taxonomy.update', input: { id: taxonomy.id, name: trimmed } }], {
      onSuccess: () => onOpenChange(false),
    });
  };

  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => {
        if (!mutation.isPending) onOpenChange(next);
      }}
      title={t('data.taxonomies.renameClassification')}
      footer={
        <>
          <Button type="button" variant="secondary" disabled={mutation.isPending} onClick={() => onOpenChange(false)}>
            {t('data.cancel')}
          </Button>
          <Button type="button" variant="default" busy={mutation.isPending} disabled={!canSave} onClick={submit}>
            {t('data.save')}
          </Button>
        </>
      }
    >
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="space-y-3"
      >
        <FormField label={t('data.taxonomies.name')}>
          {(f) => (
            <Input
              {...f}
              autoFocus
              value={name}
              maxLength={200}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </FormField>
        <MutationError mutation={mutation} />
      </form>
    </BottomSheet>
  );
}

/**
 * Multi-select picker sheet (`+ Assign` in the category inspector) to assign securities and cash
 * accounts directly to the currently open category via `taxonomy.assign`.
 */
export function AssignVehiclesSheet({
  open,
  onOpenChange,
  taxonomy,
  flat,
  categoryId,
  categoryName,
  vehicles,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  taxonomy: StructureTaxonomy;
  flat: readonly FlatCategory[];
  categoryId: string;
  categoryName: string;
  vehicles: readonly VehicleRef[];
}) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const mutation = useDataChangesMutation();
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const wasOpen = useRef(false);

  useEffect(() => {
    if (open && !wasOpen.current) {
      setSearch('');
      setPicked(new Set());
      mutation.reset();
    }
    wasOpen.current = open;
  }, [open, mutation]);

  const assignmentsMap = useMemo(() => buildVehicleAssignmentsMap(flat), [flat]);
  const categoryNameById = useMemo(() => new Map(flat.map((c) => [c.node.id, c.node.name])), [flat]);

  const candidates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vehicles
      .filter((v) => {
        // Hide items already assigned to this exact category.
        const current = assignmentsMap.get(v.uuid) ?? [];
        if (current.some((c) => c.categoryId === categoryId)) return false;
        // Hide retired vehicles unless the user explicitly searches for them.
        if (v.retired && !q) return false;
        if (!q) return true;
        return v.name.toLowerCase().includes(q) || (v.sublabel?.toLowerCase().includes(q) ?? false);
      })
      .sort((a, b) => {
        const aAssigned = (assignmentsMap.get(a.uuid)?.length ?? 0) > 0 ? 1 : 0;
        const bAssigned = (assignmentsMap.get(b.uuid)?.length ?? 0) > 0 ? 1 : 0;
        // Unassigned vehicles first, then securities before accounts, then alphabetically.
        return aAssigned - bAssigned || a.kind.localeCompare(b.kind) * -1 || a.name.localeCompare(b.name);
      });
  }, [vehicles, assignmentsMap, categoryId, search]);

  const toggle = (uuid: string) => {
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(uuid)) next.delete(uuid);
      else next.add(uuid);
      return next;
    });
  };

  const apply = () => {
    if (picked.size === 0 || mutation.isPending) return;
    const change = buildBulkAssignChange(
      taxonomy.id,
      flat,
      [...picked].map((uuid) => ({ uuid, categoryId })),
    );
    mutation.mutate([change], { onSuccess: () => onOpenChange(false) });
  };

  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => {
        if (!mutation.isPending) onOpenChange(next);
      }}
      title={t('data.taxonomies.assignToCategoryTitle', { name: categoryName })}
      tall
      pinned={
        <SearchInput
          value={search}
          onValueChange={setSearch}
          label={t('data.taxonomies.searchVehicles')}
        />
      }
      footer={
        <>
          <Button type="button" variant="secondary" disabled={mutation.isPending} onClick={() => onOpenChange(false)}>
            {t('data.cancel')}
          </Button>
          <Button type="button" variant="default" busy={mutation.isPending} disabled={picked.size === 0} onClick={apply}>
            {picked.size > 0
              ? t('data.taxonomies.assignCount', { count: picked.size })
              : t('data.taxonomies.assignAction')}
          </Button>
        </>
      }
    >
      <div className="space-y-2">
        <MutationError mutation={mutation} />
        {candidates.length === 0 ? (
          <EmptyState title={t('data.taxonomies.noAssignableVehicles')} />
        ) : (
          <ul className="divide-y divide-border/70 -mx-1">
            {candidates.map((v) => {
              const selected = picked.has(v.uuid);
              const existing = assignmentsMap.get(v.uuid) ?? [];
              const usedWeight = existing.reduce((s, e) => s + e.weight, 0);
              const free = Math.max(0, 10000 - usedWeight);
              const existingNames = existing
                .map((e) => categoryNameById.get(e.categoryId))
                .filter(Boolean)
                .join(', ');

              return (
                <li key={v.uuid}>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={selected}
                    onClick={() => toggle(v.uuid)}
                    className={cn(
                      'w-full flex items-center gap-3 rounded-lg px-2 py-2.5 tap:min-h-11 text-left transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
                      selected ? 'bg-accent/10' : 'hover:bg-surface-hover',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors',
                        selected
                          ? 'border-accent bg-accent text-accent-fg'
                          : 'border-border-strong bg-surface',
                      )}
                    >
                      {selected && <Check className="h-3.5 w-3.5 stroke-[2.5]" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 min-w-0">
                        {v.kind === 'ACCOUNT' ? (
                          <Landmark className="h-3.5 w-3.5 text-fg-subtle shrink-0" aria-hidden="true" />
                        ) : (
                          <Layers className="h-3.5 w-3.5 text-fg-subtle shrink-0" aria-hidden="true" />
                        )}
                        <span className="truncate text-sm font-medium text-fg">{v.name}</span>
                      </span>
                      <span className="block truncate text-xs text-fg-muted">
                        {v.sublabel ?? (v.kind === 'ACCOUNT' ? t('data.taxonomies.accountKind') : t('data.taxonomies.securityKind'))}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      {existing.length === 0 ? (
                        <Badge variant="default">{t('data.taxonomies.unassigned')}</Badge>
                      ) : free > 0 ? (
                        <Badge variant={selected ? 'default' : 'accent'} className="tabular-nums">
                          {t('data.taxonomies.freeShareBadge', { percent: toPercent(free, locale) })}
                        </Badge>
                      ) : (
                        <span className="block max-w-[9rem] truncate text-[11px] text-fg-subtle" title={existingNames}>
                          {t('data.taxonomies.reassignFrom', { name: existingNames })}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </BottomSheet>
  );
}

/**
 * Batch quick-assign sheet for unassigned securities & accounts in this taxonomy
 * (opened from the tree footer banner or header unassigned chip).
 */
export function QuickAssignUnassignedSheet({
  open,
  onOpenChange,
  taxonomy,
  flat,
  unassigned,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  taxonomy: StructureTaxonomy;
  flat: readonly FlatCategory[];
  unassigned: readonly VehicleRef[];
}) {
  const { t } = useTranslation();
  const mutation = useDataChangesMutation();
  const [search, setSearch] = useState('');
  const [choices, setChoices] = useState<Record<string, string>>({});
  const wasOpen = useRef(false);

  useEffect(() => {
    if (open && !wasOpen.current) {
      setSearch('');
      setChoices({});
      mutation.reset();
    }
    wasOpen.current = open;
  }, [open, mutation]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return unassigned;
    return unassigned.filter(
      (v) => v.name.toLowerCase().includes(q) || (v.sublabel?.toLowerCase().includes(q) ?? false),
    );
  }, [unassigned, search]);

  const entries = useMemo(
    () =>
      Object.entries(choices)
        .filter(([, categoryId]) => Boolean(categoryId) && categoryId !== UNSELECTED)
        .map(([uuid, categoryId]) => ({ uuid, categoryId })),
    [choices],
  );

  const apply = () => {
    if (entries.length === 0 || mutation.isPending) return;
    const change = buildBulkAssignChange(taxonomy.id, flat, entries);
    mutation.mutate([change], { onSuccess: () => onOpenChange(false) });
  };

  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => {
        if (!mutation.isPending) onOpenChange(next);
      }}
      title={t('data.taxonomies.quickAssignTitle')}
      tall
      pinned={
        <SearchInput
          value={search}
          onValueChange={setSearch}
          label={t('data.taxonomies.searchVehicles')}
        />
      }
      footer={
        <>
          <Button type="button" variant="secondary" disabled={mutation.isPending} onClick={() => onOpenChange(false)}>
            {t('data.cancel')}
          </Button>
          <Button type="button" variant="default" busy={mutation.isPending} disabled={entries.length === 0} onClick={apply}>
            {entries.length > 0
              ? t('data.taxonomies.assignCount', { count: entries.length })
              : t('data.taxonomies.assignAction')}
          </Button>
        </>
      }
    >
      <div className="space-y-2">
        <MutationError mutation={mutation} />
        {visible.length === 0 ? (
          <EmptyState title={t('data.taxonomies.allAssigned')} />
        ) : (
          <ul className="divide-y divide-border/70">
            {visible.map((v) => (
              <li key={v.uuid} className="flex flex-col sm:flex-row sm:items-center gap-2 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {v.kind === 'ACCOUNT' ? (
                      <Landmark className="h-3.5 w-3.5 text-fg-subtle shrink-0" aria-hidden="true" />
                    ) : (
                      <Layers className="h-3.5 w-3.5 text-fg-subtle shrink-0" aria-hidden="true" />
                    )}
                    <span className="truncate text-sm font-medium text-fg">{v.name}</span>
                  </div>
                  {v.sublabel && <div className="truncate text-xs text-fg-muted">{v.sublabel}</div>}
                </div>
                <Select
                  value={choices[v.uuid] ?? UNSELECTED}
                  onValueChange={(next) =>
                    setChoices((prev) => ({ ...prev, [v.uuid]: next }))
                  }
                >
                  <SelectTrigger
                    size="sm"
                    aria-label={t('data.taxonomies.categoryForVehicle', { name: v.name })}
                    className="w-full sm:w-48 shrink-0"
                  >
                    <SelectValue placeholder={t('data.taxonomies.chooseCategory')} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={UNSELECTED}>{t('data.taxonomies.skipAssign')}</SelectItem>
                    {flat.map((c) => (
                      <SelectItem key={c.node.id} value={c.node.id}>
                        {c.path}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </li>
            ))}
          </ul>
        )}
      </div>
    </BottomSheet>
  );
}
