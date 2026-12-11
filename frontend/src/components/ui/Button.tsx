import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/cn';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:pointer-events-none disabled:opacity-50 cursor-pointer',
  {
    variants: {
      variant: {
        default: 'bg-accent text-accent-fg hover:opacity-90',
        secondary:
          'bg-surface border border-border text-fg hover:bg-surface-hover hover:border-border-strong',
        ghost: 'text-fg-muted hover:text-fg hover:bg-surface-hover',
        outline:
          'border border-border bg-transparent text-fg hover:bg-surface-hover hover:border-border-strong',
        pill: 'rounded-full text-xs font-medium text-fg-muted hover:text-fg hover:bg-surface-hover',
        pillActive:
          'rounded-full text-xs font-medium bg-accent/15 text-accent border border-accent/30',
      },
      size: {
        default: 'h-9 px-3.5 py-2',
        sm: 'h-8 px-2.5 text-xs',
        lg: 'h-10 px-4',
        icon: 'h-9 w-9 p-0',
        iconSm: 'h-8 w-8 p-0',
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
   * icon (or is added before the label), the button is disabled and announced as busy. Every
   * button that starts something async uses this instead of a hand-rolled spinner.
   */
  busy?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, busy = false, disabled, children, ...props }, ref) => {
    if (asChild) {
      return (
        <Slot className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props}>
          {children}
        </Slot>
      );
    }
    return (
      <button
        className={cn(
          buttonVariants({ variant, size, className }),
          busy && 'cursor-progress disabled:opacity-80 [&>svg:not([data-busy-spinner])]:hidden',
        )}
        ref={ref}
        disabled={disabled || busy}
        aria-busy={busy || undefined}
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
