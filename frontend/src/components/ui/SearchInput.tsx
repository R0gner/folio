import { Search } from 'lucide-react';
import { Input } from '@/components/ui/Input';
import { cn } from '@/lib/cn';

interface SearchInputProps {
  value: string;
  onValueChange: (value: string) => void;
  /** Placeholder, also the accessible name. */
  label: string;
  autoFocus?: boolean;
  className?: string;
}

/** List filter field with leading search icon (44px tall on phones, compact on desktop). */
export function SearchInput({ value, onValueChange, label, autoFocus, className }: SearchInputProps) {
  return (
    <div className={cn('relative', className)}>
      <Search className="h-4 w-4 text-fg-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
      <Input
        type="search"
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onValueChange(e.target.value)}
        placeholder={label}
        aria-label={label}
        className="pl-9"
      />
    </div>
  );
}
