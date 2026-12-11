import { useEffect, useRef, type ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Skeleton';
import { useBack } from '@/hooks/useAppNavigation';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { cn } from '@/lib/cn';

interface PageHeaderProps {
  /**
   * `section`: overview pages (Holdings, Trades, …). Title only on desktop (mobile shows it in the
   * top bar), subtitle + controls in a bar under the top bar on mobile.
   * `detail`: detail pages (security, …). Large title in the content that fades into the top bar
   * once scrolled away; desktop back button.
   * `pane`: the large title of a detail pane inside a master/detail page (h2, no frame).
   */
  variant?: 'section' | 'detail' | 'pane';
  title: string;
  /** Section: line under the title (count, totals). Detail/pane: nodes under the title (ISIN, …). */
  subtitle?: ReactNode;
  /** Inline next to a detail title, e.g. a status badge. */
  adornment?: ReactNode;
  /** Right side: page controls (section) or a key figure / switch (detail). */
  actions?: ReactNode;
  /** Section only: `inline` keeps controls next to the subtitle on mobile instead of below it. */
  actionsLayout?: 'stack' | 'inline';
  /** Section only: full-width rows below title and actions (search, filters). */
  children?: ReactNode;
  /** Section only: `<PageTabs>` between the views of the page; sits flush at the header's bottom edge. */
  tabs?: ReactNode;
  /** Detail only: data not there yet; keeps frame and back button, shows a title placeholder. */
  loading?: boolean;
  className?: string;
}

// Mobile bar under the app top bar; dissolves into the page background on desktop.
const BAR = 'px-3.5 py-3 md:p-0 border-b border-border md:border-none bg-surface md:bg-transparent';

/** The one page title component (AGENTS.md "Page Standard"). */
export function PageHeader({ variant = 'section', loading, ...props }: PageHeaderProps) {
  if (variant === 'section') return <SectionHeader {...props} />;
  if (loading) {
    return (
      <DetailFrame className={props.className}>
        <Skeleton className="h-10 w-64" />
      </DetailFrame>
    );
  }
  // Error state of a detail page: keep the frame and back button, nothing to title.
  if (variant === 'detail' && !props.title) return <DetailFrame className={props.className}>{null}</DetailFrame>;
  return <LargeTitleHeader framed={variant === 'detail'} {...props} />;
}

function DetailFrame({ className, children }: { className?: string; children: ReactNode }) {
  const { t } = useTranslation();
  const back = useBack();
  return (
    <div className={cn(BAR, className)}>
      <div className="hidden md:flex items-center gap-2 mb-2">
        <Button variant="ghost" size="sm" onClick={back} className="-ml-2 h-8">
          <ArrowLeft className="h-4 w-4" />
          {t('controls.back')}
        </Button>
      </div>
      {children}
    </div>
  );
}

function SectionHeader({
  title,
  subtitle,
  actions,
  actionsLayout = 'stack',
  children,
  tabs,
  className,
}: PageHeaderProps) {
  const hasTopRow = Boolean(subtitle || actions);
  return (
    <div
      className={cn(
        'flex flex-col md:gap-3 border-b border-border md:border-none bg-surface md:bg-transparent',
        !hasTopRow && !children && (tabs ? 'border-b-0' : 'hidden md:flex'),
        className,
      )}
    >
      <div
        className={cn(
          'px-3.5 py-3 md:p-0 flex justify-between gap-2.5',
          actionsLayout === 'inline' ? 'flex-row items-center' : 'flex-col md:flex-row md:items-center',
          !hasTopRow && 'hidden md:flex',
        )}
      >
        <div className="min-w-0">
          <h1 className="hidden md:block text-xl font-semibold tracking-tight text-fg">{title}</h1>
          {subtitle && <p className="text-xs text-fg-muted md:mt-0.5 tabular-nums truncate">{subtitle}</p>}
        </div>
        {actions}
      </div>
      {/* Phones: tabs sit flush under the top bar; desktop: under the title. */}
      {tabs && <div className="order-first md:order-none">{tabs}</div>}
      {children && <div className={cn('px-3.5 pb-3 md:p-0', !hasTopRow && 'pt-3')}>{children}</div>}
    </div>
  );
}

// Top bar height (h-14 on desktop; the 48px mobile bar hides the title slightly early, which reads fine).
const TOP_BAR_OFFSET = '-56px 0px 0px 0px';

function LargeTitleHeader({
  framed,
  title,
  subtitle,
  adornment,
  actions,
  className,
}: PageHeaderProps & { framed: boolean }) {
  const { setDetailTitle, setLargeTitleInView } = usePortfolio();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const Heading = framed ? 'h1' : 'h2';

  useEffect(() => {
    setDetailTitle(title);
  }, [title, setDetailTitle]);

  useEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    setLargeTitleInView(true);
    const observer = new IntersectionObserver(([entry]) => setLargeTitleInView(entry.isIntersecting), {
      rootMargin: TOP_BAR_OFFSET,
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      setLargeTitleInView(null);
      setDetailTitle(null);
    };
  }, [setDetailTitle, setLargeTitleInView]);

  const header = (
    <div className={cn('flex items-start justify-between gap-3', !framed && className)}>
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
        {subtitle}
      </div>
      {actions && <div className="shrink-0">{actions}</div>}
    </div>
  );

  return framed ? <DetailFrame className={className}>{header}</DetailFrame> : header;
}
