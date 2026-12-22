import { useTranslation } from 'react-i18next';
import type { ImportFileResult } from '@/api/types';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';
import { cn } from '@/lib/cn';
import { documentKey, targetGroups, targetOf, withAccount, type ImportTarget, type ImportTargets, type TargetGroup } from '@/lib/importTarget';

interface Named {
  uuid: string;
  name: string;
}

interface ImportTargetFieldsProps {
  files: readonly ImportFileResult[];
  targets: ImportTargets;
  portfolios: readonly Named[];
  accounts: readonly (Named & { currency: string })[];
  /** `null` removes the target. */
  onChange: (key: string, target: ImportTarget | null) => void;
}

/**
 * Where the recognized files go: a depot and one account per currency for every bank, and for a single file on
 * request. The names of banks and files only show when there is more than one target.
 */
export function ImportTargetFields({ files, targets, portfolios, accounts, onChange }: ImportTargetFieldsProps) {
  const { t } = useTranslation();
  const groups = targetGroups(files, targets);
  const nameOf = (group: TargetGroup) => (group.single ? group.files[0].filename : (group.bank ?? ''));
  return (
    <div className="space-y-3">
      {groups.map((group) => (
        <section
          key={group.key}
          aria-label={nameOf(group)}
          className={cn('min-w-0 space-y-3', groups.length > 1 && 'rounded-lg border border-border p-3')}
        >
          {groups.length > 1 && (
            <div className="flex items-center justify-between gap-2">
              <h3 className="min-w-0 break-words text-xs font-semibold text-fg">{nameOf(group)}</h3>
              {group.single && (
                <Button type="button" variant="ghost" size="sm" className="shrink-0" onClick={() => onChange(group.key, null)}>
                  {t('import.sharedTarget')}
                </Button>
              )}
            </div>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField label={t('import.targetDepot')}>
              {(field) => (
                <Select
                  value={group.portfolioUuid ?? ''}
                  disabled={portfolios.length === 0}
                  // Another depot starts with its own reference account.
                  onValueChange={(uuid) => onChange(group.key, { portfolioUuid: uuid, accountUuids: [] })}
                >
                  <SelectTrigger {...field} className="w-full">
                    <SelectValue placeholder={t('import.noActiveDepot')} />
                  </SelectTrigger>
                  <SelectContent>
                    {portfolios.map((p) => (
                      <SelectItem key={p.uuid} value={p.uuid}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </FormField>
            {group.accounts.map(({ currency, accountUuid }) => {
              const fitting = accounts.filter((a) => a.currency === currency);
              return (
                <FormField
                  key={currency}
                  label={group.accounts.length > 1 ? t('import.targetAccountIn', { currency }) : t('import.targetAccount')}
                  error={accountUuid === null ? t('import.noAccountIn', { currency }) : undefined}
                >
                  {(field) => (
                    <Select
                      value={accountUuid ?? ''}
                      disabled={fitting.length === 0}
                      onValueChange={(uuid) => onChange(group.key, withAccount(group, currency, uuid))}
                    >
                      <SelectTrigger {...field} className="w-full">
                        <SelectValue placeholder="—" />
                      </SelectTrigger>
                      <SelectContent>
                        {fitting.map((a) => (
                          <SelectItem key={a.uuid} value={a.uuid}>
                            {a.name} ({a.currency})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </FormField>
              );
            })}
          </div>
          {!group.single && group.files.length > 1 && (
            <Select value="" onValueChange={(id) => onChange(documentKey(id), targetOf(group))}>
              <SelectTrigger size="sm" aria-label={t('import.ownTarget')}>
                <SelectValue placeholder={t('import.ownTarget')} />
              </SelectTrigger>
              <SelectContent>
                {group.files.map((f) => (
                  <SelectItem key={f.document} value={f.document}>
                    {f.filename}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </section>
      ))}
    </div>
  );
}
