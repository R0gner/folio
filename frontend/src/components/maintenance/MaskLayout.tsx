import type { ReactNode } from 'react';
import { Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { DraftConflict } from '@/components/maintenance/DraftConflict';
import { PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Notice } from '@/components/ui/Notice';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';
import { SplitView, TabletBack } from '@/components/ui/SplitView';
import type { DraftGuard } from '@/hooks/useDraft';
import { useGuardedSave } from '@/hooks/useGuardedSave';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useReportUnsavedEdits } from '@/hooks/useUnsavedEdits';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useWriteLockReason } from '@/hooks/useQueries';
import { numberProblem } from '@/lib/numberInput';
import { EmptyState, MutationError } from '@/components/ui/QueryState';
import { FROM_DESKTOP } from '@/lib/breakpoints';
import { cn } from '@/lib/cn';

/**
 * Two-pane layout of a data maintenance mask: the list on the left, the editor of the selected object on
 * the right (from lg, 1024 px, where the sidebar leaves room for both). Below lg (phones and portrait
 * tablets), only one pane shows at a time and the parent collection `header` unmounts while `selected`
 * is true so parent and child `PageHeader` instances never collide in the DOM or top bar.
 */
export function MaskLayout({
  header,
  list,
  editor,
  selected,
  emptyHint,
  asideWidth = { initial: 300, min: 220, max: 640 },
}: {
  /** Collection header above both panes; hidden below `lg` while an item is open. */
  header?: ReactNode;
  list: ReactNode;
  editor: ReactNode;
  /** An object (or a new one) is open in the editor. */
  selected: boolean;
  /** Shown in the editor pane while nothing is selected (wide screens only). */
  emptyHint: string;
  /** Optional width constraints for the left list pane on `>= lg`. */
  asideWidth?: { initial: number; min: number; max: number };
}) {
  const isSplit = useMediaQuery(FROM_DESKTOP);
  const writeLock = useWriteLockReason();
  const showHeader = !selected || isSplit;
  return (
    <>
      {showHeader && header}
      {writeLock && !selected && (
        <div className="px-3.5 pt-3 md:p-0">
          <Notice tone="warning">{writeLock}</Notice>
        </div>
      )}
      <SplitView
        storageKey="folio.mask.listWidth"
        width={asideWidth}
        className="lg:items-start"
        asideClassName={cn(selected && 'hidden lg:block')}
        aside={<PageSection>{list}</PageSection>}
      >
        <div className={cn('min-w-0 lg:sticky lg:top-[4.5rem] lg:self-start', !selected && 'hidden lg:block')}>
          {selected && <TabletBack />}
          {selected ? (
            editor
          ) : (
            <Card>
              <EmptyState title={emptyHint} />
            </Card>
          )}
        </div>
      </SplitView>
    </>
  );
}

/**
 * Editor pane: large title, the form, and a bar with Delete (left) and Discard / Save (right) that stays
 * reachable at the bottom while the form scrolls. Enter in a field saves (the form's submit).
 */
