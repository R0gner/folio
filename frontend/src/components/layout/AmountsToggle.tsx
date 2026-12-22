import { Eye, EyeOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { cn } from '@/lib/cn';

/**
 * The eye in the top bar: hides or shows amounts and share counts everywhere (privacy mode). Always there
 * from lg; below, the ⋯ menu switches the mode on and the eye shows only while it is on.
 */
export function AmountsToggle({ className }: { className?: string }) {
  const { t } = useTranslation();
  const { amountsHidden, setAmountsHidden } = usePortfolio();
  const label = t(amountsHidden ? 'controls.showAmounts' : 'controls.hideAmounts');
  const Icon = amountsHidden ? EyeOff : Eye;
  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={() => setAmountsHidden(!amountsHidden)}
      aria-label={label}
      title={label}
      className={cn(
        'h-11 w-11 shrink-0 md:h-9 md:w-9',
        amountsHidden ? 'bg-accent/12 text-accent hover:bg-accent/20 hover:text-accent' : 'text-fg-muted hover:text-fg',
        className,
      )}
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
    </Button>
  );
}
