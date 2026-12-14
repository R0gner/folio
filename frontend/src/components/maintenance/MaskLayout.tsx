import type { ReactNode } from 'react';
import { Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState, MutationError } from '@/components/ui/QueryState';
import { cn } from '@/lib/cn';

/**
 * Two-pane layout of a data maintenance mask: the list on the left, the editor of the selected object on
 * the right (tablet and desktop, from md). Phones show one pane at a time: the list on the mask's route,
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
  return (
    <div className="md:grid md:grid-cols-[minmax(240px,340px)_minmax(0,1fr)] md:gap-5 md:items-start">
      <PageSection className={cn(selected && 'hidden md:block')}>{list}</PageSection>
      <div className={cn('min-w-0', !selected && 'hidden md:block')}>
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
  /** `detail` when the editor is the whole page (its title is the page's large title), `pane` next to a list. */
  variant?: 'pane' | 'detail';
}) {
  const { t } = useTranslation();
  return (
    <>
      {variant === 'detail' && <PageHeader variant="detail" title={title} subtitle={subtitle} />}
      {/* overflow-visible: on wide screens the action bar sticks to the viewport bottom, not inside a clipping card. */}
      <PageSection className="overflow-visible">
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
            if (!saving && canSave && (dirty || isNew)) onSubmit();
          }}
          className="px-3.5 py-4 md:px-5 space-y-4"
        >
          {children}
          <MutationError mutation={mutation} onReload={onReload} />
        </form>
        {/* Phones: the bar is fixed to the screen bottom (sticky would ride up with the page's bottom padding
            once scrolled to the end); this spacer keeps the last field clear of it. */}
        <div aria-hidden="true" className="h-[calc(2.5rem+env(safe-area-inset-bottom))] md:hidden" />
        <div className="fixed inset-x-0 bottom-0 z-30 flex items-center gap-2 border-t border-border bg-surface px-3.5 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] md:sticky md:inset-x-auto md:z-10 md:px-5 md:py-2.5 md:rounded-b-xl">
          {onDelete && !isNew && (
            <Button type="button" variant="ghost" onClick={onDelete} className="text-negative hover:text-negative">
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              {t('data.delete')}
            </Button>
          )}
          {extraActions}
          <div className="ml-auto flex items-center gap-2">
            {(dirty || isNew) && (
              <Button type="button" variant="secondary" onClick={onDiscard} disabled={saving}>
                {isNew ? t('data.cancel') : t('data.discard')}
              </Button>
            )}
            <Button type="submit" form={formId} busy={saving} disabled={!canSave || (!dirty && !isNew)}>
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
