import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { FeedSetting, FeedTestResult } from '@/api/types';
import { FieldRow } from '@/components/maintenance/MaskLayout';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Notice } from '@/components/ui/Notice';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { settingLabel, type FeedProperties } from '@/lib/feedSettings';
import { formatDate, formatPrice } from '@/lib/format';

const DEFAULT = '__default';

/** URL and settings of one quote source; nothing when the feed needs neither. */
export function FeedSettingsFields({
  title,
  url,
  onUrl,
  settings,
  values,
  onChange,
}: {
  /** Which source this is, when the closing prices and the latest quote have one each. */
  title?: string;
  /** Undefined for a feed that takes no URL. */
  url: string | undefined;
  onUrl: (value: string) => void;
  settings: readonly FeedSetting[];
  values: FeedProperties;
  onChange: (name: string, value: string) => void;
}) {
  const { t } = useTranslation();
  // Only how it starts: clearing the last value must not close it.
  const [open] = useState(() => settings.some((s) => !s.required && values[s.name]));
  if (url === undefined && settings.length === 0) return null;
  // Behind a disclosure only when there is something more important to fill in first.
  const main = settings.filter((s) => s.required);
  const more = settings.filter((s) => !s.required);
  const folded = main.length > 0;
  const field = (s: FeedSetting) => <SettingField key={s.name} setting={s} value={values[s.name] ?? ''} onChange={(v) => onChange(s.name, v)} />;
  return (
    <fieldset className="space-y-4">
      {title && <legend className="mb-3 text-sm font-medium text-fg">{title}</legend>}
      {url !== undefined && (
        <FormField label={t('data.securities.feedUrl')} hint={t('feedSettings.urlHint')}>
          {(f) => <Input {...f} type="url" autoComplete="off" value={url} onChange={(e) => onUrl(e.target.value)} />}
        </FormField>
      )}
      {main.length > 0 && <FieldRow>{main.map(field)}</FieldRow>}
      {more.length > 0 &&
        (folded ? (
          <details className="group" open={open}>
            <summary className="inline-flex min-h-11 cursor-pointer select-none list-none items-center gap-1 text-sm text-accent hover:underline md:min-h-0 [&::-webkit-details-marker]:hidden">
              <ChevronRight className="h-4 w-4 transition-transform group-open:rotate-90" aria-hidden="true" />
              {t('feedSettings.more')}
            </summary>
            <div className="mt-3">
              <FieldRow>{more.map(field)}</FieldRow>
            </div>
          </details>
        ) : (
          <FieldRow>{more.map(field)}</FieldRow>
        ))}
    </fieldset>
  );
}

function SettingField({ setting, value, onChange }: { setting: FeedSetting; value: string; onChange: (value: string) => void }) {
  const { t } = useTranslation();
  const name = settingLabel(setting);
  return (
    <FormField label={t(`feedSettings.label.${name}`)} hint={t(`feedSettings.hint.${name}`, { defaultValue: '' }) || undefined}>
      {(f) =>
        setting.options.length > 0 ? (
          <Select value={value || DEFAULT} onValueChange={(next) => onChange(next === DEFAULT ? '' : next)}>
            <SelectTrigger {...f} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={DEFAULT}>{t('feedSettings.default')}</SelectItem>
              {setting.options.map((o) => (
                <SelectItem key={o} value={o}>
                  {t(`feedSettings.option.${o}`, { defaultValue: o })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <Input {...f} autoComplete="off" autoCapitalize="none" spellCheck={false} value={value} onChange={(e) => onChange(e.target.value)} />
        )
      }
    </FormField>
  );
}

/** What the test download found, for the closing prices and for a separate source of the latest quote. */
export function FeedTestNotices({ result, currency }: { result: FeedTestResult; currency: string | null }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const { latest } = result;
  return (
    <>
      {result.feed !== 'MANUAL' &&
        (result.errors.length > 0 || result.priceCount === 0 ? (
          <NothingFound text={t('data.securities.testNone')} errors={result.errors} />
        ) : (
          <Notice tone="success">
            {t('data.securities.testResult', {
              count: result.priceCount,
              from: formatDate(result.firstDate, locale),
              to: formatDate(result.lastDate, locale),
              last: formatPrice(result.lastPrices.at(-1)?.close, currency, locale),
            })}
          </Notice>
        ))}
      {latest &&
        (latest.price ? (
          <Notice tone="success">
            {t('feedSettings.testLatest', { price: formatPrice(latest.price.close, currency, locale), date: formatDate(latest.price.date, locale) })}
          </Notice>
        ) : (
          <NothingFound text={t('feedSettings.testLatestNone')} errors={latest.errors} />
        ))}
    </>
  );
}

function NothingFound({ text, errors }: { text: string; errors: readonly string[] }) {
  return (
    <Notice tone="warning">
      <p>{text}</p>
      {errors.map((e) => (
        <p key={e} className="break-words">
          {e}
        </p>
      ))}
    </Notice>
  );
}
