import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { FormField } from '@/components/ui/FormField';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';
import { useWatchlistsQuery } from '@/hooks/useQueries';

/** Select value for "no watchlist"; a watchlist's name is never blank. */
const NONE = ' ';

/** Puts a new security on one of the file's watchlists; not shown while the file has none. */
export function WatchlistField({ value, onChange }: { value: string | undefined; onChange: (name: string | undefined) => void }) {
  const { t } = useTranslation();
  const lists = useWatchlistsQuery().data?.watchlists;
  // Renamed or deleted since the link was made: what the field shows is what gets saved.
  const gone = Boolean(value && lists && !lists.some((w) => w.name === value));
  useEffect(() => {
    if (gone) onChange(undefined);
  }, [gone, onChange]);
  if (!lists?.length) return null;
  return (
    <FormField label={t('newSecurity.watchlist')}>
      {(field) => (
        <Select value={gone || !value ? NONE : value} onValueChange={(name) => onChange(name === NONE ? undefined : name)}>
          <SelectTrigger {...field} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>{t('newSecurity.noWatchlist')}</SelectItem>
            {lists.map((w) => (
              <SelectItem key={w.name} value={w.name}>
                {w.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </FormField>
  );
}
