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
import { BackBar, SplitView, TabletBack } from '@/components/ui/SplitView';
import type { DraftGuard } from '@/hooks/useDraft';
import { useGuardedSave } from '@/hooks/useGuardedSave';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useReportUnsavedEdits } from '@/hooks/useUnsavedEdits';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useWriteLockReason } from '@/hooks/useQueries';
import { numberProblem } from '@/lib/numberInput';
import { EmptyState, MutationError } from '@/components/ui/QueryState';
import { BELOW_TABLET, FROM_DESKTOP } from '@/lib/breakpoints';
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
  fullList = false,
  asideWidth = { initial: 300, min: 220, max: 900 },
}: {
  /** Collection header above both panes; hidden below `lg` while an item is open. */
  header?: ReactNode;
  list: ReactNode;
  editor: ReactNode;
  /** An object (or a new one) is open in the editor. */
  selected: boolean;
  /** Shown in the editor pane while nothing is selected (wide screens only); leave it out while the list is empty. */
  emptyHint?: string;
  /** The list has columns: it takes the full width while nothing is selected. */
  fullList?: boolean;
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
        {(selected || !fullList) && <div className={cn('min-w-0 lg:sticky lg:top-[4.5rem] lg:self-start', !selected && 'hidden lg:block')}>
          {selected && <TabletBack />}
          {selected ? (
            editor
          ) : (
            emptyHint && (
              <Card>
                <EmptyState title={emptyHint} />
              </Card>
            )
          )}
        </div>}
      </SplitView>
    </>
  );
}

type MaskVariant = 'pane' | 'detail' | 'embedded' | 'inline';

/**
 * The card every mask stands in, with its title in the head (docs/design-system.md, "The Mask Pattern"). `EditorPane`
 * brings it along; used directly for what takes a mask's place without being a form (a search step, a gate).
 */
export function MaskFrame({
  title,
  leading,
  adornment,
  subtitle,
  actions,
  variant = 'pane',
  wide = false,
  children,
}: {
  title: string;
  leading?: ReactNode;
  adornment?: ReactNode;
  subtitle?: ReactNode;
  /** Buttons in the head, right of the title. */
  actions?: ReactNode;
  /** `pane` next to a list, `detail` when the mask is the whole page: with Back above it and a form's width. */
  variant?: 'pane' | 'detail';
  /** Detail only: takes the full width, for a mask that arranges things instead of listing fields. */
  wide?: boolean;
  children: ReactNode;
}) {
  const page = variant === 'detail';
  const card = (
    // overflow-visible: on wide screens the footer sticks to the viewport bottom, not inside a clipping card.
    <PageSection className="overflow-visible">
      <div className="px-3.5 pt-3 md:px-5 md:pt-4">
        <PageHeader
          variant="pane"
          as={page ? 'h1' : 'h2'}
          title={title}
          leading={leading}
          adornment={adornment}
          subtitle={subtitle}
          actions={actions}
          actionsLayout="stack"
        />
      </div>
      {children}
    </PageSection>
  );
  if (!page) return card;
  return (
    <div className={cn(!wide && 'md:max-w-3xl')}>
      <BackBar />
      {card}
    </div>
  );
}

const SCREEN_BAR =
  'max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-30 max-md:pb-[calc(0.625rem+env(safe-area-inset-bottom))]';

/**
 * The footer of every mask: `aside` (Delete, Duplicate, …) left, `children` (Cancel/Discard and Save) right.
 * Phones: the bar is fixed to the screen bottom and holds only `children`; `aside` ends the form above it, so four
 * buttons never share a row and Delete is not next to Save.
 */
