import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { EditableTitle, type EditableTitleProps } from '@/components/ui/EditableTitle';
import { Skeleton } from '@/components/ui/Skeleton';
import { BackBar } from '@/components/ui/SplitView';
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
  /** Leading visual before a detail/pane title (e.g. a category colour dot). */
  leading?: ReactNode;
  /** Inline next to a detail title, e.g. a status badge. */
  adornment?: ReactNode;
  /** Right side: page controls (section) or a key figure / switch (detail). */
  actions?: ReactNode;
  /** `stack` places actions below title/subtitle on narrow panes/screens; `inline` keeps them beside the title.
   *  Defaults to `stack` for `section` and `inline` for `detail`/`pane`. */
  actionsLayout?: 'stack' | 'inline';
  /** Section only: `actions` renders no inline content on phones (e.g. a desktop-only `<PrimaryAction>` with a fixed FAB),
   *  so the mobile header strip hides instead of leaving an empty bordered band. */
  actionsHiddenOnMobile?: boolean;
  /** Section only: full-width rows below title and actions (search, filters). */
  children?: ReactNode;
  /** Section only: the page's one key figure, large (e.g. Depotwert on Holdings); details go in the list header. */
  figure?: { label: string; value: ReactNode; /** Info button beside the label. */ info?: ReactNode };
  /** Section only: `<PageTabs>` between the views of the page; sits flush at the header's bottom edge. */
  tabs?: ReactNode;
  /** Detail only: data not there yet; keeps frame and back button, shows a title placeholder. */
  loading?: boolean;
  /** Detail only: the title has the size of an overview's, for management pages that are opened from a ⋯ menu. */
  compact?: boolean;
  /** Pane only: `h1` when the pane is the whole page (a mask without a list). */
  as?: 'h1' | 'h2';
  /** Detail/pane only: enables inline title renaming via `EditableTitle` while preserving scroll-observer takeover. */
  editableTitle?: Omit<EditableTitleProps, 'value' | 'as' | 'pageTitle'>;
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
  if (variant === 'detail' && !props.title) {
    return <DetailFrame className={props.className}>{null}</DetailFrame>;
  }
  return <LargeTitleHeader framed={variant === 'detail'} {...props} />;
}

function DetailFrame({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={cn(BAR, className)}>
      <BackBar />
      {children}
    </div>
  );
}

function SectionHeader({
  title,
  subtitle,
  actions,
  actionsLayout = 'stack',
  actionsHiddenOnMobile = false,
  children,
  tabs,
  figure,
  className,
}: PageHeaderProps) {
  const { setScrolledSectionTitle } = usePortfolio();
  const reportInView = useCallback((inView: boolean | null) => setScrolledSectionTitle(inView === false ? title : null), [title, setScrolledSectionTitle]);
  const titleRef = useTitleInView(reportInView);
  const hasTopRow = Boolean(subtitle || figure || (actions && !actionsHiddenOnMobile));
  const hasDesktopTopRow = Boolean(subtitle || figure || actions);
  const topRow = (padded: boolean) => (
    <div
      className={cn(
        'flex justify-between gap-2.5',
        padded && 'px-3.5 py-3 md:p-0',
        // Desktop: controls that do not fit next to the title move below it instead of squeezing it.
        actionsLayout === 'inline' ? 'flex-row items-center' : 'flex-col md:flex-row md:flex-wrap md:items-center',
        !hasTopRow && (hasDesktopTopRow ? 'hidden md:flex print:flex' : 'hidden md:flex print:flex'),
      )}
    >
      {/* On phones the top bar has the title: without anything else here, the row would leave a gap above the actions. */}
      <div className={cn('min-w-0', !subtitle && !figure && 'hidden md:block print:block')}>
        <h1 ref={titleRef} data-page-title className="hidden md:block print:block text-xl font-semibold tracking-tight text-fg break-words">{title}</h1>
        {subtitle && <p className="text-xs text-fg-muted md:mt-0.5 tabular-nums md:truncate">{subtitle}</p>}
        {figure && (
          <div className="md:mt-2">
            <div className="flex items-center gap-1.5 text-xs font-medium text-fg-muted">
              {figure.label}
              {figure.info}
            </div>
            <div className="text-3xl font-semibold tracking-tight tabular-nums text-fg">{figure.value}</div>
          </div>
        )}
      </div>
      {actions}
    </div>
  );

  if (tabs) {
    // Tabs are a sibling of the header inside <Page>, so they can stick under the top bar while the
    // page scrolls (swiping far down still shows which tab is active).
    return (
      <>
        <div
          className={cn(
            'border-b border-border md:border-none bg-surface md:bg-transparent md:mb-1!',
            !hasTopRow && 'hidden md:block print:block',
            className,
          )}
        >
          {topRow(true)}
        </div>
        <div className={cn('folio-sticky-tabs sticky print:static top-12 md:top-14 z-20 bg-surface md:bg-bg', children && 'md:mb-3!')}>{tabs}</div>
        {children && (
          <div className="px-3.5 py-3 md:p-0 border-b border-border md:border-none bg-surface md:bg-transparent">
            {children}
          </div>
        )}
      </>
    );
  }

  return (
    <div
      className={cn(
        'flex flex-col gap-2.5 md:p-0 md:border-none md:bg-transparent',
        hasTopRow || children ? 'px-3.5 py-3 border-b border-border bg-surface' : 'p-0 border-none bg-transparent',
        !hasTopRow && !children && !actions && 'hidden md:flex print:flex',
        className,
      )}
    >
      {!hasTopRow && !children && actions ? (
        <>
          {/* Keep desktop-only PrimaryAction mounted so its fixed mobile FAB still renders without a 25px header strip. */}
          <div className="md:hidden">{actions}</div>
          <div className="hidden md:flex print:flex justify-between gap-2.5 items-center">
            <div className="min-w-0">
              <h1 ref={titleRef} data-page-title className="text-xl font-semibold tracking-tight text-fg break-words">{title}</h1>
            </div>
            {actions}
          </div>
        </>
      ) : (
        <>
          {topRow(false)}
          {children}
        </>
      )}
    </div>
  );
}

