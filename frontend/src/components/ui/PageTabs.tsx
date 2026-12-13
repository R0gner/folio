import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { usePageSwipe } from '@/hooks/useSwipe';
import { cn } from '@/lib/cn';

export interface PageTab<T extends string> {
  value: T;
  label: string;
  /** Leading icon; with it the content below needs no heading of its own. */
  icon?: LucideIcon;
  /** Count badge after the label (backups, bookings, ...). */
  count?: number;
}

interface PageTabsProps<T extends string> {
  value: T;
  onValueChange: (value: T) => void;
  tabs: readonly PageTab<T>[];
  ariaLabel: string;
  /** Phones: swipe left/right anywhere on the page to switch tabs. Off for tabs inside a section. */
  swipe?: boolean;
  className?: string;
}

/**
 * Tabs between the views of one page (Aktivitäten | Backups | Buchungsregeln, Liste | Donut):
 * underlined labels, the line glides to the active tab, tabs share the full width on phones and
 * a horizontal swipe switches them. Not for modes or filters inside a view: those use
 * `SegmentedControl`. Wrap each tab's content in `<TabPanel>`.
 */
export function PageTabs<T extends string>({
  value,
  onValueChange,
  tabs,
  ariaLabel,
  swipe = true,
  className,
}: PageTabsProps<T>) {
  const listRef = useRef<HTMLDivElement>(null);
  const [indicator, setIndicator] = useState<CSSProperties>({ opacity: 0 });
  const index = tabs.findIndex((tab) => tab.value === value);

  usePageSwipe(swipe, (dir) => {
    const next = tabs[index + dir];
    if (next) onValueChange(next.value);
  });

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const place = () => {
      const active = list.querySelector<HTMLElement>('[aria-selected="true"]');
      if (active)
        setIndicator({ transform: `translateX(${active.offsetLeft}px)`, width: active.offsetWidth, opacity: 1 });
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(list);
    return () => observer.disconnect();
  }, [value, tabs]);

  // WAI-ARIA tabs: one Tab stop (the selected tab); arrows, Home and End select and focus another tab.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const last = tabs.length - 1;
    const next =
      e.key === 'ArrowRight' ? (index >= last ? 0 : index + 1)
      : e.key === 'ArrowLeft' ? (index <= 0 ? last : index - 1)
      : e.key === 'Home' ? 0
      : e.key === 'End' ? last
      : null;
    if (next === null || next === index) return;
    e.preventDefault();
    onValueChange(tabs[next].value);
    listRef.current?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
  };

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
      className={cn('relative flex md:gap-6 border-b border-border', className)}
    >
      {tabs.map((tab) => {
        const active = tab.value === value;
        const Icon = tab.icon;
        return (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active || index < 0 ? 0 : -1}
            // The badge is inline, so the computed name would run label and count together ("Trades1").
            aria-label={tab.count !== undefined ? `${tab.label} (${tab.count})` : undefined}
            onClick={() => onValueChange(tab.value)}
            className={cn(
              'flex-1 md:flex-none min-w-0 inline-flex items-center justify-center gap-1.5 h-11 px-1.5 md:px-0.5 rounded-md text-sm font-medium whitespace-nowrap cursor-pointer transition-colors duration-150',
              'focus:outline-none focus-visible:text-fg focus-visible:ring-2 max-md:focus-visible:ring-inset focus-visible:ring-accent/60',
              active ? 'text-fg' : 'text-fg-muted hover:text-fg',
            )}
          >
            {Icon && <Icon className={cn('h-4 w-4 shrink-0', active && 'text-accent')} aria-hidden="true" />}
            {/* Narrow phones: the label truncates, icon and count stay. */}
            <span className="truncate">{tab.label}</span>
            {tab.count !== undefined && (
              <span
                className={cn(
                  'inline-flex shrink-0 items-center justify-center min-w-5 h-5 px-1.5 rounded-full text-[11px] font-semibold tabular-nums transition-colors duration-150',
                  active ? 'bg-accent/15 text-accent' : 'bg-surface-hover text-fg-muted',
                )}
              >
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
      <span
        aria-hidden="true"
        className="folio-tabs-indicator absolute bottom-[-1px] left-0 h-0.5 rounded-full bg-accent transition-[transform,width] duration-200 ease-out"
        style={indicator}
      />
    </div>
  );
}

/** Content of the active page tab; slides in from the side of the tab it came from. */
export function TabPanel({ index, children, className }: { index: number; children: ReactNode; className?: string }) {
  const previous = useRef(index);
  const direction = index >= previous.current ? 1 : -1;
  useLayoutEffect(() => {
    previous.current = index;
  }, [index]);
  return (
    <div
      key={index}
      role="tabpanel"
      className={cn('folio-tab-panel space-y-0 md:space-y-5', className)}
      style={{ '--folio-tab-dir': direction } as CSSProperties}
    >
      {children}
    </div>
  );
}
