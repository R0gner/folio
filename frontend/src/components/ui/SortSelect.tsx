import { ArrowDownWideNarrow, ArrowUpNarrowWide } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/Select';
import type { SortState } from '@/hooks/useSort';
import { cn } from '@/lib/cn';

export interface SortOption<T extends string> {
  value: T;
  label: string;
}

interface SortSelectProps<T extends string> {
  sort: SortState<T>;
  options: readonly SortOption<T>[];
  className?: string;
}

/**
 * Mobile-only sort selector (`Select` + Asc/Desc button) for a `PagedList`; desktop sorts via
 * the table headers of the same `useSortState`.
 */
export function SortSelect<T extends string>({ sort, options, className }: SortSelectProps<T>) {
  const { t } = useTranslation();
  const { sortBy, sortDir, setSortField, toggleDir } = sort;

  return (
    <div className={cn('flex md:hidden items-center gap-1.5', className)}>
      <Select value={sortBy} onValueChange={(v) => setSortField(v as T)}>
        <SelectTrigger aria-label={t('holdings.sortBy')} className="flex-1 h-10">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((opt) => (
            <SelectItem key={opt.value} value={opt.value}>
              {opt.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Button
        variant="secondary"
        size="icon"
        onClick={toggleDir}
        aria-label={t('holdings.sortDirection')}
        title={t('holdings.sortDirection')}
        className="h-10 w-10 shrink-0"
      >
        {sortDir === 'desc' ? (
          <ArrowDownWideNarrow className="h-4 w-4" />
        ) : (
          <ArrowUpNarrowWide className="h-4 w-4" />
        )}
      </Button>
    </div>
  );
}
