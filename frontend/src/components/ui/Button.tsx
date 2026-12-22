import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { Loader2 } from 'lucide-react';
import { useRepeatGuard } from '@/hooks/useRepeatGuard';
import { cn } from '@/lib/cn';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:pointer-events-none disabled:opacity-50 cursor-pointer',
  {
    variants: {
      variant: {
        // Colour by role (AGENTS.md §3.15): default = the one main action of an area (Save, New …),
        // edit = Edit (light accent), danger = Delete trigger (red text), dangerSolid = destructive
        // confirmation inside ConfirmDialog; everything else stays neutral.
        default: 'bg-accent text-accent-fg hover:opacity-90',
        edit: 'border border-accent/40 bg-accent/15 text-accent hover:bg-accent/25',
        danger: 'text-negative hover:bg-negative-bg',
        dangerSolid: 'bg-negative-solid text-negative-fg hover:opacity-90',
        secondary:
          'bg-surface border border-border text-fg hover:bg-surface-hover hover:border-border-strong',
        ghost: 'text-fg-muted hover:text-fg hover:bg-surface-hover',
        pill: 'rounded-full text-xs font-medium text-fg-muted hover:text-fg hover:bg-surface-hover',
        pillActive:
          'rounded-full text-xs font-medium bg-accent/15 text-accent border border-accent/30',
      },
      // Touch input gets 44 px tap targets (`tap:` = phones below md or `pointer: coarse`); mouse desktop keeps
      // the compact sizes. The `tap:` classes also win over a caller's plain `h-*`, so a page cannot shrink a
      // touch target by accident.
      size: {
        default: 'h-9 px-3.5 py-2 tap:h-11 tap:min-w-11',
        sm: 'h-8 px-2.5 text-xs tap:h-11 tap:min-w-11',
        lg: 'h-10 px-4 tap:h-11 tap:min-w-11',
        icon: 'h-9 w-9 p-0 tap:h-11 tap:w-11',
        iconSm: 'h-8 w-8 p-0 tap:h-11 tap:w-11',
        // Pills in a row (timeframes): small to look at, a 44 px tall hit area on touch through an
        // invisible extension above and below.
        pill: 'h-7 px-2.5 text-xs relative tap:h-8 tap:after:absolute tap:after:inset-x-0 tap:after:-inset-y-1.5 tap:after:content-[""]',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  /**
   * The button's action is running (e.g. `mutation.isPending`): a spinner takes the place of its
   * icon (or is added before the label), the button ignores presses and is announced as busy and
   * disabled. It stays focusable (`aria-disabled`, not `disabled`): a disabled button drops keyboard
   * focus to the page. Every button that starts something async uses this instead of a hand-rolled spinner.
   * Passing `busy` (even `false`) also drops a repeat press right after the first one (double click, a
   * second Enter): it would land before `busy` is rendered and start the action twice.
   */
  busy?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, busy, disabled, onClick, children, type = 'button', ...props }, ref) => {
    const acceptPress = useRepeatGuard();
    if (asChild) {
      return (
        <Slot className={cn(buttonVariants({ variant, size, className }))} ref={ref} onClick={onClick} {...props}>
          {children}
        </Slot>
      );
    }
    return (
      <button
        // HTML's default is `submit`: a "Reload" inside a form would send the form as well.
        type={type}
        className={cn(
          buttonVariants({ variant, size, className }),
          busy && 'pointer-events-none opacity-80 disabled:opacity-80 [&>svg:not([data-busy-spinner])]:hidden',
        )}
        ref={ref}
        disabled={disabled}
        aria-disabled={busy || undefined}
        aria-busy={busy || undefined}
        // preventDefault also cancels a form submit (click or Enter in a field).
        onClick={(e) => {
          if (busy || (busy !== undefined && !acceptPress())) e.preventDefault();
          else onClick?.(e);
        }}
        {...props}
      >
        {busy && (
          <Loader2
            data-busy-spinner
            className={cn('shrink-0 animate-spin', size === 'sm' || size === 'iconSm' ? 'h-3.5 w-3.5' : 'h-4 w-4')}
            aria-hidden="true"
          />
        )}
        {children}
      </button>
    );
  },
);
Button.displayName = 'Button';
