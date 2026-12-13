import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  /** Edge-to-edge full-bleed on mobile (<768px), standard rounded card on desktop. */
  bleed?: boolean;
}

export function Card({ className, bleed = false, ...props }: CardProps) {
  return (
    <div
      className={cn(
        'bg-surface text-fg transition-colors',
        bleed
          ? 'rounded-none border-y border-border md:rounded-xl md:border'
          : 'rounded-xl border border-border',
        className,
      )}
      {...props}
    />
  );
}

export function CardHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-2 px-3.5 pt-3.5 pb-2 md:px-5 md:pt-5',
        className,
      )}
      {...props}
    />
  );
}

export function CardTitle({ className, ...props }: HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h2
      className={cn('min-w-0 break-words text-sm font-semibold tracking-tight text-fg', className)}
      {...props}
    />
  );
}

export function CardContent({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('px-3.5 pb-3.5 md:px-5 md:pb-5', className)} {...props} />;
}
