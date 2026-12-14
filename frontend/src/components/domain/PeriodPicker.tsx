import { useState } from 'react';
import { CalendarRange, Check, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ReportingPeriod } from '@/api/types';
import { Button } from '@/components/ui/Button';
import { BottomSheet } from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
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
}: {
  pillClassName: string;
  /** Look of the trigger by state; replaces the pill variants when given (timeframe bar styles). */
  pillClass?: (active: boolean) => string;
}) {
  const { t } = useTranslation();
  const { timeframe, setTimeframe, reportingPeriods, locale } = usePortfolio();
  const mutation = useReportingPeriodMutation();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<'list' | 'edit' | 'form'>('list');
  const [draft, setDraft] = useState<PeriodDraft>(emptyDraft);

  const writeLock = useWriteLockReason();
  const activeCode = typeof timeframe === 'string' ? null : timeframe.code;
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

  // The removed row shows a spinner until the file is saved and the list reloaded (about a second).
  const [removing, setRemoving] = useState<string | null>(null);
  const remove = (p: ReportingPeriod) => {
    setRemoving(p.code);
    mutation.mutate([{ op: 'reportingPeriod.remove', input: { code: p.code } }], {
      onSuccess: () => {
        if (p.code === activeCode) setTimeframe('MAX');
      },
      onSettled: () => setRemoving(null),
    });
  };

  const set = <K extends keyof PeriodDraft>(key: K, value: PeriodDraft[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));
  const num = (value: string) => Math.max(0, parseWholeNumber(value) ?? 0);

  const footer =
    view === 'form' ? (
      <>
        <Button variant="ghost" onClick={() => setView('list')}>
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
            variant="ghost"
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
      panel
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
                <SelectTrigger {...field} className="w-full h-11 text-sm">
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
                  <Input {...field} type="number" inputMode="numeric" min={0} max={MAX_PERIOD_YEARS} value={draft.years}
                    onChange={(e) => set('years', Math.min(MAX_PERIOD_YEARS, num(e.target.value)))} />
                )}
              </FormField>
              <FormField label={t('periods.fields.months')}>
                {(field) => (
                  <Input {...field} type="number" inputMode="numeric" min={0} max={11} value={draft.months}
                    onChange={(e) => set('months', Math.min(11, num(e.target.value)))} />
                )}
              </FormField>
            </div>
          )}
          {(draft.type === 'LAST_DAYS' || draft.type === 'LAST_TRADING_DAYS') && (
            <FormField label={t('periods.fields.days')}>
              {(field) => (
                <Input {...field} type="number" inputMode="numeric" min={1} max={MAX_PERIOD_DAYS} value={draft.days}
                  onChange={(e) => set('days', Math.min(MAX_PERIOD_DAYS, num(e.target.value)))} />
              )}
            </FormField>
          )}
          {draft.type === 'YEAR' && (
            <FormField label={t('periods.fields.year')}>
              {(field) => (
                <Input {...field} type="number" inputMode="numeric" value={draft.year}
                  onChange={(e) => set('year', num(e.target.value))} />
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
                <FormField label={t('periods.fields.to')}>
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
          <ul className="-mx-5" role={view === 'edit' ? undefined : 'listbox'} aria-label={t('periods.title')}>
            {reportingPeriods.map((p) => {
              const label = periodLabel(p, t, locale);
              const selected = p.code === activeCode;
              return (
                <li key={p.code}>
                  {view === 'edit' ? (
                    <div
                      className={cn(
                        'flex items-center justify-between min-h-[52px] pl-5 pr-3 text-base text-fg',
                        removing === p.code && 'opacity-60',
                      )}
                    >
                      {label}
                      <Button
                        variant="ghost"
                        size="icon"
                        busy={removing === p.code}
                        disabled={mutation.isPending && removing !== p.code}
                        aria-label={t('periods.remove', { label })}
                        onClick={() => remove(p)}
                        className="text-negative hover:text-negative"
                      >
                        <Trash2 className="h-5 w-5" aria-hidden="true" />
                      </Button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      role="option"
                      aria-selected={selected}
                      aria-label={label}
                      onClick={() => choose(p)}
                      className={cn(
                        'w-full flex items-center justify-between min-h-[52px] px-5 text-left text-base cursor-pointer focus:outline-none focus-visible:bg-surface-hover',
                        selected ? 'bg-accent/10 font-semibold text-fg' : 'text-fg hover:bg-surface-hover',
                      )}
                    >
                      {label}
                      {selected && <Check className="h-5 w-5 text-accent" aria-hidden="true" />}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          <MutationError mutation={mutation} />
        </>
      )}
    </BottomSheet>
  );
}
