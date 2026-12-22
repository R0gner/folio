import { useCallback, useLayoutEffect, useState, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { SheetShell } from '@/components/ui/Dialog';
import type { RowSheetOpener } from '@/hooks/useRowSheet';
import { copyText } from '@/lib/clipboard';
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
 * Detail of one event row (trade, booking, backup; AGENTS.md "List rows"): a bottom sheet on phones
 * (swipe down to close), a side panel on desktop. Holds every field and the row's actions, so rows
 * never carry buttons. Open it from a list with `useRowSheet` + `RowSheet`.
 */
export function DetailSheet({ open, onOpenChange, title, subtitle, actions, children }: DetailSheetProps) {
  return (
    <SheetShell open={open} onOpenChange={onOpenChange} title={title} subtitle={subtitle} footer={actions} panel>
      {children}
    </SheetShell>
  );
}

/** Holds the selected row of `useRowSheet`; keeps the last row while the sheet animates out. */
export function RowSheet<T>({
  sheet,
  children,
}: {
  sheet: { opener: RowSheetOpener<T> };
  children: (row: T | null, open: boolean, close: () => void) => ReactNode;
}) {
  const [state, setState] = useState<{ row: T | null; open: boolean }>({ row: null, open: false });
  const { opener } = sheet;
  useLayoutEffect(() => {
    opener.current = (row) => setState({ row, open: true });
    return () => {
      opener.current = null;
    };
  }, [opener]);
  const close = useCallback(() => setState((s) => ({ ...s, open: false })), []);
  return <>{children(state.row, state.open, close)}</>;
}

export interface DetailField {
  label: string;
  /** Small text below the label: what it alone would leave open. */
  hint?: string;
  /** `null`, `undefined` and `''` hide the field, so callers can list every field unconditionally. */
  value: ReactNode;
  /** Monospace + wrap anywhere (ids, hashes). */
  mono?: boolean;
  /** Adds a copy button (ids); text in Folio is not selectable on touch devices. */
  copy?: string;
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      aria-label={`${t('common.copy')}: ${label}`}
      onClick={() => {
        void copyText(text).then((ok) => {
          if (!ok) return;
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
      className="inline-flex h-8 w-8 tap:h-11 tap:w-11 -my-1.5 tap:-my-3 -mr-2 items-center justify-center rounded-md text-fg-muted hover:text-fg hover:bg-surface-hover shrink-0 cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
    >
      {copied ? <Check className="h-3.5 w-3.5 text-positive" /> : <Copy className="h-3.5 w-3.5" />}
    </button>
  );
}

/** Label/value list for a `DetailSheet`. */
export function DetailFields({ fields }: { fields: DetailField[] }) {
  const shown = fields.filter((f) => f.value !== null && f.value !== undefined && f.value !== '');
  return (
    <dl className="divide-y divide-border">
      {shown.map((f, i) => (
        // Attributes carry names the user chose, so a label can appear twice.
        <div key={`${f.label} ${i}`} className="flex items-baseline justify-between gap-4 py-2.5 text-sm">
          <dt className="text-fg-muted shrink-0 max-w-[60%] break-words">
            {f.label}
            {f.hint && <span className="mt-0.5 block text-xs text-fg-subtle">{f.hint}</span>}
          </dt>
          <dd
            className={cn(
              'flex items-baseline justify-end gap-1 text-right text-fg tabular-nums min-w-0',
              f.mono ? 'font-mono text-xs break-all' : 'break-words',
            )}
          >
            <span className="min-w-0">{f.value}</span>
            {f.copy && <CopyButton text={f.copy} label={f.label} />}
          </dd>
        </div>
      ))}
    </dl>
  );
}
