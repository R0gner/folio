import { useState } from 'react';
import { Info } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { BottomSheet } from '@/components/ui/Dialog';
import { cn } from '@/lib/cn';
import { figureNameKey, type FigureId } from '@/lib/figures';

const PARTS = ['what', 'how', 'example'] as const;

interface FigureInfoProps {
  /** What stands at this place, in the order it is shown. */
  figures: readonly FigureId[];
  /** Figures of single securities: PP leaves taxes out of their TTWROR and IRR. */
  ofSecurity?: boolean;
  /** One more sentence that holds at this place only. */
  note?: string;
  /** `start`: the touch area reaches to the left only, for a place with another control on the right. */
  hitArea?: 'around' | 'start';
  className?: string;
}

/**
 * Small info button beside a figure or the heading of a list; its sheet says what the figures mean and how they
 * are worked out. Never in a row of a list, and nothing where that already stands next to the figure.
 */
export function FigureInfo({ figures, ofSecurity = false, note, hitArea = 'around', className }: FigureInfoProps) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  if (figures.length === 0) return null;
  const names = figures.map((id) => t(figureNameKey(id)));
  const single = figures.length === 1;
  const label = t('figures.explain', { names: names.join(', ') });
  const withoutTaxes = ofSecurity && figures.some((id) => id === 'ttwror' || id === 'irr');
  return (
    <BottomSheet
      open={open}
      onOpenChange={setOpen}
      title={single ? names[0] : t('figures.title')}
      trigger={
        <button
          type="button"
          aria-label={label}
          title={label}
          className={cn(
            'relative inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-full text-fg-subtle transition-colors hover:text-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
            // 44 px to touch around the 16 px icon.
            'after:absolute after:-inset-1.5 after:content-[""] tap:after:-top-3 tap:after:-bottom-4',
            hitArea === 'start' ? 'tap:after:-left-7 tap:after:right-0' : 'tap:after:-inset-x-3.5',
            className,
          )}
        >
          <Info className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      }
    >
      <div className="space-y-4 text-sm leading-relaxed text-fg">
        {figures.map((id, i) => (
          <section key={id} className="space-y-1.5">
            {!single && <h3 className="font-semibold">{names[i]}</h3>}
            {PARTS.filter((part) => i18n.exists(`figures.${id}.${part}`)).map((part) => (
              <p key={part} className={part === 'example' ? 'text-fg-muted' : undefined}>
                {t(`figures.${id}.${part}`)}
              </p>
            ))}
          </section>
        ))}
        {withoutTaxes && <p>{t('figures.withoutTaxes')}</p>}
        {note && <p>{note}</p>}
      </div>
    </BottomSheet>
  );
}
