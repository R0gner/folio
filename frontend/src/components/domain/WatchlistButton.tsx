import { useState } from 'react';
import { Star } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { BottomSheet } from '@/components/ui/Dialog';
import { MutationError } from '@/components/ui/QueryState';
import { Switch } from '@/components/ui/Switch';
import { useCanWrite, useWatchlistMutation, useWatchlistsQuery, useWriteLockReason } from '@/hooks/useQueries';
import { cn } from '@/lib/cn';

/**
 * Star on the security page: shows whether the security is on a watchlist and opens a sheet to
 * put it on or take it off each one. Watchlist rows themselves carry no remove button.
 */
export function WatchlistButton({ securityUuid }: { securityUuid: string }) {
  const { t } = useTranslation();
  const canWrite = useCanWrite();
  const writeLock = useWriteLockReason();
  const { data } = useWatchlistsQuery();
  const mutation = useWatchlistMutation();
  const [open, setOpen] = useState(false);

  const lists = data?.watchlists ?? [];
  const onAny = lists.some((w) => w.securities.some((s) => s.uuid === securityUuid));

  const toggle = (name: string, on: boolean) =>
    mutation.mutate([
      { op: 'watchlist.update', input: { name, ...(on ? { add: [securityUuid] } : { remove: [securityUuid] }) } },
    ]);
  const defaultName = t('watchlists.defaultName');

  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) mutation.reset();
      }}
      title={t('watchlists.title')}
      trigger={
        <Button
          variant="ghost"
          size="iconSm"
          disabled={!canWrite}
          aria-label={onAny ? t('watchlists.onList') : t('watchlists.putOnList')}
          title={writeLock ?? (onAny ? t('watchlists.onList') : t('watchlists.putOnList'))}
          className="-my-1 max-md:-my-2.5"
        >
          <Star className={cn('h-4 w-4', onAny && 'fill-warning text-warning')} />
        </Button>
      }
    >
      <div className="space-y-3">
        {lists.length === 0 ? (
          <Button
            className="w-full"
            busy={mutation.isPending}
            onClick={() =>
              mutation.mutate([{ op: 'watchlist.create', input: { name: defaultName, securityUuids: [securityUuid] } }])
            }
          >
            <Star className="h-4 w-4" aria-hidden="true" />
            {t('watchlists.createWith', { name: defaultName })}
          </Button>
        ) : (
          <ul className="divide-y divide-border">
            {lists.map((w) => {
              const listed = w.securities.some((s) => s.uuid === securityUuid);
              return (
                <li key={w.name}>
                  <Switch
                    label={w.name}
                    checked={listed}
                    disabled={mutation.isPending}
                    onCheckedChange={(on) => toggle(w.name, on)}
                    className="w-full justify-between min-h-[48px] text-sm text-fg"
                  />
                </li>
              );
            })}
          </ul>
        )}
        <MutationError mutation={mutation} />
      </div>
    </BottomSheet>
  );
}
