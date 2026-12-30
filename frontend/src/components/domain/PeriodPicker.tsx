import { useState } from 'react';
import { CalendarRange, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ReportingPeriod } from '@/api/types';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { BottomSheet } from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { OptionList, OptionRow } from '@/components/ui/OptionList';
import { MutationError } from '@/components/ui/QueryState';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useReportingPeriodMutation, useWriteLockReason } from '@/hooks/useQueries';
import { cn } from '@/lib/cn';
import { isIsoDate } from '@/lib/dates';
import { parseWholeNumber } from '@/lib/numberInput';
import {
  MAX_PERIOD_DAYS,
  MAX_PERIOD_YEARS,
  PERIOD_FORM_TYPES,
  periodCode,
  periodLabel,
  periodShortLabel,
  type PeriodDraft,
  type PeriodFormType,
} from '@/lib/reportingPeriods';

function isPeriod(value: unknown): value is ReportingPeriod {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v.code === 'string' && isIsoDate(v.from) && isIsoDate(v.to);
}

function emptyDraft(): PeriodDraft {
  return { type: 'LAST_YEARS_MONTHS', years: 1, months: 0, days: 30, year: new Date().getFullYear() - 1, from: '', to: '' };
}

/**
 * Last pill of the timeframe bar: picks one of the file's custom reporting periods (the list PP desktop
 * keeps in the file) and adds or removes periods there.
 */
