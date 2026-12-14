import { Fragment } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { EllipsisVertical } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/cn';
import type { PageAction } from '@/lib/pageActions';

/** Up to this many page actions stand as buttons in the desktop top bar; more all go into the ⋯ menu. */
const INLINE_MAX = 2;
import { suppressNextClick } from '@/lib/suppressClick';

/**
 * A ⋯ menu of actions that lead into maintenance masks (edit, new booking, …); renders nothing without
 * actions. Desktop top bar: the page's actions (`usePageActions`); phones list those in the shell's ⋯
 * sheet instead. A section may carry its own menu with a `label` naming what it acts on.
 */
export function PageMenu({ actions, label, className }: { actions: readonly PageAction[]; label?: string; className?: string }) {
  const { t } = useTranslation();
  if (actions.length === 0) return null;
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={label ?? t('controls.pageActions')}
          title={label ?? t('controls.pageActions')}
          className={cn('h-11 w-11 md:h-9 md:w-9 text-fg-muted hover:text-fg', className)}
        >
          <EllipsisVertical className="h-4 w-4" />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          onPointerDownOutside={(e) => suppressNextClick(e.detail.originalEvent.pointerType)}
          className="z-50 min-w-44 max-w-[min(20rem,var(--radix-dropdown-menu-content-available-width))] rounded-xl border border-border-strong bg-surface p-1 text-fg shadow-lg"
        >
          {actions.map(({ id, label, icon: Icon, onSelect, group }, i) => (
            <Fragment key={id}>
              {i > 0 && group !== actions[i - 1]?.group && <DropdownMenu.Separator className="my-1 h-px bg-border" />}
              <DropdownMenu.Item
                data-action={id}
                onSelect={onSelect}
                className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-fg outline-none cursor-pointer select-none data-[highlighted]:bg-surface-hover"
              >
                {Icon && <Icon className="h-4 w-4 text-fg-muted" aria-hidden="true" />}
                <span className="truncate">{label}</span>
              </DropdownMenu.Item>
            </Fragment>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/**
 * The page's actions in the desktop top bar: up to two as buttons after a divider (Edit light accent, the
 * first New filled), more than two all in one ⋯ menu without a divider.
 */
export function PageActionBar({ actions }: { actions: readonly PageAction[] }) {
  if (actions.length === 0) return null;
  if (actions.length > INLINE_MAX) return <PageMenu actions={actions} className="-ml-1" />;
  const primary = actions.find((a) => a.id !== 'edit')?.id;
  return (
    <div className="flex items-center gap-2">
      <div className="h-4 w-px bg-border" aria-hidden="true" />
      {actions.map(({ id, label, icon: Icon, onSelect }) => (
        <Button
          key={id}
          data-action={id}
          size="sm"
          variant={id === 'edit' ? 'edit' : id === primary ? 'default' : 'secondary'}
          onClick={onSelect}
        >
          {Icon && <Icon className="h-3.5 w-3.5" aria-hidden="true" />}
          {label}
        </Button>
      ))}
    </div>
  );
}