export function EditorPane({
  formId,
  title,
  titleLeading,
  subtitle,
  headerActions,
  children,
  onSubmit,
  draft,
  fileId,
  dirty,
  isNew,
  saving,
  onDiscard,
  onDelete,
  mutation,
  onReload,
  canSave = true,
  blocked,
  extraActions,
  variant = 'pane',
  contentBelow = false,
  submitLabel,
}: {
  formId: string;
  title: string;
  titleLeading?: ReactNode;
  subtitle?: ReactNode;
  headerActions?: ReactNode;
  children: ReactNode;
  onSubmit: () => void;
  /**
   * The draft of a stored object: a save then stops when an edited field was changed elsewhere meanwhile.
   * Null only for a mask that has no stored values to overwrite.
   */
  draft: DraftGuard | null;
  /** File the object belongs to, when that is not the selected one. */
  fileId?: string;
  dirty: boolean;
  isNew: boolean;
  saving: boolean;
  onDiscard: () => void;
  onDelete?: () => void;
  mutation: { isError: boolean; error: unknown };
  onReload?: () => void;
  /** False while a required field is empty (mirrors the server's check; the server still validates). */
  canSave?: boolean;
  /** What is still missing before Save works, shown next to it (implies `canSave={false}`). */
  blocked?: string;
  /** What the main button does when that is neither Create nor Save. */
  submitLabel?: string;
  /** More buttons next to Delete (e.g. Duplicate). */
  extraActions?: ReactNode;
  /** `detail` when the editor is the whole page (its title is the page's large title), `pane` next to a list,
   *  `embedded` below a header of its own (e.g. a tab of a larger editor; `title` then only names the form). */
  variant?: 'pane' | 'detail' | 'embedded';
  /** More sections follow below the editor: on phones the bar then stays with the form instead of covering them. */
  contentBelow?: boolean;
}) {
  // A new item nobody typed into yet holds nothing to lose, so it does not lock the file switcher.
  useReportUnsavedEdits(dirty);
  const { t } = useTranslation();
  // A mask reached by link while Folio takes no writes (read-only, demo) shows why and saves nothing.
  const writeLock = useWriteLockReason();
  const guard = isNew || !draft ? undefined : draft;
  const guarded = useGuardedSave(guard, onSubmit, fileId);
  const busy = saving || guarded.checking;
  const isEmbedded = variant === 'embedded';
  const ready = canSave && !blocked;
  const blockedId = `${formId}-blocked`;
  return (
    <>
      {variant === 'detail' && (
        <PageHeader
          variant="detail"
          title={title}
          leading={titleLeading}
          subtitle={subtitle}
          actions={headerActions}
          actionsLayout="stack"
        />
      )}
      {/* overflow-visible: on wide screens the action bar sticks to the viewport bottom, not inside a clipping card. */}
      <PageSection className="overflow-visible" aria-label={isEmbedded ? title : undefined}>
        {variant === 'pane' && (
          <div className="px-3.5 pt-3 md:px-5 md:pt-4">
            <PageHeader
              variant="pane"
              title={title}
              leading={titleLeading}
              subtitle={subtitle}
              actions={headerActions}
              actionsLayout="stack"
            />
          </div>
        )}
        <form
          id={formId}
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (!writeLock && !busy && ready && (dirty || isNew)) guarded.save();
          }}
          className="px-3.5 py-4 md:px-5 flex flex-col gap-4"
        >
          {writeLock && <Notice tone="warning">{writeLock}</Notice>}
          {/* While Folio takes no writes every control of every mask is disabled here, once, instead of per field
              (#479, #483, #508, #535). */}
          <fieldset disabled={Boolean(writeLock)} className="m-0 min-w-0 space-y-4 border-0 p-0">
            {children}
          </fieldset>
          {/* Sticks above the action bar, so it is in view however long the form is. Scrolling to it is not enough:
              next to a longer list this pane is sticky and does not move with the page. */}
          <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 space-y-2 rounded-xl bg-surface empty:hidden">
            {guard && !writeLock && <DraftConflict guard={guard} saving={busy} canSave={ready} onSaveAnyway={onSubmit} />}
            <MutationError mutation={mutation} onReload={onReload} />
          </div>
        </form>
        {/* Phones: the bar is fixed to the screen bottom (sticky would ride up with the page's bottom padding
            once scrolled to the end), unless more content follows. */}
        {!contentBelow && <div aria-hidden="true" className="h-[calc(2.5rem+env(safe-area-inset-bottom))] md:hidden" />}
        <div
          className={cn(
            'flex items-center gap-2 border-t border-border bg-surface px-3.5 py-2.5 md:px-5 md:rounded-b-xl md:sticky md:bottom-0 md:z-10',
            contentBelow
              ? 'max-md:sticky max-md:bottom-0 max-md:z-10'
              : 'max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-30 max-md:pb-[calc(0.625rem+env(safe-area-inset-bottom))]',
          )}
        >
          {onDelete && !isNew && !writeLock && (
            <Button type="button" variant="danger" onClick={onDelete}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              {t('data.delete')}
            </Button>
          )}
          {!writeLock && extraActions}
          {blocked && !writeLock && (
            <p id={blockedId} role="status" className="min-w-0 text-xs text-fg-muted">
              {blocked}
            </p>
          )}
          <div className="ml-auto flex shrink-0 items-center gap-2">
            {(dirty || isNew) && (
              <Button type="button" variant="secondary" onClick={onDiscard} disabled={busy}>
                {isNew ? t('data.cancel') : t('data.discard')}
              </Button>
            )}
            <Button
              type="submit"
              form={formId}
              busy={busy}
              disabled={Boolean(writeLock) || !ready || (!dirty && !isNew)}
              title={writeLock ?? blocked}
              aria-describedby={blocked && !writeLock ? blockedId : undefined}
            >
              {submitLabel ?? (isNew ? t('data.create') : t('data.save'))}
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

/**
 * Decimal input in the UI language's format (`1,5` in German). Says at the field why a value cannot be used: text
 * that is no number, a negative number and, where the form needs one above 0 (`positive`), zero.
 */
export function NumberField({
  label,
  value,
  onChange,
  positive = false,
  className,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  positive?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const problem = numberProblem(value, locale, positive);
  return (
    <FormField label={label} error={problem && t(`data.numberProblems.${problem}`)}>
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
export function NoteField({
  label,
  value,
  onChange,
  placeholder,
  rows = 2,
  maxLength,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  rows?: number;
  maxLength?: number;
}) {
  return (
    <FormField label={label}>
      {(field) => (
        <textarea
          {...field}
          rows={rows}
          maxLength={maxLength}
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          className="flex w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg placeholder:text-fg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:border-accent disabled:cursor-not-allowed disabled:opacity-50"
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
          <SelectTrigger {...field} className="w-full">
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
