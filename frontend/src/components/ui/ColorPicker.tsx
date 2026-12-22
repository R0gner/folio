import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, CornerLeftUp, SlidersHorizontal, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { BottomSheet } from '@/components/ui/Dialog';
import { Input } from '@/components/ui/Input';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { FROM_TABLET, matchesMedia } from '@/lib/breakpoints';
import { cn } from '@/lib/cn';
import {
  COLOR_PALETTE,
  contrastInkFor,
  findPaletteColor,
  hexToHsv,
  hsvToHex,
  normalizeHex,
  pickAutoColor,
  type HsvColor,
} from '@/lib/color';
import { suppressNextClick } from '@/lib/suppressClick';

export interface ColorPickerProps {
  id?: string;
  /** Hex colour value (`#rrggbb`). */
  value: string;
  onChange: (hex: string) => void;
  /** Optional parent category colour; adds an "Inherit parent" secondary action. */
  parentColor?: string | null;
  /** Sibling colours already in use; adds an "Auto colour" secondary action picking the least-used swatch. */
  usedColors?: readonly (string | null | undefined)[];
  /** Optional title for the mobile sheet and desktop popover dialog. */
  title?: string;
  disabled?: boolean;
  className?: string;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
  'aria-labelledby'?: string;
  'aria-label'?: string;
}

const POPOVER_GAP = 6;
const VIEWPORT_MARGIN = 8;

/**
 * Folio colour picker replacing the native browser colour input:
 * - Desktop (`>= md`): anchored popover next to the swatch trigger.
 * - Mobile (`< md`): Folio `BottomSheet` with 48 px swatch touch targets.
 * - Offers 16 curated Folio/PP chart-harmonious colours, validated `#RRGGBB` input,
 *   an expandable custom HSV spectrum picker, and optional "Inherit parent" / "Auto colour" helpers.
 */
