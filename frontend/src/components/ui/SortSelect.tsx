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
import { cn } from '@/lib/cn';

export interface SortOption<T extends string> {
  value: T;
  label: string;
}

interface SortSelectProps<T extends string> {
  sortBy: T;
  sortDir: 'asc' | 'desc';
  options: readonly SortOption<T>[];
  onSortFieldChange: (field: T) => void;
  onToggleDir: () => void;
  className?: string;
}

/**
 * Canonical compact mobile-only sort selector (`Select` + Asc/Desc button).
 */
export function SortSelect<T extends string>({
  sortBy,
  sortDir,
  options,
  onSortFieldChange,
  onToggleDir,
  className,
}: SortSelectProps<T>) {
  const { t } = useTranslation();

  return (
    <div className={cn('flex md:hidden items-center gap-1.5', className)}>
      <Select value={sortBy} onValueChange={(v) => onSortFieldChange(v as T)}>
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
        onClick={onToggleDir}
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
