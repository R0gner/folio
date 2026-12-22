import { useTranslation } from 'react-i18next';
import type { AttributeTypeInfo } from '@/api/types';
import { FieldRow } from '@/components/maintenance/MaskLayout';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import type { AttributeDraft } from '@/hooks/useAttributeDraft';
import { LIMIT_OPERATORS, attributeValue, isNumberKind, splitLimit, type LimitOperator } from '@/lib/attributes';
import { cn } from '@/lib/cn';
import { areAmountsHidden } from '@/lib/format';

const NOT_SET = '__none';

/** One field per attribute the file defines for securities; an empty field removes the value. */
export function AttributeFields({ draft }: { draft: AttributeDraft }) {
  const { t } = useTranslation();
  if (draft.types.length === 0) return null;
  return (
    <fieldset className="border-t border-border pt-4">
      <legend className="sr-only">{t('attributes.title')}</legend>
      <p aria-hidden="true" className="mb-3 text-sm font-medium text-fg">
        {t('attributes.title')}
      </p>
      <FieldRow>
        {draft.types.map((type) => (
          <AttributeField key={type.id} type={type} text={draft.values[type.id] ?? ''} onChange={(text) => draft.set(type.id, text)} />
        ))}
      </FieldRow>
    </fieldset>
  );
}

function AttributeField({ type, text, onChange }: { type: AttributeTypeInfo; text: string; onChange: (text: string) => void }) {
  const { t } = useTranslation();
  const { language, locale } = usePortfolio();
  const { kind, name } = type;
  const isLimit = kind === 'LIMIT_PRICE';
  const limit = splitLimit(text);

  if (areAmountsHidden(locale) && text !== '' && (kind === 'AMOUNT' || kind === 'SHARES')) {
    return (
      <FormField label={name} hint={t('attributes.hiddenHint')}>
        {(f) => <Input {...f} value="•••" disabled className="text-right" />}
      </FormField>
    );
  }
  if (kind === 'BOOLEAN') {
    return (
      <FormField label={name}>
        {(f) => (
          <Select value={text || NOT_SET} onValueChange={(next) => onChange(next === NOT_SET ? '' : next)}>
            <SelectTrigger {...f} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NOT_SET}>{t('attributes.notSet')}</SelectItem>
              <SelectItem value="true">{t('activity.yes')}</SelectItem>
              <SelectItem value="false">{t('activity.no')}</SelectItem>
            </SelectContent>
          </Select>
        )}
      </FormField>
    );
  }
  const invalid = attributeValue(kind, text, language) === undefined;
  const numeric = isNumberKind(kind);
  // PP's own names often say it already: "Management Fee (percentage)".
  const percent = (kind === 'PERCENT' || kind === 'PERCENT_PLAIN') && !/%|percent|prozent/i.test(name);
  const label = percent ? t('attributes.inPercent', { name }) : name;
  return (
    <FormField
      label={label}
      hint={kind === 'LINK' ? t('attributes.linkHint') : undefined}
      error={invalid ? t(isLimit ? 'attributes.limitInvalid' : 'data.numberProblems.notANumber') : null}
    >
      {(f) => {
        const input = (
          <Input
            {...f}
            type={kind === 'DATE' ? 'date' : 'text'}
            inputMode={numeric ? 'decimal' : undefined}
            autoComplete="off"
            maxLength={numeric ? 40 : 2000}
            value={isLimit ? limit.price : text}
            onChange={(e) => onChange(isLimit ? `${limit.operator} ${e.target.value}` : e.target.value)}
            className={cn(numeric && 'tabular-nums text-right')}
          />
        );
        if (!isLimit) return input;
        return (
          <div className="flex gap-2">
            <Select value={limit.operator} onValueChange={(next) => onChange(`${next as LimitOperator} ${limit.price}`)}>
              <SelectTrigger aria-label={t('attributes.limitOperator', { name })} className="w-20 shrink-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LIMIT_OPERATORS.map((operator) => (
                  <SelectItem key={operator} value={operator}>
                    {operator.replace('>=', '≥').replace('<=', '≤')}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {input}
          </div>
        );
      }}
    </FormField>
  );
}
