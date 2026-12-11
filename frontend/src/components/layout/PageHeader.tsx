import { useEffect, useRef, type ReactNode } from 'react';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { cn } from '@/lib/cn';

interface PageHeaderProps {
  /** The page's large title; also becomes the compact title in the top bar once scrolled away. */
  title: string;
  /** Heading level; use h2 when the page already has an h1 (e.g. a pane inside a split view). */
  as?: 'h1' | 'h2';
  /** Inline next to the title, e.g. a status badge. */
  adornment?: ReactNode;
  /** Right-aligned, e.g. a switch or the latest price. */
  actions?: ReactNode;
  /** Below the title, e.g. ticker/ISIN or a key figure. */
  children?: ReactNode;
  className?: string;
}

// Top bar height (h-14 on desktop; the 48px mobile bar hides the title slightly early, which reads fine).
const TOP_BAR_OFFSET = '-56px 0px 0px 0px';

/**
 * Large page title for detail views (security, account, depot, ...). Convention (AGENTS.md):
 * the title sits large in the content; the top bar shows it compactly only after it has scrolled
 * out of view (iOS large title / Material large top app bar).
 */
export function PageHeader({ title, as: Heading = 'h1', adornment, actions, children, className }: PageHeaderProps) {
  const { setDetailTitle, setLargeTitleInView } = usePortfolio();
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    setDetailTitle(title);
  }, [title, setDetailTitle]);

  useEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    setLargeTitleInView(true);
    const observer = new IntersectionObserver(
      ([entry]) => setLargeTitleInView(entry.isIntersecting),
      { rootMargin: TOP_BAR_OFFSET },
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
      setLargeTitleInView(null);
      setDetailTitle(null);
    };
  }, [setDetailTitle, setLargeTitleInView]);

  return (
    <div className={cn('flex items-start justify-between gap-3', className)}>
      <div className="min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <Heading
            ref={titleRef}
            className="text-xl md:text-2xl font-semibold tracking-tight text-fg line-clamp-2 break-words"
          >
            {title}
          </Heading>
          {adornment}
        </div>
        {children}
      </div>
      {actions && <div className="shrink-0">{actions}</div>}
    </div>
  );
}
