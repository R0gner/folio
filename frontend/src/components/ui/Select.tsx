import { useEffect, useState, type ComponentProps } from 'react';
import * as SelectPrimitive from '@radix-ui/react-select';
import { Check, ChevronDown, ChevronUp } from 'lucide-react';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useOverlayEntry } from '@/hooks/useOverlayEntry';
import { BELOW_TABLET } from '@/lib/breakpoints';
import { cn } from '@/lib/cn';
import { suppressNextClick } from '@/lib/suppressClick';

let openSelectCount = 0;

function updateRootInert(delta: 1 | -1) {
  const root = document.getElementById('root') as (HTMLElement & { inert?: boolean }) | null;
  if (!root) return;
  openSelectCount = Math.max(0, openSelectCount + delta);
  root.inert = openSelectCount > 0;
}

/**
 * Radix Select sets `aria-hidden="true"` on `#root` while open without marking background controls
 * non-focusable (`inert`), triggering WCAG 2.1 AA `aria-hidden-focus`. Tracking open state at `Select`
 * (never inside `SelectContent`, whose children Radix mounts hidden even when closed to read item text)
 * guarantees `#root` is `inert` strictly while a menu is open.
 *
 * On phones the list is a bottom sheet, so Back closes it like every other sheet.
 */
export function Select({ open, defaultOpen, onOpenChange, ...props }: SelectPrimitive.SelectProps) {
  const [internalOpen, setInternalOpen] = useState(Boolean(defaultOpen));
  const isOpen = open !== undefined ? open : internalOpen;
  const setOpen = (next: boolean) => {
    if (open === undefined) setInternalOpen(next);
    onOpenChange?.(next);
  };
  const isSheet = useMediaQuery(BELOW_TABLET);
  useOverlayEntry(isOpen && isSheet, () => setOpen(false));

  useEffect(() => {
    if (!isOpen) return;
    updateRootInert(1);
    return () => updateRootInert(-1);
  }, [isOpen]);

  return (
    <SelectPrimitive.Root
      open={isOpen}
      onOpenChange={setOpen}
      {...props}
    />
  );
}

export const SelectGroup = SelectPrimitive.Group;
export const SelectValue = SelectPrimitive.Value;

export interface SelectTriggerProps extends SelectPrimitive.SelectTriggerProps {
  /** `md` (default) matches `<Input>` height in forms; `sm` is compact for desktop topbar and card toolbars. */
  size?: 'sm' | 'md';
}

function triggerClass(size: 'sm' | 'md', className?: string): string {
  return cn(
    'inline-flex tap:h-11 items-center justify-between gap-2 rounded-lg border border-border bg-surface font-medium text-fg hover:bg-surface-hover hover:border-border-strong focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer min-w-0 max-w-full',
    size === 'sm' ? 'h-8 px-2.5 text-xs' : 'h-9 px-3 text-sm',
    className,
  );
}

export function SelectTrigger({
  className,
  size = 'md',
  children,
  ...props
}: SelectTriggerProps) {
  return (
    <SelectPrimitive.Trigger
      className={triggerClass(size, className)}
      {...props}
    >
      <span className="truncate">{children}</span>
      <SelectPrimitive.Icon asChild>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-fg-muted" />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  );
}

/** Looks like a closed select, but opens a sheet to choose from (a long list with a search). */
export function SelectSheetTrigger({ open, className, children, ...props }: ComponentProps<'button'> & { open: boolean }) {
  return (
    <button type="button" role="combobox" aria-haspopup="dialog" aria-expanded={open} className={triggerClass('md', className)} {...props}>
      <span className="truncate">{children}</span>
      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-fg-muted" aria-hidden="true" />
    </button>
  );
}

const SCROLL_HINT = 'flex h-5 shrink-0 items-center justify-center text-fg-muted';

export function SelectContent({
  className,
  children,
  position = 'popper',
  onPointerDownOutside,
  ...props
}: SelectPrimitive.SelectContentProps) {
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Content
        position={position}
        sideOffset={4}
        className={cn(
          // At least as wide as the trigger, at most 24rem: long names truncate instead of widening the menu.
          'folio-select z-50 max-h-[min(24rem,var(--radix-select-content-available-height))] min-w-[max(8rem,var(--radix-select-trigger-width))] max-w-[min(24rem,var(--radix-select-content-available-width))] overflow-hidden rounded-xl border border-border-strong bg-surface p-1 text-fg shadow-lg',
          // Phones: the same list as a bottom sheet (positioning in index.css), like every other picker there.
          'max-md:flex max-md:flex-col max-md:w-screen max-md:min-w-0 max-md:max-w-none max-md:max-h-[70dvh] max-md:rounded-b-none max-md:rounded-t-2xl max-md:border-x-0 max-md:border-b-0 max-md:px-2 max-md:pb-[max(1.5rem,env(safe-area-inset-bottom))] max-md:shadow-2xl',
          className,
        )}
        onPointerDownOutside={(e) => {
          suppressNextClick(e.detail.originalEvent.pointerType);
          onPointerDownOutside?.(e);
        }}
        {...props}
      >
        <div className="flex justify-center pt-1 pb-2 md:hidden" aria-hidden="true">
          <span className="h-1 w-10 rounded-full bg-border-strong" />
        </div>
        {/* Radix hides the scrollbar; the arrows say that the list goes on. */}
        <SelectPrimitive.ScrollUpButton className={SCROLL_HINT}>
          <ChevronUp className="h-3.5 w-3.5" />
        </SelectPrimitive.ScrollUpButton>
        <SelectPrimitive.Viewport className="p-0.5 max-md:min-h-0 max-md:flex-1">{children}</SelectPrimitive.Viewport>
        <SelectPrimitive.ScrollDownButton className={SCROLL_HINT}>
          <ChevronDown className="h-3.5 w-3.5" />
        </SelectPrimitive.ScrollDownButton>
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  );
}

export function SelectLabel({ className, ...props }: SelectPrimitive.SelectLabelProps) {
  return (
    <SelectPrimitive.Label
      className={cn('px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-fg-subtle', className)}
      {...props}
    />
  );
}

export function SelectItem({
  className,
  children,
  ...props
}: SelectPrimitive.SelectItemProps) {
  return (
    <SelectPrimitive.Item
      className={cn(
        'relative flex w-full cursor-pointer select-none items-center rounded-lg py-1.5 pl-7 pr-2.5 text-xs text-fg outline-none tap:min-h-11 tap:text-sm focus:bg-surface-hover data-[disabled]:pointer-events-none data-[disabled]:opacity-50',
        className,
      )}
      {...props}
    >
      <span className="absolute left-2 flex h-3.5 w-3.5 items-center justify-center">
        <SelectPrimitive.ItemIndicator>
          <Check className="h-3.5 w-3.5 text-accent" />
        </SelectPrimitive.ItemIndicator>
      </span>
      <span className="min-w-0 truncate">
        <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
      </span>
    </SelectPrimitive.Item>
  );
}

export function SelectSeparator({ className, ...props }: SelectPrimitive.SelectSeparatorProps) {
  return (
    <SelectPrimitive.Separator className={cn('-mx-1 my-1 h-px bg-border', className)} {...props} />
  );
}
