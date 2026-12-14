import type { ReactNode } from 'react';
import { Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Notice } from '@/components/ui/Notice';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';
import { usePersistentState } from '@/hooks/usePersistentState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useWriteLockReason } from '@/hooks/useQueries';
import { parseNumber } from '@/lib/bookingForm';
import { EmptyState, MutationError } from '@/components/ui/QueryState';
import { cn } from '@/lib/cn';

/**
 * Two-pane layout of a data maintenance mask: the list on the left, the editor of the selected object on
 * the right (from lg, 1024 px, where the sidebar leaves room for both). Phones show one pane at a time: the list on the mask's route,
 * the editor on its detail route (`selected`), with the shell's back button.
 */
export function MaskLayout({
  list,
  editor,
  selected,
  emptyHint,
}: {
  list: ReactNode;
  editor: ReactNode;
  /** An object (or a new one) is open in the editor. */
  selected: boolean;
  /** Shown in the editor pane while nothing is selected (wide screens only). */
  emptyHint: string;
}) {
  const [width, setWidth] = usePersistentState<number>('folio.mask.listWidth', LIST_WIDTH.initial, {
    storage: 'local',
    isValid: (v) => typeof v === 'number' && v >= LIST_WIDTH.min && v <= LIST_WIDTH.max,
  });
  return (
    <div
      className="lg:grid lg:gap-5 lg:items-start"
      style={{ gridTemplateColumns: `${width}px minmax(0,1fr)` }}
    >
      <div className={cn('relative min-w-0', selected && 'hidden lg:block')}>
        <PageSection>{list}</PageSection>
        <ResizeHandle width={width} onChange={setWidth} />
      </div>
      <div className={cn('min-w-0', !selected && 'hidden lg:block')}>
        {selected ? (
          editor
        ) : (
          <Card>
            <EmptyState title={emptyHint} />
          </Card>
        )}
      </div>
    </div>
  );
}

const LIST_WIDTH = { min: 220, initial: 300, max: 640 };

/**
 * Drag handle between list and editor (wide screens): pointer drag or arrow keys change the list width,
 * which is remembered for every mask.
 */
function ResizeHandle({ width, onChange }: { width: number; onChange: (width: number) => void }) {
  const { t } = useTranslation();
  const clamp = (w: number) => Math.round(Math.min(LIST_WIDTH.max, Math.max(LIST_WIDTH.min, w)));
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t('data.resizeList')}
      aria-valuemin={LIST_WIDTH.min}
      aria-valuemax={LIST_WIDTH.max}
      aria-valuenow={width}
      tabIndex={0}
      onPointerDown={(e) => {
        e.preventDefault();
        const startX = e.clientX;
        const startWidth = width;
        const target = e.currentTarget;
        target.setPointerCapture(e.pointerId);
        const move = (ev: PointerEvent) => onChange(clamp(startWidth + ev.clientX - startX));
        const up = () => {
          target.removeEventListener('pointermove', move);
          target.removeEventListener('pointerup', up);
          target.removeEventListener('pointercancel', up);
        };
        target.addEventListener('pointermove', move);
        target.addEventListener('pointerup', up);
        target.addEventListener('pointercancel', up);
      }}
      onDoubleClick={() => onChange(LIST_WIDTH.initial)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          onChange(clamp(width + (e.key === 'ArrowRight' ? 24 : -24)));
        }
      }}
      className="hidden lg:block absolute top-0 -right-5 bottom-0 w-5 cursor-col-resize group/handle touch-none focus-visible:outline-none"
    >
      <span className="absolute left-1/2 top-3 bottom-3 w-px -translate-x-1/2 bg-transparent group-hover/handle:bg-accent/60 group-focus-visible/handle:bg-accent transition-colors" />
    </div>
  );
}

/**
 * Editor pane: large title, the form, and a bar with Delete (left) and Discard / Save (right) that stays
 * reachable at the bottom while the form scrolls. Enter in a field saves (the form's submit).
 */