export function ColorPicker({
  id,
  value,
  onChange,
  parentColor,
  usedColors,
  title,
  disabled = false,
  className,
  'aria-invalid': ariaInvalid,
  'aria-describedby': ariaDescribedBy,
  'aria-labelledby': ariaLabelledBy,
  'aria-label': ariaLabel,
}: ColorPickerProps) {
  const { t } = useTranslation();
  const fromTablet = useMediaQuery(FROM_TABLET);
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{ top: number; left: number; maxHeight: number }>({
    top: 0,
    left: 0,
    maxHeight: 520,
  });
  const [positioned, setPositioned] = useState(false);

  const normalized = normalizeHex(value) ?? COLOR_PALETTE[0].hex;
  const matched = findPaletteColor(normalized);
  const colorLabel = matched ? t(`colorPicker.colors.${matched.key}`) : t('colorPicker.custom');
  const dialogTitle = title ?? t('colorPicker.title');

  const closeAndReturnFocus = useCallback((returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) {
      requestAnimationFrame(() => triggerRef.current?.focus());
    }
  }, []);

  // Desktop popover positioning: stay strictly below or above the trigger (never covering it), constraining
  // maxHeight with internal scrolling when expanded spectrum exceeds available vertical space.
  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    const popover = popoverRef.current;
    if (!trigger || !popover) return;
    const rect = trigger.getBoundingClientRect();
    const popRect = popover.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const maxLeft = Math.max(VIEWPORT_MARGIN, vw - popRect.width - VIEWPORT_MARGIN);
    const left = Math.min(Math.max(VIEWPORT_MARGIN, rect.left), maxLeft);
    const spaceBelow = Math.max(0, vh - rect.bottom - VIEWPORT_MARGIN - POPOVER_GAP);
    const spaceAbove = Math.max(0, rect.top - VIEWPORT_MARGIN - POPOVER_GAP);
    const openBelow = spaceBelow >= popRect.height || spaceBelow >= spaceAbove;
    const maxHeight = Math.max(160, Math.floor(openBelow ? spaceBelow : spaceAbove));
    const clampedHeight = Math.min(popRect.height, maxHeight);
    const top = openBelow
      ? rect.bottom + POPOVER_GAP
      : Math.max(VIEWPORT_MARGIN, rect.top - clampedHeight - POPOVER_GAP);
    setCoords({ top: Math.round(top), left: Math.round(left), maxHeight });
    setPositioned(true);
  }, []);

  useLayoutEffect(() => {
    if (!open || !fromTablet) {
      setPositioned(false);
      return;
    }
    updatePosition();
    const onResizeOrScroll = () => updatePosition();
    window.addEventListener('resize', onResizeOrScroll, { passive: true });
    window.addEventListener('scroll', onResizeOrScroll, { capture: true, passive: true });
    return () => {
      window.removeEventListener('resize', onResizeOrScroll);
      window.removeEventListener('scroll', onResizeOrScroll, { capture: true });
    };
  }, [open, fromTablet, updatePosition]);

  // Close desktop popover on Escape or outside pointerdown (swallowing touch click-through).
  useEffect(() => {
    if (!open || !fromTablet) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeAndReturnFocus(true);
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (popoverRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      suppressNextClick(e.pointerType);
      setOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown, { capture: true });
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown, { capture: true });
    };
  }, [open, fromTablet, closeAndReturnFocus]);

  // Move focus into the desktop popover when opened so keyboard navigation starts immediately.
  useEffect(() => {
    if (!open || !fromTablet) return;
    const frame = requestAnimationFrame(() => {
      const active = popoverRef.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]');
      const first = popoverRef.current?.querySelector<HTMLElement>('[role="radio"]');
      (active ?? first ?? popoverRef.current)?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [open, fromTablet]);

  const panel = (
    <ColorPickerPanel
      value={normalized}
      colorLabel={colorLabel}
      parentColor={parentColor}
      usedColors={usedColors}
      onChange={onChange}
      onClose={(returnFocus) => closeAndReturnFocus(returnFocus)}
      onLayoutChange={fromTablet ? updatePosition : undefined}
    />
  );

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        aria-labelledby={ariaLabelledBy}
        aria-label={ariaLabel}
        onClick={() => setOpen((prev) => !prev)}
        className={cn(
          'inline-flex h-9 tap:h-11 items-center gap-2 rounded-lg border border-border bg-surface px-2.5 text-sm font-medium text-fg transition-colors hover:bg-surface-hover hover:border-border-strong focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer',
          className,
        )}
      >
        <span
          aria-hidden="true"
          className="h-5 w-5 shrink-0 rounded-md ring-1 ring-inset ring-black/15 dark:ring-white/20"
          style={{ backgroundColor: normalized }}
        />
        <span className="font-mono text-xs tabular-nums uppercase text-fg">{normalized}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-fg-muted ml-0.5" aria-hidden="true" />
      </button>

      {open &&
        fromTablet &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label={dialogTitle}
            tabIndex={-1}
            style={{ top: coords.top, left: coords.left, maxHeight: coords.maxHeight }}
            className={cn(
              'fixed z-50 w-[21rem] max-w-[calc(100vw-1rem)] max-h-[calc(100vh-1rem)] overflow-y-auto rounded-xl border border-border-strong bg-surface p-3.5 text-fg shadow-xl focus:outline-none',
              !positioned && 'opacity-0',
            )}
          >
            {panel}
          </div>,
          document.body,
        )}

      {!fromTablet && (
        <BottomSheet open={open} onOpenChange={setOpen} title={dialogTitle} onlyBelow="tablet">
          {panel}
        </BottomSheet>
      )}
    </>
  );
}

interface ColorPickerPanelProps {
  value: string;
  colorLabel: string;
  parentColor?: string | null;
  usedColors?: readonly (string | null | undefined)[];
  onChange: (hex: string) => void;
  onClose: (returnFocus: boolean) => void;
  onLayoutChange?: () => void;
}

