import type { ReactNode } from 'react';
import * as RadixDialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/cn';

interface DetailSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** Small line under the title (date, type badge, ...). */
  subtitle?: ReactNode;
  /** Buttons under the fields: "Zum Wertpapier", "Wiederherstellen", ... (full width on phones). */
  actions?: ReactNode;
  children: ReactNode;
}

/**
 * Detail of one event row (trade, booking, backup; AGENTS.md "List rows"): a bottom sheet on phones,
 * a side panel on desktop. Holds every field and the row's actions, so rows never carry buttons.
 */
export function DetailSheet({ open, onOpenChange, title, subtitle, actions, children }: DetailSheetProps) {
  const { t } = useTranslation();
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
        <RadixDialog.Content
          aria-describedby={undefined}
          className={cn(
            'fixed z-50 flex flex-col bg-surface shadow-2xl focus:outline-none',
            'inset-x-0 bottom-0 max-h-[85vh] rounded-t-2xl border-t border-border',
            'md:inset-y-0 md:left-auto md:right-0 md:max-h-none md:w-[420px] md:rounded-none md:border-t-0 md:border-l',
          )}
        >
          <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3">
            <div className="min-w-0">
              <RadixDialog.Title className="text-base font-semibold text-fg break-words">{title}</RadixDialog.Title>
              {subtitle && <div className="mt-1 text-xs text-fg-muted">{subtitle}</div>}
            </div>
            <RadixDialog.Close asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t('common.close')}
                className="h-11 w-11 -mr-2 -mt-2 shrink-0"
              >
                <X className="h-4 w-4" />
              </Button>
            </RadixDialog.Close>
          </div>
          <div className="flex-1 overflow-y-auto px-5 pb-4">{children}</div>
          {actions && (
            <div className="flex flex-col gap-2 border-t border-border px-5 pt-3 pb-8 md:pb-5 md:flex-row md:justify-end">
              {actions}
            </div>
          )}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

export interface DetailField {
  label: string;
  /** `null`, `undefined` and `''` hide the field, so callers can list every field unconditionally. */
  value: ReactNode;
  /** Monospace + wrap anywhere (ids, hashes). */
  mono?: boolean;
}

/** Label/value list for a `DetailSheet`. */
export function DetailFields({ fields }: { fields: DetailField[] }) {
  const shown = fields.filter((f) => f.value !== null && f.value !== undefined && f.value !== '');
  return (
    <dl className="divide-y divide-border">
      {shown.map((f) => (
        <div key={f.label} className="flex items-baseline justify-between gap-4 py-2.5 text-sm">
          <dt className="text-fg-muted shrink-0">{f.label}</dt>
          <dd
            className={cn(
              'text-right text-fg tabular-nums min-w-0',
              f.mono ? 'font-mono text-xs break-all' : 'break-words',
            )}
          >
            {f.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
