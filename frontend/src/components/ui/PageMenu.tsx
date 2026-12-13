import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { MoreHorizontal } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/cn';
import type { PageAction } from '@/lib/pageActions';
import { suppressNextClick } from '@/lib/suppressClick';

/**
 * The page's ⋯ menu in the top bar: the actions of the object a detail page shows (edit, new booking, …),
 * each leading into its data maintenance mask. Renders nothing without actions.
 */
export function PageMenu({ actions, className }: { actions: readonly PageAction[]; className?: string }) {
  const { t } = useTranslation();
  if (actions.length === 0) return null;
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('controls.pageActions')}
          title={t('controls.pageActions')}
          className={cn('h-11 w-11 md:h-9 md:w-9 text-fg-muted hover:text-fg', className)}
        >
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          onPointerDownOutside={(e) => suppressNextClick(e.detail.originalEvent.pointerType)}
          className="z-50 min-w-44 max-w-[min(20rem,var(--radix-dropdown-menu-content-available-width))] rounded-xl border border-border-strong bg-surface p-1 text-fg shadow-lg"
        >
          {actions.map(({ id, label, icon: Icon, onSelect }) => (
            <DropdownMenu.Item
              key={id}
              data-action={id}
              onSelect={onSelect}
              className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-fg outline-none cursor-pointer select-none data-[highlighted]:bg-surface-hover"
            >
              {Icon && <Icon className="h-4 w-4 text-fg-muted" aria-hidden="true" />}
              <span className="truncate">{label}</span>
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