export function MaskFooter({
  aside,
  note,
  noteId,
  children,
  place = 'screen',
}: {
  aside?: ReactNode;
  /** What is still missing before Save works. */
  note?: string;
  noteId?: string;
  children: ReactNode;
  /** Where phones keep the bar: at the screen bottom, with the form when more follows below it, or in the flow. */
  place?: 'screen' | 'form' | 'flow';
}) {
  const phone = useMediaQuery(BELOW_TABLET);
  // The first button's padding hangs over, so its icon starts on the edge of the fields.
  const asideRow = aside && <div className="-ml-3.5 flex min-w-0 flex-wrap items-center empty:hidden">{aside}</div>;
  const inline = place === 'flow';
  return (
    <>
      {phone && asideRow && (
        <div className={cn('has-[>:empty]:hidden', !inline && 'px-3.5 pb-3')}>{asideRow}</div>
      )}
      {/* Room for the fixed bar (sticky would ride up with the page's bottom padding once scrolled to the end). */}
      {place === 'screen' && <div aria-hidden="true" className="h-[calc(2.5rem+env(safe-area-inset-bottom))] md:hidden" />}
      <div
        data-mask-footer
        className={cn(
          'flex items-center gap-2 border-t border-border',
          inline
            ? // Opaque in the tint of the open row (accent at 4 %), so fields scroll away below it.
              'sticky bottom-0 z-10 -mb-3 bg-[color-mix(in_srgb,var(--color-accent)_4%,var(--color-surface))] pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]'
            : 'bg-surface px-3.5 py-2.5 md:sticky md:bottom-0 md:z-10 md:rounded-b-xl md:px-5',
          place === 'form' && 'max-md:sticky max-md:bottom-0 max-md:z-10',
          place === 'screen' && SCREEN_BAR,
        )}
      >
        {!phone && asideRow}
        {note && (
          <p id={noteId} role="status" className="min-w-0 text-xs text-fg-muted">
            {note}
          </p>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-2">{children}</div>
      </div>
    </>
  );
}

/**
 * The form of every mask: title, fields and a footer with Delete (left) and Cancel/Discard + Save (right) that stays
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
  deleteLocked,
  mutation,
  result,
  onReload,
  canSave = true,
  blocked,
  extraActions,
  result,
  variant = 'pane',
  wide,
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
  /** Why this object cannot be deleted; Delete is then disabled. */
  deleteLocked?: string | null;
  mutation: { isError: boolean; error: unknown };
  /** What an action of the bar other than Save led to, shown where a failed save shows. */
  result?: ReactNode;
  onReload?: () => void;
  /** False while a required field is empty (mirrors the server's check; the server still validates). */
  canSave?: boolean;
  /** What is still missing before Save works, shown next to it (implies `canSave={false}`). */
  blocked?: string;
  /** What the main button does when that is neither Create nor Save. */
  submitLabel?: string;
  /** More buttons next to Delete (e.g. Duplicate): `variant="ghost"`, default size. */
  extraActions?: ReactNode;
  /** What an action of the bar found (e.g. Test): stays in view above it, like an error. */
  result?: ReactNode;
  /** `pane` next to a list, `detail` when the mask is the whole page, `embedded` below a header of its own (a tab of a
   *  larger mask), `inline` unfolded in the row that names the object. The last two only use `title` as the form's name. */
  variant?: MaskVariant;
  /** Detail only: takes the full width, for a mask that arranges things instead of listing fields. */
  wide?: boolean;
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
  const ready = canSave && !blocked;
  const blockedId = `${formId}-blocked`;
  const inline = variant === 'inline';
  const content = (
    <>
      <form
        id={formId}
        noValidate
        aria-label={inline ? title : undefined}
        onSubmit={(e) => {
          e.preventDefault();
          if (!writeLock && !busy && ready && (dirty || isNew)) guarded.save();
        }}
        className={cn('flex flex-col gap-4', inline ? 'pb-4' : 'px-3.5 py-4 md:px-5')}
      >
        {/* In a row the page says it once, above both lists. */}
        {writeLock && !inline && <Notice tone="warning">{writeLock}</Notice>}
        {/* While Folio takes no writes every control of every mask is disabled here, once, instead of per field
            (#479, #483, #508, #535). */}
        <fieldset disabled={Boolean(writeLock)} className="m-0 min-w-0 space-y-4 border-0 p-0">
          {children}
        </fieldset>
        {/* Sticks above the action bar, so it is in view however long the form is. Scrolling to it is not enough:
            next to a longer list this pane is sticky and does not move with the page. */}
        <div
          className={cn(
            'space-y-2 rounded-xl empty:hidden',
            !inline && 'sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 bg-surface',
          )}
        >
          {guard && !writeLock && <DraftConflict guard={guard} saving={busy} canSave={ready} onSaveAnyway={onSubmit} />}
          {result}
          <MutationError mutation={mutation} onReload={onReload} />
          {result}
        </div>
      </form>
      <MaskFooter
        place={inline ? 'flow' : contentBelow ? 'form' : 'screen'}
        note={writeLock ? undefined : blocked}
        noteId={blockedId}
        aside={
          !writeLock && (
            <>
              {onDelete && !isNew && (
                <Button
                  type="button"
                  variant="danger"
                  onClick={onDelete}
                  disabled={busy || Boolean(deleteLocked)}
                  title={deleteLocked ?? undefined}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  {t('data.delete')}
                </Button>
              )}
              {extraActions}
            </>
          )
        }
      >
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
      </MaskFooter>
    </>
  );
  if (inline) return content;
  if (variant === 'embedded') {
    return (
      <PageSection className="overflow-visible" aria-label={title}>
        {content}
      </PageSection>
    );
  }
  return (
    <MaskFrame variant={variant} wide={wide} title={title} leading={titleLeading} subtitle={subtitle} actions={headerActions}>
      {content}
    </MaskFrame>
  );
}

/** Two fields side by side from sm, stacked on narrow phones; one that is alone takes the whole row. */
export function FieldRow({ children }: { children: ReactNode }) {
  return <div data-field-row className="grid gap-4 sm:grid-cols-2 [&>:only-child]:col-span-full">{children}</div>;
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
