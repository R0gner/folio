import { useEffect, useRef, useState, type ReactNode } from 'react';
import * as RadixDialog from '@radix-ui/react-dialog';
import { ChevronLeft, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useOverlayEntry } from '@/hooks/useOverlayEntry';
import { useReturnFocus } from '@/hooks/useReturnFocus';
import { useSwipeToClose } from '@/hooks/useSwipe';
import { FROM_TABLET } from '@/lib/breakpoints';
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

interface SheetShellProps extends DialogBaseProps {
  /** Small line under the title. */
  subtitle?: ReactNode;
  /**
   * Pinned under the scrolling content (actions); full width on phones.
   * Keep footers to a clean 2-button pair (`variant="secondary"` + `variant="default"`); place
   * destructive secondary actions in the sheet body below the form (`border-t border-border pt-3`,
   * `variant="danger"`). If a sheet ever needs 3 real footer actions on mobile, stack the extra
   * action above the primary Cancel+Save row so the primary pair stays at the very bottom.
   */
  footer?: ReactNode;
  /** Desktop: a full-height side panel on the right instead of a bottom sheet. */
  panel?: boolean;
  /** Pinned under the title, outside the scroller (a search field): never moves when results change. */
  pinned?: ReactNode;
  /**
   * Fixed top edge instead of content height, for sheets whose content changes while typing (search):
   * the sheet always opens at its keyboard-open size, so focusing the field moves nothing.
   * `interactive-widget=resizes-content` lifts only the bottom edge above the keyboard.
   */
  tall?: boolean;
  /** Sub-level of an in-sheet navigation: "Zurück" top left replaces the close button; Back runs it too. */
  onBack?: () => void;
  /**
   * Opened from a phone-only control: closes when the viewport widens to the desktop layout, so it
   * neither lingers as a stretched sheet nor reopens by itself on the way back to phone width.
   */
  phoneOnly?: boolean;
}

/**
 * Closes an open sheet when the route changes (a link in or behind it) and, for `phoneOnly`
 * sheets, when the layout switches to desktop. Sheets owned by the app shell outlive the page.
 */
function useAutoClose(open: boolean, onOpenChange: (open: boolean) => void, phoneOnly: boolean) {
  const { pathname } = useLocation();
  const desktop = useMediaQuery(FROM_TABLET);
  const openedOn = useRef(pathname);
  useEffect(() => {
    if (!open) {
      openedOn.current = pathname;
      return;
    }
    if (pathname !== openedOn.current || (phoneOnly && desktop)) onOpenChange(false);
  }, [open, pathname, phoneOnly, desktop, onOpenChange]);
}

/**
 * Shared frame of `BottomSheet` and `DetailSheet`: slides in (~200 ms, from below; side panels from
 * the right), and on phones a drag on the handle or the content at its top closes it. Back leaves a
 * sub-level (`onBack`), then closes the sheet. Closing returns focus to whatever opened it (row, menu,
 * button), not only to a `trigger`.
 */