export function EditorPane({
  formId,
  title,
  subtitle,
  children,
  onSubmit,
  dirty,
  isNew,
  saving,
  onDiscard,
  onDelete,
  mutation,
  onReload,
  canSave = true,
  extraActions,
  variant = 'pane',
}: {
  formId: string;
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
  onSubmit: () => void;
  dirty: boolean;
  isNew: boolean;
  saving: boolean;
  onDiscard: () => void;
  onDelete?: () => void;
  mutation: { isError: boolean; error: unknown };
  onReload?: () => void;
  /** False while a required field is empty (mirrors the server's check; the server still validates). */
  canSave?: boolean;
  /** More buttons next to Delete (e.g. Duplicate). */
  extraActions?: ReactNode;
  /** `detail` when the editor is the whole page (its title is the page's large title), `pane` next to a list,
   *  `embedded` below a header of its own (e.g. a tab of a larger editor; `title` then only names the form). */
  variant?: 'pane' | 'detail' | 'embedded';
}) {
  const { t } = useTranslation();
  // A mask reached by link while Folio takes no writes (read-only, demo) shows why and saves nothing.
  const writeLock = useWriteLockReason();
  return (
    <>
      {variant === 'detail' && <PageHeader variant="detail" title={title} subtitle={subtitle} />}
      {/* overflow-visible: on wide screens the action bar sticks to the viewport bottom, not inside a clipping card. */}
      <PageSection className="overflow-visible" aria-label={variant === 'embedded' ? title : undefined}>
        {variant === 'pane' && (
          <div className="px-3.5 pt-3 md:px-5 md:pt-4">
            <PageHeader variant="pane" title={title} subtitle={subtitle} />
          </div>
        )}
        <form
          id={formId}
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (!writeLock && !saving && canSave && (dirty || isNew)) onSubmit();
          }}
          className="px-3.5 py-4 md:px-5 space-y-4"
        >
          {writeLock && <Notice tone="warning">{writeLock}</Notice>}
          {children}
          <MutationError mutation={mutation} onReload={onReload} />
        </form>
        {/* Phones: the bar is fixed to the screen bottom (sticky would ride up with the page's bottom padding
            once scrolled to the end); this spacer keeps the last field clear of it. */}
        <div aria-hidden="true" className="h-[calc(2.5rem+env(safe-area-inset-bottom))] md:hidden" />
        <div className="fixed inset-x-0 bottom-0 z-30 flex items-center gap-2 border-t border-border bg-surface px-3.5 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] md:sticky md:inset-x-auto md:z-10 md:px-5 md:py-2.5 md:rounded-b-xl">
          {onDelete && !isNew && !writeLock && (
            <Button type="button" variant="ghost" onClick={onDelete} className="text-negative hover:text-negative">
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              {t('data.delete')}
            </Button>
          )}
          {!writeLock && extraActions}
          <div className="ml-auto flex items-center gap-2">
            {(dirty || isNew) && (
              <Button type="button" variant="secondary" onClick={onDiscard} disabled={saving}>
                {isNew ? t('data.cancel') : t('data.discard')}
              </Button>
            )}
            <Button type="submit" form={formId} busy={saving} disabled={Boolean(writeLock) || !canSave || (!dirty && !isNew)} title={writeLock}>
              {isNew ? t('data.create') : t('data.save')}
            </Button>
          </div>
        </div>
      </PageSection>
    </>
  );
}

/** Two fields side by side from sm, stacked on narrow phones. */
export function FieldRow({ children }: { children: ReactNode }) {
  return <div className="grid gap-4 sm:grid-cols-2">{children}</div>;
}

/** Decimal input in the UI language's format (`1,5` in German); flags text that is no number. */
export function NumberField({
  label,
  value,
  onChange,
  className,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const invalid = value.trim() !== '' && parseNumber(value, locale) === null;
  return (
    <FormField label={label} error={invalid ? t('data.transactions.notANumber') : null}>
      {(field) => (
        <Input
          {...field}
          inputMode="decimal"
          autoComplete="off"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={cn('tabular-nums text-right', className)}
        />
      )}
    </FormField>
  );
}

/** Multi-line free text (notes). */
export function NoteField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <FormField label={label}>
      {(field) => (
        <textarea
          {...field}
          rows={2}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="flex w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg placeholder:text-fg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:border-accent"
        />
      )}
    </FormField>
  );
}

/** Picks an account, depot or security by UUID; `withCurrency` appends the currency. */
export function AccountSelect({
  label,
  value,
  onChange,
  options,
  withCurrency = false,
}: {
  label: string;
  value: string;
  onChange: (uuid: string) => void;
  options: readonly { uuid: string; name: string; currency?: string }[];
  withCurrency?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <FormField label={label}>
      {(field) => (
        <Select value={value} onValueChange={onChange}>
          <SelectTrigger {...field} className="w-full h-9 text-sm">
            <SelectValue placeholder={t('data.transactions.choose')} />
          </SelectTrigger>
          <SelectContent>
            {options.map((o) => (
              <SelectItem key={o.uuid} value={o.uuid}>
                {o.name}
                {withCurrency && o.currency ? ` · ${o.currency}` : ''}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </FormField>
  );
}
