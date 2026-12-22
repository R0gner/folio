import type { HTMLAttributes, ReactNode } from 'react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { cn } from '@/lib/cn';

/**
 * Page root. Mobile: full-bleed blocks stacked flush; desktop: cards spaced apart.
 * Every route renders `<Page>` → one `<PageHeader>` → content (`PageSection`s).
 */
export function Page({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'space-y-0 md:space-y-5 has-[>.folio-sticky-tabs]:[--folio-sticky-top:calc(3rem+45px)]',
        className,
      )}
      {...props}
    />
  );
}

interface PageSectionProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  /** Section heading (h2). Omit for a bare content card (e.g. a list right below the page header). */
  title?: ReactNode;
  /** Beside the title: the info button that explains the figures of the section. */
  info?: ReactNode;
  /** Right side of the heading row: a count, a total or controls. */
  aside?: ReactNode;
  /** Mobile: start with its own top rule and a gap instead of sitting flush under the block above. */
  detached?: boolean;
}

/**
 * A content block of a page: full-bleed on mobile, rounded card on desktop, optional heading row.
 */
export function PageSection({ title, info, aside, detached = false, className, children, ...props }: PageSectionProps) {
  return (
    <Card
      bleed
      // `overflow-clip` preserves rounded corners and horizontal slide clipping without creating a scroll
      // container, so sticky PageTabs and ListHeader inside a section stick cleanly to the viewport.
      className={cn('overflow-clip', detached ? 'mt-3 md:mt-0' : 'border-t-0 md:border-t', className)}
      {...props}
    >
      {(title || aside) && (
        <CardHeader className="md:pb-3">
          {info ? (
            <div className="flex min-w-0 items-center gap-1.5">
              <CardTitle>{title}</CardTitle>
              {info}
            </div>
          ) : typeof title === 'string' ? (
            <CardTitle>{title}</CardTitle>
          ) : (
            title
          )}
          {typeof aside === 'string' ? (
            <span className="text-xs text-fg-muted tabular-nums">{aside}</span>
          ) : (
            aside
          )}
        </CardHeader>
      )}
      {children}
    </Card>
  );
}
