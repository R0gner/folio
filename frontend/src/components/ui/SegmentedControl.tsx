import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/cn';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  /** Optional leading icon (e.g. Vorschau 👁 / Bearbeiten ✎). */
  icon?: LucideIcon;
}

interface SegmentedControlProps<T extends string> {
  value: T;
  onValueChange: (value: T) => void;
  options: readonly SegmentedOption<T>[];
  ariaLabel: string;
  size?: 'sm' | 'md';
  className?: string;
}

/**
 * Mode switch inside a view (`Monatlich | Jährlich`, `Vorschau | Bearbeiten`, `Alle | Offen |
 * Geschlossen`): a compact pill with a thumb that slides to the active option. Switching between
 * the views of a page is `PageTabs`, never this.
 */
export function SegmentedControl<T extends string>({
  value,
  onValueChange,
  options,
  ariaLabel,
  size = 'md',
  className,
}: SegmentedControlProps<T>) {
  const groupRef = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState<CSSProperties>({ opacity: 0 });

  useLayoutEffect(() => {
    const group = groupRef.current;
    if (!group) return;
    const place = () => {
      const active = group.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (active) setThumb({ transform: `translateX(${active.offsetLeft}px)`, width: active.offsetWidth, opacity: 1 });
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(group);
    return () => observer.disconnect();
  }, [value, options]);

  return (
    <div
      ref={groupRef}
      role="group"
      aria-label={ariaLabel}
      className={cn('relative inline-flex rounded-full bg-surface-hover p-0.5 shrink-0', className)}
    >
      <span
        aria-hidden="true"
        className="folio-tabs-indicator absolute inset-y-0.5 left-0 rounded-full bg-accent/20 ring-1 ring-accent/40 transition-[transform,width] duration-200 ease-out"
        style={thumb}
      />
      {options.map((opt) => {
        const active = value === opt.value;
        const Icon = opt.icon;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onValueChange(opt.value)}
            aria-pressed={active}
            className={cn(
              'relative inline-flex items-center gap-1 rounded-full font-medium whitespace-nowrap transition-colors duration-150 cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent',
              size === 'sm' ? 'h-7 px-2.5 text-xs' : 'h-8 px-3 text-xs',
              // Small pill, 44 px tall hit area on touch via an invisible extension.
              'tap:h-8 tap:min-w-11 tap:justify-center tap:after:absolute tap:after:inset-x-0 tap:after:-inset-y-1.5 tap:after:content-[""]',
              active ? 'text-accent' : 'text-fg-muted hover:text-fg',
            )}
          >
            {Icon && <Icon className="h-3.5 w-3.5" aria-hidden="true" />}
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
