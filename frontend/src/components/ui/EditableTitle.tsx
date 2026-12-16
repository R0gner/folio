import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Pencil, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { MutationError } from '@/components/ui/QueryState';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { cn } from '@/lib/cn';

const FINE_POINTER_QUERY = '(pointer: fine)';

export interface EditableTitleProps {
  /** Current saved title. */
  value: string;
  /** Called with the trimmed new title on save. Return a Promise to keep edit mode open until it settles. */
  onSave: (next: string) => void | Promise<unknown>;
  /** Heading tag rendered in view mode (`h1` for detail page headers, `h2` for panes/cards). */
  as?: 'h1' | 'h2' | 'h3';
  /** Marks the heading with `data-page-title` for top-bar scroll takeover and single-header checks. */
  pageTitle?: boolean;
  /** Read-only / demo mode: renders a static heading with no edit trigger or hover affordance. */
  disabled?: boolean;
  /** Async save in progress: shows a spinner on the Save button and locks input and cancel. */
  busy?: boolean;
  /** Mutation error state rendered inline below the input while editing. */
  error?: { isError: boolean; error: unknown };
  /** Clears an external mutation error when opening or leaving edit mode. */
  onResetError?: () => void;
  /** Max length for the title input (default 200). */
  maxLength?: number;
  /** Accessible label for the edit pencil button (defaults to translated "Rename"). */
  editLabel?: string;
  /** Accessible label for the text input (defaults to `editLabel`). */
  inputLabel?: string;
  /** Optional controlled editing state (e.g. legacy deep links that jump straight into rename). */
  editing?: boolean;
  onEditingChange?: (editing: boolean) => void;
  headingClassName?: string;
  className?: string;
}

/**
 * Inline-editable heading primitive for maintenance masks:
 * - View mode shows the heading (`data-page-title` when `pageTitle` is set) alongside a subtle pencil button
 *   (`44 px` touch target on touch input). On mouse desktop (`pointer: fine`), hovering the title shows a subtle
 *   affordance and clicking either the title or the pencil enters edit mode; on touch, only the pencil does.
 * - Edit mode swaps in an auto-focused `<Input>` with `default` Save (`Check`, `busy`) and `secondary` Cancel
 *   (`X`) buttons (`Enter` saves, `Escape` cancels), validating non-empty / unchanged text and rendering any
 *   save failure inline via `MutationError`.
 * - When `disabled` (read-only / demo), renders as a clean static heading with no edit controls.
 */
export function EditableTitle({
  value,
  onSave,
  as = 'h2',
  pageTitle = false,
  disabled = false,
  busy = false,
  error,
  onResetError,
  maxLength = 200,
  editLabel,
  inputLabel,
  editing: controlledEditing,
  onEditingChange,
  headingClassName,
  className,
}: EditableTitleProps) {
  const { t } = useTranslation();
  const isFinePointer = useMediaQuery(FINE_POINTER_QUERY);
  const [internalEditing, setInternalEditing] = useState(false);
  const isEditing = !disabled && (controlledEditing ?? internalEditing);
  const [draft, setDraft] = useState(value);
  const [emptyError, setEmptyError] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const wasEditingRef = useRef(false);

  const setEditing = useCallback(
    (next: boolean) => {
      if (controlledEditing === undefined) setInternalEditing(next);
      onEditingChange?.(next);
    },
    [controlledEditing, onEditingChange],
  );

  // Sync draft and auto-focus/select when entering edit mode; restore focus to the edit trigger on exit.
  useEffect(() => {
    if (isEditing && !wasEditingRef.current) {
      setDraft(value);
      setEmptyError(false);
      onResetError?.();
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    } else if (!isEditing && wasEditingRef.current) {
      requestAnimationFrame(() => {
        editButtonRef.current?.focus();
      });
    }
    wasEditingRef.current = isEditing;
  }, [isEditing, value, onResetError]);

  const resolvedEditLabel = editLabel ?? t('editableTitle.rename');
  const resolvedInputLabel = inputLabel ?? resolvedEditLabel;
  const Heading = as;
  const defaultHeadingClasses = 'text-xl md:text-2xl font-semibold tracking-tight text-fg line-clamp-2 break-words';

  if (disabled) {
    return (
      <Heading
        data-page-title={pageTitle ? '' : undefined}
        className={cn(defaultHeadingClasses, headingClassName, className)}
      >
        {value}
      </Heading>
    );
  }

  const openEdit = () => {
    if (disabled || busy) return;
    setEditing(true);
  };

  const cancel = () => {
    if (busy) return;
    setEmptyError(false);
    onResetError?.();
    setDraft(value);
    setEditing(false);
  };

  const trimmed = draft.trim();
  const unchanged = trimmed === value.trim();
  // Keep Save enabled when the input is cleared so both clicking Save and pressing Enter trigger the empty-name alert.
  const canSubmit = !unchanged;

  const submit = async () => {
    if (busy) return;
    if (!trimmed) {
      setEmptyError(true);
      inputRef.current?.focus();
      return;
    }
    if (unchanged) {
      cancel();
      return;
    }
    try {
      await onSave(trimmed);
      setEmptyError(false);
      setEditing(false);
    } catch {
      // Failure is surfaced inline via `error` (MutationError); stay in edit mode so user can retry or cancel.
      inputRef.current?.focus();
    }
  };

  if (isEditing) {
    return (
      <div className={cn('min-w-0 flex-1 space-y-1.5', className)}>
        {pageTitle && (
          <span data-page-title="" className="sr-only">
            {value}
          </span>
        )}
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
          className="flex items-center gap-2 min-w-0"
        >
          <Input
            ref={inputRef}
            aria-label={resolvedInputLabel}
            aria-invalid={emptyError || error?.isError || undefined}
            value={draft}
            maxLength={maxLength}
            disabled={busy}
            onChange={(e) => {
              setDraft(e.target.value);
              if (emptyError && e.target.value.trim()) setEmptyError(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                cancel();
              }
            }}
            className="min-w-0 flex-1 max-w-md text-base md:text-lg font-semibold tracking-tight"
          />
          <Button
            type="submit"
            variant="default"
            size="iconSm"
            busy={busy}
            disabled={!canSubmit}
            aria-label={t('data.save')}
            title={t('data.save')}
            className="shrink-0"
          >
            <Check className="h-4 w-4" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="iconSm"
            disabled={busy}
            onClick={cancel}
            aria-label={t('data.cancel')}
            title={t('data.cancel')}
            className="shrink-0"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </form>
        {emptyError && (
          <p role="alert" className="text-xs text-negative">
            {t('editableTitle.emptyError')}
          </p>
        )}
        {error?.isError && <MutationError mutation={error} />}
      </div>
    );
  }

  return (
    <div className={cn('group/editable inline-flex items-center gap-1 min-w-0 max-w-full', className)}>
      <Heading
        data-page-title={pageTitle ? '' : undefined}
        onClick={isFinePointer ? openEdit : undefined}
        title={isFinePointer ? resolvedEditLabel : undefined}
        className={cn(
          defaultHeadingClasses,
          isFinePointer && 'cursor-pointer rounded-md -mx-1.5 px-1.5 transition-colors hover:bg-surface-hover',
          headingClassName,
        )}
      >
        {value}
      </Heading>
      <Button
        ref={editButtonRef}
        type="button"
        variant="ghost"
        size="iconSm"
        onClick={openEdit}
        aria-label={resolvedEditLabel}
        title={resolvedEditLabel}
        className="shrink-0 text-fg-subtle group-hover/editable:text-fg hover:bg-surface-hover"
      >
        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
      </Button>
    </div>
  );
}