// Top bar height (h-14 on desktop; the 48px mobile bar hides the title slightly early, which reads fine) plus the
// empty bottom of the title's line box: a page may end when only that is still below the bar.
const TOP_BAR_OFFSET = '-62px 0px 0px 0px';

/**
 * Reports whether the page title is visible below the top bar, so the bar can take the title over once it
 * has scrolled away (null once the header unmounts). Every page title goes through this: the top bar's
 * compact title depends on it.
 */
function useTitleInView<T extends HTMLElement = HTMLHeadingElement>(report: (inView: boolean | null) => void) {
  const titleRef = useRef<T>(null);
  useEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    report(true);
    const observer = new IntersectionObserver(([entry]) => report(entry.isIntersecting), { rootMargin: TOP_BAR_OFFSET });
    observer.observe(el);
    return () => {
      observer.disconnect();
      report(null);
    };
  }, [report]);
  return titleRef;
}

/** Inserts `<wbr />` after `_`, `.`, and `-` so long filenames wrap cleanly at boundaries instead of mid-word. */
function renderBreakableTitle(text: string): ReactNode {
  if (!/[_.-]/.test(text)) return text;
  const parts = text.split(/([_.-])/);
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <span key={idx}>
        {part}
        <wbr />
      </span>
    ) : (
      part
    ),
  );
}

function LargeTitleHeader({
  framed,
  title,
  subtitle,
  leading,
  adornment,
  actions,
  actionsLayout = 'inline',
  compact = false,
  as,
  editableTitle,
  className,
}: PageHeaderProps & { framed: boolean }) {
  const { setDetailTitle, setLargeTitleInView } = usePortfolio();
  const titleRef = useTitleInView<HTMLDivElement>(setLargeTitleInView);
  const Heading = as ?? (framed ? 'h1' : 'h2');
  // As large as an overview's title, except for the name of an object that is a page of its own.
  const size = framed && !compact ? 'text-xl md:text-2xl' : 'text-xl';
  const stack = actionsLayout === 'stack';

  useEffect(() => {
    setDetailTitle(title);
  }, [title, setDetailTitle]);
  useEffect(() => () => setDetailTitle(null), [setDetailTitle]);

  const header = (
    <div className={cn(stack && '@container', !framed && className)}>
      <div
        className={cn(
          stack
            ? 'flex flex-col gap-3 @[34rem]:flex-row @[34rem]:justify-between'
            : 'flex justify-between gap-3',
          // Title and buttons share a centre line; with a second line below the title, the buttons stay beside the title.
          subtitle ? (stack ? '@[34rem]:items-start' : 'items-start') : stack ? '@[34rem]:items-center' : 'items-center',
        )}
      >
        <div className="min-w-0 flex-1">
          <div ref={titleRef} className="flex items-center gap-2 min-w-0">
            {leading}
            {editableTitle ? (
              <EditableTitle value={title} as={Heading} pageTitle headingClassName={size} {...editableTitle} />
            ) : (
              <Heading
                data-page-title
                className={cn(size, 'font-semibold tracking-tight text-fg line-clamp-2 break-words')}
              >
                {renderBreakableTitle(title)}
              </Heading>
            )}
            {adornment}
          </div>
          {subtitle}
        </div>
        {actions && (
          <div className={cn('flex items-center gap-2', stack ? 'flex-wrap @[34rem]:shrink-0' : 'shrink-0')}>
            {actions}
          </div>
        )}
      </div>
    </div>
  );

  return framed ? <DetailFrame className={className}>{header}</DetailFrame> : header;
}