export function PeriodPicker({
  pillClassName,
  pillClass,
  inactive = false,
}: {
  pillClassName: string;
  /** Look of the trigger by state; replaces the pill variants when given (timeframe bar styles). */
  pillClass?: (active: boolean) => string;
  /** The bar shows something else than the chosen period (day view). */
  inactive?: boolean;
}) {
  const { t } = useTranslation();
  const { timeframe, setTimeframe, reportingPeriods, locale } = usePortfolio();
  const mutation = useReportingPeriodMutation();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<'list' | 'edit' | 'form'>('list');
  const [draft, setDraft] = useState<PeriodDraft>(emptyDraft);

  const writeLock = useWriteLockReason();
  const activeCode = inactive || typeof timeframe === 'string' ? null : timeframe.code;
  const active = activeCode ? reportingPeriods.find((p) => p.code === activeCode) : undefined;
  const code = periodCode(draft);

  const openSheet = (next: boolean) => {
    setOpen(next);
    if (next) {
      setView('list');
      mutation.reset();
    }
  };

  const choose = (p: ReportingPeriod) => {
    setTimeframe({ code: p.code, from: p.from, to: p.to });
    setOpen(false);
  };

  const add = () => {
    if (!code) return;
    mutation.mutate([{ op: 'reportingPeriod.add', input: { code } }], {
      onSuccess: (res) => {
        const added = res.results[0]?.result;
        if (isPeriod(added)) choose(added);
        setDraft(emptyDraft());
      },
    });
  };

  // Asks first: an undo message would lie under this sheet, out of reach.
  const [removing, setRemoving] = useState<ReportingPeriod | null>(null);
  const [confirming, setConfirming] = useState(false);
  const removal = useReportingPeriodMutation();
  const remove = (p: ReportingPeriod) => {
    removal.mutate([{ op: 'reportingPeriod.remove', input: { code: p.code } }], {
      onSuccess: () => {
        setConfirming(false);
        if (p.code === activeCode) setTimeframe('MAX');
      },
    });
  };

  const set = <K extends keyof PeriodDraft>(key: K, value: PeriodDraft[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));
  /** Null for an empty field, so that it can be cleared before typing. */
  const num = (value: string, max: number) => {
    const parsed = parseWholeNumber(value);
    return parsed === null ? null : Math.min(max, Math.max(0, parsed));
  };

  const footer =
    view === 'form' ? (
      <>
        <Button variant="secondary" onClick={() => setView('list')}>
          {t('controls.back')}
        </Button>
        <Button onClick={add} disabled={!code} busy={mutation.isPending}>
          {t('periods.save')}
        </Button>
      </>
    ) : (
      <>
        {reportingPeriods.length > 0 && (
          <Button
            variant="secondary"
            disabled={Boolean(writeLock)}
            title={writeLock}
            onClick={() => setView(view === 'edit' ? 'list' : 'edit')}
          >
            {view === 'edit' ? t('periods.done') : t('periods.edit')}
          </Button>
        )}
        <Button
          disabled={Boolean(writeLock)}
          title={writeLock}
          onClick={() => {
            mutation.reset();
            setView('form');
          }}
        >
          {t('periods.add')}
        </Button>
      </>
    );

  return (
    <BottomSheet
      open={open}
      onOpenChange={openSheet}
      title={view === 'form' ? t('periods.add') : t('periods.title')}
      onBack={view === 'list' ? undefined : () => setView('list')}
      footer={footer}
      trigger={
        <Button
          variant={pillClass ? 'ghost' : active ? 'pillActive' : 'pill'}
          size="pill"
          aria-pressed={Boolean(active)}
          aria-label={active ? periodLabel(active, t, locale) : t('timeframes.custom')}
          title={active ? periodLabel(active, t, locale) : t('timeframes.custom')}
          className={cn(pillClassName, 'min-w-0', pillClass?.(Boolean(active)))}
        >
          {active ? (
            <span className="truncate">{periodShortLabel(active, t)}</span>
          ) : (
            <CalendarRange className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </Button>
      }
    >
      {view === 'form' ? (
        <div className="space-y-4 pt-1">
          <FormField label={t('periods.fields.type')}>
            {(field) => (
              <Select value={draft.type} onValueChange={(v) => set('type', v as PeriodFormType)}>
                <SelectTrigger {...field} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PERIOD_FORM_TYPES.map((type) => (
                    <SelectItem key={type} value={type} className="text-sm py-2">
                      {t(`periods.type.${type}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </FormField>
          {draft.type === 'LAST_YEARS_MONTHS' && (
            <div className="grid grid-cols-2 gap-3">
              <FormField label={t('periods.fields.years')}>
                {(field) => (
                  <Input {...field} type="number" inputMode="numeric" min={0} max={MAX_PERIOD_YEARS} value={draft.years ?? ''}
                    onChange={(e) => set('years', num(e.target.value, MAX_PERIOD_YEARS))} />
                )}
              </FormField>
              <FormField label={t('periods.fields.months')}>
                {(field) => (
                  <Input {...field} type="number" inputMode="numeric" min={0} max={11} value={draft.months ?? ''}
                    onChange={(e) => set('months', num(e.target.value, 11))} />
                )}
              </FormField>
            </div>
          )}
          {(draft.type === 'LAST_DAYS' || draft.type === 'LAST_TRADING_DAYS') && (
            <FormField label={t('periods.fields.days')}>
              {(field) => (
                <Input {...field} type="number" inputMode="numeric" min={1} max={MAX_PERIOD_DAYS} value={draft.days ?? ''}
                  onChange={(e) => set('days', num(e.target.value, MAX_PERIOD_DAYS))} />
              )}
            </FormField>
          )}
          {draft.type === 'YEAR' && (
            <FormField
              label={t('periods.fields.year')}
              // From the fourth digit on: nobody is told off while typing.
              error={(draft.year ?? 0) >= 1000 && !code ? t('periods.problems.year') : null}
            >
              {(field) => (
                <Input {...field} type="number" inputMode="numeric" value={draft.year ?? ''}
                  onChange={(e) => set('year', num(e.target.value, Infinity))} />
              )}
            </FormField>
          )}
          {(draft.type === 'SINCE' || draft.type === 'FROM_TO') && (
            <div className={cn(draft.type === 'FROM_TO' && 'grid grid-cols-2 gap-3')}>
              <FormField label={draft.type === 'SINCE' ? t('periods.fields.since') : t('periods.fields.from')}>
                {(field) => (
                  <Input {...field} type="date" value={draft.from} onChange={(e) => set('from', e.target.value)} />
                )}
              </FormField>
              {draft.type === 'FROM_TO' && (
                <FormField
                  label={t('periods.fields.to')}
                  error={draft.from && draft.to && !code ? t('periods.problems.order') : null}
                >
                  {(field) => (
                    <Input {...field} type="date" value={draft.to} onChange={(e) => set('to', e.target.value)} />
                  )}
                </FormField>
              )}
            </div>
          )}
          <MutationError mutation={mutation} />
        </div>
      ) : (
        <>
          {view === 'edit' ? (
            <ul className="-mx-5" aria-label={t('periods.title')}>
              {reportingPeriods.map((p) => {
                const label = periodLabel(p, t, locale);
                return (
                  <li
                    key={p.code}
                    className="flex items-center justify-between min-h-[52px] pl-5 pr-3 text-base text-fg"
                  >
                    {label}
                    <Button
                      variant="danger"
                      size="icon"
                      aria-label={t('periods.remove', { label })}
                      onClick={() => {
                        removal.reset();
                        setRemoving(p);
                        setConfirming(true);
                      }}
                    >
                      <Trash2 className="h-5 w-5" aria-hidden="true" />
                    </Button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <OptionList label={t('periods.title')}>
              {reportingPeriods.map((p) => (
                <OptionRow key={p.code} selected={p.code === activeCode} onSelect={() => choose(p)}>
                  {periodLabel(p, t, locale)}
                </OptionRow>
              ))}
            </OptionList>
          )}
          <ConfirmDialog
            open={confirming}
            onOpenChange={setConfirming}
            title={t('periods.removeTitle', { label: removing ? periodLabel(removing, t, locale) : '' })}
            description={t('periods.removeHint')}
            confirmLabel={t('periods.removeConfirm')}
            tone="danger"
            busy={removal.isPending}
            error={removal.error}
            onConfirm={() => {
              if (removing) remove(removing);
            }}
          />
        </>
      )}
    </BottomSheet>
  );
}
