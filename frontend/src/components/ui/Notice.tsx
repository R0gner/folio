import type { ReactNode } from 'react';
import { CheckCircle2, Info, Sparkles, TriangleAlert, X, type LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/cn';

const TONES = {
  info: { icon: Info, className: 'border-border bg-surface-subtle text-fg-muted', iconClassName: 'text-accent' },
  success: { icon: CheckCircle2, className: 'border-positive/30 bg-positive/10 text-positive', iconClassName: '' },
  hint: { icon: Sparkles, className: 'border-accent/25 bg-accent/8 text-fg', iconClassName: 'text-accent' },
  /** A state PP reports as a problem in the data (e.g. a sale without enough shares). */
  warning: { icon: TriangleAlert, className: 'border-warning/30 bg-warning-bg text-fg', iconClassName: 'text-warning' },
} as const;

interface NoticeProps {
  tone?: keyof typeof TONES;
  /** Replaces the tone's icon. */
  icon?: LucideIcon;
  children: ReactNode;
  /** Shows a close button. */
  onDismiss?: () => void;
  /** Buttons under the text (e.g. "Reload" / "Save anyway" after a conflict). */
  actions?: ReactNode;
  className?: string;
}

/** Inline status line (read-only mode, "saved", tips, data problems). Errors use `ErrorBanner`/`QueryState` instead. */
export function Notice({ tone = 'info', icon, children, onDismiss, actions, className }: NoticeProps) {
  const { t } = useTranslation();
  const { icon: toneIcon, className: toneClass, iconClassName } = TONES[tone];
  const Icon = icon ?? toneIcon;
  return (
    <div
      role="status"
      className={cn('flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs', toneClass, className)}
    >
      <Icon className={cn('h-4 w-4 shrink-0 mt-px', iconClassName)} aria-hidden="true" />
      <div className="flex-1 min-w-0 leading-relaxed">
        {children}
        {actions && <div className="mt-2 flex flex-wrap gap-2">{actions}</div>}
      </div>
      {onDismiss && (
        // Centred on the first line of the text, at both button sizes, without making a one-line notice taller.
        <Button variant="ghost" size="iconSm" aria-label={t('common.close')} onClick={onDismiss} className="-my-1.5 tap:-my-3 shrink-0">
          <X className="h-3.5 w-3.5" />
        </Button>
      )}
    </div>
  );
}