export function SheetShell({
  open,
  onOpenChange,
  title,
  subtitle,
  trigger,
  footer,
  panel = false,
  pinned,
  tall = false,
  onBack,
  phoneOnly = false,
  children,
}: SheetShellProps) {
  const { t } = useTranslation();
  useAutoClose(open, onOpenChange, phoneOnly);
  useOverlayEntry(open, () => onOpenChange(false));
  useOverlayEntry(open && Boolean(onBack), () => onBack?.());
  // Callback ref: Radix mounts the portal content a render after `open` flips.
  const [sheetEl, setSheetEl] = useState<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  useSwipeToClose(sheetEl, scrollRef, () => onOpenChange(false));
  const returnFocus = useReturnFocus(open);
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      {trigger && <RadixDialog.Trigger asChild>{trigger}</RadixDialog.Trigger>}
      <RadixDialog.Portal>
        <RadixDialog.Overlay className={cn(OVERLAY, 'folio-overlay')} />
        <RadixDialog.Content
          ref={setSheetEl}
          aria-describedby={undefined}
          onCloseAutoFocus={returnFocus}
          className={cn(
            'folio-sheet fixed z-50 flex flex-col bg-surface shadow-2xl focus:outline-none',
            'inset-x-0 bottom-0 max-h-[85dvh] rounded-t-2xl border-t border-border',
            // Top edge pinned below the app bar: opening the keyboard only moves the bottom edge.
            tall && 'top-16 max-h-none',
            // Bottom sheets are a phone pattern: from md a sheet is a centered dialog of fixed width
            // (search sheets keep one height, so results never make it jump), or a side panel.
            panel
              ? cn('folio-sheet-panel md:inset-y-0 md:left-auto md:right-0 md:max-h-none md:w-[420px] md:rounded-none md:border-t-0 md:border-l', tall && 'md:top-0')
              : cn(
                  'folio-sheet-dialog md:inset-x-auto md:bottom-auto md:left-1/2 md:top-1/2 md:-translate-x-1/2 md:-translate-y-1/2 md:w-[28rem] md:max-h-[80vh] md:rounded-xl md:border',
                  tall && 'md:h-[min(40rem,80vh)]',
                ),
          )}
        >
          <div className="flex justify-center pt-2 pb-1 md:hidden" aria-hidden="true">
            <span className="h-1 w-10 rounded-full bg-border-strong" />
          </div>
          {onBack ? (
            <div className="relative flex items-center justify-center px-5 pt-1 pb-2 md:pt-3 min-h-11">
              <Button variant="ghost" onClick={onBack} className="absolute left-2 h-11 px-2 text-accent">
                <ChevronLeft className="h-5 w-5" />
                {t('controls.back')}
              </Button>
              <RadixDialog.Title className="max-w-[55%] truncate text-base font-semibold text-fg">{title}</RadixDialog.Title>
            </div>
          ) : (
            <div className="flex items-start justify-between gap-3 px-5 pt-2 pb-3 md:pt-4">
              <div className="min-w-0">
                <RadixDialog.Title className="text-base font-semibold text-fg break-words">{title}</RadixDialog.Title>
                {subtitle && <div className="mt-1 text-xs text-fg-muted">{subtitle}</div>}
              </div>
              <CloseButton className="h-11 w-11 -mr-2 -mt-2 shrink-0" />
            </div>
          )}
          {pinned && <div className="px-5 pb-3">{pinned}</div>}
          <div
            ref={scrollRef}
            className={cn('flex-1 overflow-y-auto overscroll-contain px-5', footer ? 'pb-4' : 'pb-8')}
          >
            {children}
          </div>
          {footer && (
            <div className="flex gap-2 border-t border-border px-5 pt-3 pb-8 md:pb-5 md:justify-end [&>*]:flex-1 md:[&>*]:flex-none">
              {footer}
            </div>
          )}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

/** Bottom sheet on phones (filters, settings, pickers); a centered dialog of fixed width from md (`panel`: side panel). */
export function BottomSheet(
  props: DialogBaseProps & Pick<SheetShellProps, 'pinned' | 'tall' | 'footer' | 'panel' | 'onBack' | 'phoneOnly'>,
) {
  return <SheetShell {...props} />;
}

interface ModalDialogProps extends DialogBaseProps {
  description?: ReactNode;
  /** Buttons, right-aligned under the content. */
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
}

/** Centered dialog for confirmations, short forms (`sm`/`md`) and multi-step workflows (`lg`). */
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
  useOverlayEntry(open, () => onOpenChange(false));
  const returnFocus = useReturnFocus(open);
  const large = size === 'lg';
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      {trigger && <RadixDialog.Trigger asChild>{trigger}</RadixDialog.Trigger>}
      <RadixDialog.Portal>
        <RadixDialog.Overlay className={cn(OVERLAY, 'folio-overlay')} />
        <RadixDialog.Content
          {...(description ? {} : { 'aria-describedby': undefined })}
          onCloseAutoFocus={returnFocus}
          className={cn(
            'fixed top-1/2 -translate-y-1/2 z-50 rounded-xl border border-border bg-surface shadow-2xl focus:outline-none',
            large
              ? 'inset-x-3 md:inset-x-auto md:left-1/2 md:-translate-x-1/2 w-auto md:w-full md:max-w-3xl max-h-[90dvh] flex flex-col overflow-hidden'
              : cn(
                  'inset-x-4 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 w-auto sm:w-full p-5 space-y-4',
                  size === 'sm' ? 'sm:max-w-sm' : 'sm:max-w-md',
                ),
          )}
        >
          {large ? (
            <>
              <div className="flex items-start justify-between gap-3 px-4 py-3.5 md:px-5 border-b border-border shrink-0">
                <div className="min-w-0">
                  <RadixDialog.Title className="text-base font-semibold tracking-tight text-fg">{title}</RadixDialog.Title>
                  {description && (
                    <RadixDialog.Description className="text-xs text-fg-muted mt-0.5">{description}</RadixDialog.Description>
                  )}
                </div>
                <CloseButton size="iconSm" className="shrink-0" />
              </div>
              <div className="flex-1 overflow-y-auto overscroll-contain p-4 md:p-5 space-y-4">{children}</div>
              {footer && (
                <div className="flex items-center justify-end gap-2 px-4 py-3 md:px-5 border-t border-border bg-surface-subtle/60 shrink-0">
                  {footer}
                </div>
              )}
            </>
          ) : (
            <>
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
            </>
          )}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

/** Closes the surrounding dialog; wrap a footer button in it. */
export const DialogClose = RadixDialog.Close;
