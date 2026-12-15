import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { ModalDialog } from '@/components/ui/Dialog';
import { MutationError } from '@/components/ui/QueryState';

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'default' | 'danger';
  busy?: boolean;
  /** Failed mutation error (`mutation.error`); rendered inline via `MutationError`. */
  error?: unknown;
  /** Optional rich content rendered below the description (e.g. a summary card). */
  children?: ReactNode;
  onConfirm: () => void;
}

/**
 * Compact confirmation dialog (`ModalDialog size="sm"`): always pairs a `secondary` cancel button
 * with a `default` or `dangerSolid` confirm button, locks dismissal while `busy`, and renders an
 * optional mutation error inline.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel,
  tone = 'default',
  busy = false,
  error,
  children,
  onConfirm,
}: ConfirmDialogProps) {
  const { t } = useTranslation();
  return (
    <ModalDialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
      size="sm"
      title={title}
      description={description}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={() => onOpenChange(false)}>
            {cancelLabel ?? t('common.cancel')}
          </Button>
          <Button variant={tone === 'danger' ? 'dangerSolid' : 'default'} busy={busy} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      {children}
      {Boolean(error) && <MutationError mutation={{ isError: true, error }} />}
    </ModalDialog>
  );
}
