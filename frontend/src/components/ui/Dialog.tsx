import type { ReactNode } from 'react';
import * as RadixDialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/cn';

interface DialogBaseProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** Optional element that opens the dialog (rendered in place, e.g. a toolbar button). */
  trigger?: ReactNode;
  children: ReactNode;
}

const OVERLAY = 'fixed inset-0 z-50 bg-black/60';

function CloseButton({ className, size = 'icon' }: { className?: string; size?: 'icon' | 'iconSm' }) {
  const { t } = useTranslation();
  return (
    <RadixDialog.Close asChild>
      <Button variant="ghost" size={size} aria-label={t('common.close')} className={className}>
        <X className="h-4 w-4" />
      </Button>
    </RadixDialog.Close>
  );
}

/** Mobile bottom sheet (filters, settings, and on phones the home of v0.3's edit forms). */
export function BottomSheet({ open, onOpenChange, title, trigger, children }: DialogBaseProps) {
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      {trigger && <RadixDialog.Trigger asChild>{trigger}</RadixDialog.Trigger>}
      <RadixDialog.Portal>
        <RadixDialog.Overlay className={OVERLAY} />
        <RadixDialog.Content
          aria-describedby={undefined}
          className="fixed inset-x-0 bottom-0 z-50 rounded-t-2xl border-t border-border bg-surface p-5 pb-8 shadow-2xl max-h-[85vh] overflow-y-auto focus:outline-none"
        >
          <div className="flex items-center justify-between mb-4">
            <RadixDialog.Title className="text-sm font-semibold text-fg">{title}</RadixDialog.Title>
            <CloseButton className="h-11 w-11" />
          </div>
          {children}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

interface ModalDialogProps extends DialogBaseProps {
  description?: ReactNode;
  /** Buttons, right-aligned under the content. */
  footer?: ReactNode;
  size?: 'sm' | 'md';
}

/** Centered dialog for confirmations and short forms. */
export function ModalDialog({
  open,
  onOpenChange,
  title,
  description,
  trigger,
  footer,
  size = 'md',
  children,
}: ModalDialogProps) {
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      {trigger && <RadixDialog.Trigger asChild>{trigger}</RadixDialog.Trigger>}
      <RadixDialog.Portal>
        <RadixDialog.Overlay className={OVERLAY} />
        <RadixDialog.Content
          {...(description ? {} : { 'aria-describedby': undefined })}
          className={cn(
            'fixed inset-x-4 top-1/2 -translate-y-1/2 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 z-50 w-auto sm:w-full rounded-xl border border-border bg-surface p-5 shadow-2xl space-y-4 focus:outline-none',
            size === 'sm' ? 'sm:max-w-sm' : 'sm:max-w-md',
          )}
        >
          <div className="flex items-start justify-between gap-3">
            <RadixDialog.Title className="text-base font-semibold text-fg">{title}</RadixDialog.Title>
            <CloseButton size="iconSm" />
          </div>
          {description && (
            <RadixDialog.Description className="text-sm text-fg-muted leading-relaxed">
              {description}
            </RadixDialog.Description>
          )}
          {children}
          {footer && <div className="flex items-center justify-end gap-2 pt-1">{footer}</div>}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

/** Closes the surrounding dialog; wrap a footer button in it. */
export const DialogClose = RadixDialog.Close;
