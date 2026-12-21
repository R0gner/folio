import { useState } from 'react';
import { CalendarDays, ChevronDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { IsoDate } from '@/api/types';
import { Button } from '@/components/ui/Button';
import { BottomSheet } from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Notice } from '@/components/ui/Notice';
import { OptionList, OptionRow } from '@/components/ui/OptionList';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { endOfLastMonth, endOfLastYear, isIsoDate, todayIsoDate } from '@/lib/dates';
import { formatDate } from '@/lib/format';

interface AsOfProps {
  /** Valuation day; `null` is today. */
  value: IsoDate | null;
  onChange: (value: IsoDate | null) => void;
}

/** "As of today" pill: shows a report as of the end of last month, the end of last year or any past day. */
export function AsOfPicker({ value, onChange }: AsOfProps) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState('');
  const today = todayIsoDate();
  const presets = [
    { date: endOfLastMonth(), label: t('asOf.lastMonth') },
    { date: endOfLastYear(), label: t('asOf.lastYear') },
  ];
  const future = isIsoDate(day) && day > today;

  const choose = (date: IsoDate | null) => {
    onChange(date === today ? null : date);
    setOpen(false);
  };

  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => {
        if (next) setDay(value ?? '');
        setOpen(next);
      }}
      title={t('asOf.title')}
      trigger={
        <Button variant={value ? 'pillActive' : 'secondary'} size="pill" className="self-start rounded-full md:self-auto">
          <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
          {value ? t('asOf.date', { date: formatDate(value, locale) }) : t('asOf.today')}
          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      }
    >
      <OptionList label={t('asOf.title')}>
        <OptionRow selected={value === null} onSelect={() => choose(null)} detail={formatDate(today, locale)}>
          {t('asOf.optionToday')}
        </OptionRow>
        {presets.map((preset) => (
          <OptionRow
            key={preset.label}
            selected={value === preset.date}
            onSelect={() => choose(preset.date)}
            detail={formatDate(preset.date, locale)}
          >
            {preset.label}
          </OptionRow>
        ))}
      </OptionList>
      <form
        className="mt-2 flex items-start gap-2 border-t border-border pt-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (isIsoDate(day) && !future) choose(day);
        }}
      >
        <div className="min-w-0 flex-1">
          <FormField label={t('asOf.other')} error={future ? t('asOf.future') : undefined}>
            {(field) => (
              <Input {...field} type="date" max={today} value={day} onChange={(e) => setDay(e.target.value)} />
            )}
          </FormField>
        </div>
        <Button type="submit" disabled={!isIsoDate(day) || future} className="mt-6">
          {t('asOf.show')}
        </Button>
      </form>
    </BottomSheet>
  );
}

/**
 * Says which past day the page shows and leads back to today. Sticks under the top bar while the page scrolls;
 * the page then sets `AS_OF_STICKY_TOP`, so its list header sticks below it.
 */
export function AsOfNotice({ value, onChange }: { value: IsoDate; onChange: AsOfProps['onChange'] }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  return (
    <div className="sticky top-12 md:top-14 z-20 bg-surface md:bg-bg">
      <Notice
        tone="hint"
        icon={CalendarDays}
        className="h-[45px] items-center py-0 max-md:rounded-none max-md:border-x-0 max-md:border-t-0"
      >
        <div className="flex items-center justify-between gap-3">
          <span className="truncate tabular-nums">{t('asOf.notice', { date: formatDate(value, locale) })}</span>
          <Button variant="secondary" size="pill" className="shrink-0" onClick={() => onChange(null)}>
            {t('asOf.backToToday')}
          </Button>
        </div>
      </Notice>
    </div>
  );
}

export const AS_OF_STICKY_TOP = 'max-md:[--folio-sticky-top:calc(3rem+45px)]';