function ColorPickerPanel({
  value,
  colorLabel,
  parentColor,
  usedColors,
  onChange,
  onClose,
  onLayoutChange,
}: ColorPickerPanelProps) {
  const { t } = useTranslation();
  const hexInputId = useId();
  const hexErrorId = `${hexInputId}-err`;
  const swatchRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [hexText, setHexText] = useState(value.toUpperCase());
  const [spectrumOpen, setSpectrumOpen] = useState(false);
  const [hsv, setHsv] = useState<HsvColor>(() => hexToHsv(value));

  // Sync hex field and HSV state whenever `value` updates from outside or from a swatch pick.
  useEffect(() => {
    setHexText(value.toUpperCase());
    setHsv((prev) => (hsvToHex(prev.h, prev.s, prev.v) === value ? prev : hexToHsv(value)));
  }, [value]);

  // Recalculate desktop popover position when the spectrum expands or collapses.
  useLayoutEffect(() => {
    onLayoutChange?.();
  }, [spectrumOpen, onLayoutChange]);

  const parsedHex = normalizeHex(hexText);
  const hexInvalid = hexText.trim().length > 0 && parsedHex === null;
  const normalizedParent = parentColor ? normalizeHex(parentColor) : null;
  const showHelpers = Boolean(normalizedParent || usedColors !== undefined);

  const pickAndClose = (hex: string) => {
    onChange(hex);
    onClose(true);
  };

  const applyHex = () => {
    if (!parsedHex) return;
    onChange(parsedHex);
    onClose(true);
  };

  const handleHsvChange = (next: HsvColor) => {
    setHsv(next);
    const hex = hsvToHex(next.h, next.s, next.v);
    setHexText(hex.toUpperCase());
    onChange(hex);
  };

  const handleSwatchKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const cols = matchesMedia(`${FROM_TABLET} and (pointer: fine)`) ? 8 : 4;
    let next = index;
    if (e.key === 'ArrowRight') next = (index + 1) % COLOR_PALETTE.length;
    else if (e.key === 'ArrowLeft') next = (index - 1 + COLOR_PALETTE.length) % COLOR_PALETTE.length;
    else if (e.key === 'ArrowDown') next = (index + cols) % COLOR_PALETTE.length;
    else if (e.key === 'ArrowUp') next = (index - cols + COLOR_PALETTE.length) % COLOR_PALETTE.length;
    else return;
    e.preventDefault();
    swatchRefs.current[next]?.focus();
  };

  return (
    <div className="space-y-3.5">
      {/* Live preview header: swatch + localized colour name + uppercase hex */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            aria-hidden="true"
            className="h-5 w-5 shrink-0 rounded-full ring-1 ring-inset ring-black/15 dark:ring-white/20"
            style={{ backgroundColor: value }}
          />
          <span className="text-sm font-medium text-fg truncate">{colorLabel}</span>
        </div>
        <span className="font-mono text-xs tabular-nums uppercase text-fg-muted shrink-0">{value}</span>
      </div>

      {/* 16 curated Folio/PP colours: 4x4 (48 px) on phones & coarse touch, 8x2 (32 px) on desktop mouse */}
      <div
        role="radiogroup"
        aria-label={t('colorPicker.palette')}
        className="grid grid-cols-4 md:grid-cols-8 tap:grid-cols-4 gap-3 md:gap-1.5 tap:gap-3 justify-items-center"
      >
        {COLOR_PALETTE.map((swatch, index) => {
          const selected = swatch.hex === value;
          const name = t(`colorPicker.colors.${swatch.key}`);
          return (
            <button
              key={swatch.key}
              ref={(el) => {
                swatchRefs.current[index] = el;
              }}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={`${name} (${swatch.hex.toUpperCase()})`}
              title={name}
              onClick={() => pickAndClose(swatch.hex)}
              onKeyDown={(e) => handleSwatchKeyDown(e, index)}
              style={{ backgroundColor: swatch.hex }}
              className={cn(
                'flex h-12 w-12 md:h-8 md:w-8 tap:h-12 tap:w-12 items-center justify-center rounded-full cursor-pointer transition-transform active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface',
                selected
                  ? 'ring-2 ring-fg ring-offset-2 ring-offset-surface'
                  : 'ring-1 ring-inset ring-black/15 dark:ring-white/15 hover:scale-105',
              )}
            >
              {selected && (
                <Check
                  className="h-5 w-5 md:h-4 md:w-4 tap:h-5 tap:w-5 stroke-[2.5]"
                  style={{ color: contrastInkFor(swatch.hex) }}
                  aria-hidden="true"
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Validated monospace hex field */}
      <div className="space-y-1.5 pt-2.5 border-t border-border">
        <label htmlFor={hexInputId} className="block text-xs font-medium text-fg-muted">
          {t('colorPicker.hexLabel')}
        </label>
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 rounded-full ring-1 ring-inset ring-black/15 dark:ring-white/20"
              style={{ backgroundColor: parsedHex ?? value }}
            />
            <Input
              id={hexInputId}
              value={hexText}
              maxLength={7}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={hexInvalid || undefined}
              aria-describedby={hexInvalid ? hexErrorId : undefined}
              placeholder="#818CF8"
              onChange={(e) => {
                const next = e.target.value;
                setHexText(next);
                const parsed = normalizeHex(next);
                if (parsed) onChange(parsed);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  applyHex();
                }
              }}
              className="pl-8 font-mono text-xs tap:text-base uppercase tabular-nums"
            />
          </div>
          <Button type="button" size="sm" variant="default" disabled={!parsedHex} onClick={applyHex}>
            {t('colorPicker.apply')}
          </Button>
        </div>
        {hexInvalid && (
          <p id={hexErrorId} role="alert" className="text-xs text-negative">
            {t('colorPicker.hexInvalid')}
          </p>
        )}
      </div>

      {/* Expandable custom 2D spectrum + hue slider (pure React/CSS, no native colour input) */}
      <div className="space-y-2.5">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          aria-expanded={spectrumOpen}
          onClick={() => setSpectrumOpen((prev) => !prev)}
          className="w-full justify-between"
        >
          <span className="inline-flex items-center gap-1.5">
            <SlidersHorizontal className="h-3.5 w-3.5 text-fg-muted" aria-hidden="true" />
            {t('colorPicker.spectrum')}
          </span>
          <ChevronDown
            className={cn('h-3.5 w-3.5 text-fg-muted transition-transform', spectrumOpen && 'rotate-180')}
            aria-hidden="true"
          />
        </Button>

        {spectrumOpen && <SpectrumControls hsv={hsv} onChange={handleHsvChange} />}
      </div>

      {/* Optional contextual helpers (strictly secondary buttons, never purple) */}
      {showHelpers && (
        <div className="flex items-center gap-2 pt-2.5 border-t border-border">
          {normalizedParent && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="flex-1"
              onClick={() => pickAndClose(normalizedParent)}
            >
              <CornerLeftUp className="h-3.5 w-3.5 text-fg-muted shrink-0" aria-hidden="true" />
              <span className="truncate">{t('colorPicker.inheritParent')}</span>
              <span
                aria-hidden="true"
                className="h-3 w-3 rounded-full shrink-0 ring-1 ring-inset ring-black/15 dark:ring-white/20"
                style={{ backgroundColor: normalizedParent }}
              />
            </Button>
          )}
          {usedColors !== undefined && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="flex-1"
              onClick={() => pickAndClose(pickAutoColor(usedColors, value))}
            >
              <Sparkles className="h-3.5 w-3.5 text-fg-muted shrink-0" aria-hidden="true" />
              <span className="truncate">{t('colorPicker.autoColor')}</span>
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/** Lightweight custom 2D saturation/brightness square + hue slider built with pointer events. */
function SpectrumControls({ hsv, onChange }: { hsv: HsvColor; onChange: (next: HsvColor) => void }) {
  const { t } = useTranslation();
  const svRef = useRef<HTMLDivElement>(null);
  const hueRef = useRef<HTMLDivElement>(null);

  const clampPct = (n: number) => Math.min(100, Math.max(0, n));

  const updateSvFromPointer = (clientX: number, clientY: number) => {
    const el = svRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const s = clampPct(((clientX - rect.left) / rect.width) * 100);
    const v = clampPct((1 - (clientY - rect.top) / rect.height) * 100);
    onChange({ h: hsv.h, s, v });
  };

  const updateHueFromPointer = (clientX: number) => {
    const el = hueRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const h = Math.min(360, Math.max(0, ((clientX - rect.left) / rect.width) * 360));
    onChange({ h, s: hsv.s, v: hsv.v });
  };

  const startDrag = (
    e: ReactPointerEvent<HTMLDivElement>,
    update: (clientX: number, clientY: number) => void,
  ) => {
    e.preventDefault();
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    update(e.clientX, e.clientY);
    const move = (ev: PointerEvent) => update(ev.clientX, ev.clientY);
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  };

  const handleSvKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 10 : 2;
    if (e.key === 'ArrowLeft') onChange({ ...hsv, s: clampPct(hsv.s - step) });
    else if (e.key === 'ArrowRight') onChange({ ...hsv, s: clampPct(hsv.s + step) });
    else if (e.key === 'ArrowUp') onChange({ ...hsv, v: clampPct(hsv.v + step) });
    else if (e.key === 'ArrowDown') onChange({ ...hsv, v: clampPct(hsv.v - step) });
    else return;
    e.preventDefault();
  };

  const handleHueKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 20 : 5;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') onChange({ ...hsv, h: (hsv.h - step + 360) % 360 });
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') onChange({ ...hsv, h: (hsv.h + step) % 360 });
    else return;
    e.preventDefault();
  };

  const hueColor = hsvToHex(hsv.h, 100, 100);
  const currentHex = hsvToHex(hsv.h, hsv.s, hsv.v);

  return (
    <div className="space-y-3">
      <div
        ref={svRef}
        role="slider"
        tabIndex={0}
        aria-label={t('colorPicker.saturationBrightness')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(hsv.s)}
        aria-valuetext={`${Math.round(hsv.s)}% / ${Math.round(hsv.v)}%`}
        onPointerDown={(e) => startDrag(e, updateSvFromPointer)}
        onKeyDown={handleSvKeyDown}
        style={{
          backgroundColor: hueColor,
          backgroundImage:
            'linear-gradient(to top, #000000, transparent), linear-gradient(to right, #ffffff, transparent)',
        }}
        className="relative h-36 w-full rounded-lg ring-1 ring-inset ring-black/15 dark:ring-white/15 cursor-crosshair select-none touch-none focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <span
          aria-hidden="true"
          style={{ left: `${hsv.s}%`, top: `${100 - hsv.v}%`, backgroundColor: currentHex }}
          className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.45)]"
        />
      </div>

      <div
        ref={hueRef}
        role="slider"
        tabIndex={0}
        aria-label={t('colorPicker.hue')}
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={Math.round(hsv.h)}
        onPointerDown={(e) => startDrag(e, (x) => updateHueFromPointer(x))}
        onKeyDown={handleHueKeyDown}
        style={{
          backgroundImage:
            'linear-gradient(to right, #ff0000 0%, #ffff00 17%, #00ff00 33%, #00ffff 50%, #0000ff 67%, #ff00ff 83%, #ff0000 100%)',
        }}
        className="relative h-3.5 tap:h-5 w-full rounded-full ring-1 ring-inset ring-black/15 dark:ring-white/15 cursor-pointer select-none touch-none tap:after:absolute tap:after:inset-x-0 tap:after:-inset-y-3 tap:after:content-[''] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <span
          aria-hidden="true"
          style={{ left: `${(hsv.h / 360) * 100}%`, backgroundColor: hueColor }}
          className="pointer-events-none absolute top-1/2 h-4 w-4 tap:h-5 tap:w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.45)]"
        />
      </div>
    </div>
  );
}
