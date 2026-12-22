import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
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
  /** Phones: swipe left/right anywhere on the page to switch tabs (default on; disable only in gallery demos). */
  swipe?: boolean;
  className?: string;
}

/**
 * Tabs between the views of one page (Aktivitäten | Backups | Buchungsregeln, Liste | Donut):
 * underlined labels, the line glides to the active tab, tabs grow to fill the width on phones and
 * become a scrollable strip when their labels need more room, and a horizontal swipe switches them.
 * Not for modes or filters inside a view: those use `SegmentedControl`. Wrap each tab's content in
 * `<TabPanel>`.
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
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const index = tabs.findIndex((tab) => tab.value === value);
  // Callers pass a fresh array on every render; only a different set of tabs may re-measure.
  const tabValues = tabs.map((tab) => tab.value).join('\u0000');

  const updateEdges = useCallback(() => {
    const list = listRef.current;
    if (!list) return;
    const left = list.scrollLeft > 2;
    const right = list.scrollLeft + list.clientWidth < list.scrollWidth - 2;
    setEdges((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, []);

  usePageSwipe(swipe, (dir) => {
    const next = tabs[index + dir];
    if (next) onValueChange(next.value);
  });

  useLayoutEffect(() => {
    const list = listRef.current;
    const indicator = indicatorRef.current;
    if (!list || !indicator) return;
    const active = list.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!active) return;
    const place = () => {
      // Indicator sits inside the scrollable strip so horizontal scrolling moves it natively
      // without transition lag, while tab switches still glide smoothly.
      indicator.style.transform = `translateX(${active.offsetLeft}px)`;
      indicator.style.width = `${active.offsetWidth}px`;
      indicator.style.opacity = '1';
    };
    const reveal = () => {
      const left = active.offsetLeft;
      const right = left + active.offsetWidth;
      if (left < list.scrollLeft) list.scrollLeft = left;
      else if (right > list.scrollLeft + list.clientWidth) list.scrollLeft = right - list.clientWidth;
    };
    reveal();
    place();
    updateEdges();
    const observer = new ResizeObserver(() => {
      reveal();
      place();
      updateEdges();
    });
    observer.observe(list);
    // Every tab, not only the active one: a count that loads in a tab before it moves it without resizing it.
    for (const tab of list.querySelectorAll('[role="tab"]')) observer.observe(tab);
    return () => {
      observer.disconnect();
    };
  }, [value, tabValues, updateEdges]);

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

  // Hide count badges on phones once 3+ tabs share the row (e.g. Buchungen · Trades · Dividenden)
  // so they fit without horizontal scrolling; 2-tab bars (Protokoll, Meldungen) keep them.
  const hideCountOnPhone = tabs.length >= 3;
  // With four, the icons go too: the labels then fit a 375 px screen instead of ending in the middle of a word.
  const hideIconOnPhone = tabs.length >= 4;

  return (
    <div className={cn('relative border-b border-border', className)}>
      <div
        ref={listRef}
        role="tablist"
        aria-label={ariaLabel}
        onKeyDown={onKeyDown}
        onScroll={updateEdges}
        className="folio-tabs-scroll relative flex md:gap-6 overflow-x-auto"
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
              onClick={() => onValueChange(tab.value)}
              className={cn(
                'grow shrink-0 basis-auto md:flex-none inline-flex items-center justify-center gap-1.5 h-11 px-2.5 md:px-0.5 rounded-md text-sm font-medium whitespace-nowrap cursor-pointer transition-colors duration-150',
                'focus:outline-none focus-visible:text-fg focus-visible:ring-2 max-md:focus-visible:ring-inset focus-visible:ring-accent/60',
                active ? 'text-fg' : 'text-fg-muted hover:text-fg',
              )}
            >
              {Icon && <Icon className={cn('h-4 w-4 shrink-0', hideIconOnPhone && 'max-md:hidden', active && 'text-accent')} aria-hidden="true" />}
              <span>{tab.label}</span>
              {tab.count !== undefined && (
                <>
                  {/* Separate label and count in the accessible name without overriding visible text. */}
                  {' '}
                  <span
                    className={cn(
                      hideCountOnPhone ? 'hidden md:inline-flex' : 'inline-flex',
                      'shrink-0 items-center justify-center min-w-5 h-5 px-1.5 rounded-full text-[11px] font-semibold tabular-nums transition-colors duration-150',
                      active ? 'bg-accent/15 text-accent' : 'bg-surface-hover text-fg-muted',
                    )}
                  >
                    {tab.count}
                  </span>
                </>
              )}
            </button>
          );
        })}
        <span
          ref={indicatorRef}
          aria-hidden="true"
          className="folio-tabs-indicator pointer-events-none absolute bottom-0 left-0 h-0.5 rounded-full bg-accent opacity-0 transition-[transform,width] duration-200 ease-out"
        />
      </div>
      {edges.left && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-6 bg-gradient-to-r from-surface md:from-bg to-transparent"
        />
      )}
      {edges.right && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-surface md:from-bg to-transparent"
        />
      )}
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
