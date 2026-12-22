import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { areAmountsHidden } from '@/lib/format';
import { formatNumberInput } from '@/lib/numberInput';
import { amountToInvest } from '@/lib/rebalancing';

/** Money to spread over the buys and sells on top, or to take out of them. Applies on Enter or when the field is left. */
export function AmountToInvest({ value, currency, onChange }: { value: number; currency: string; onChange: (value: number) => void }) {
  const { t } = useTranslation();
  const { language, locale } = usePortfolio();
  const [text, setText] = useState(() => (value === 0 ? '' : formatNumberInput(Math.abs(value), language, 2)));
  const [withdraw, setWithdraw] = useState(value < 0);
  const [invalid, setInvalid] = useState(false);
  const hidden = value !== 0 && areAmountsHidden(locale);

  const apply = (direction: boolean) => {
    const amount = amountToInvest(text, direction, language);
    setInvalid(amount === null);
    setWithdraw(amount ? amount < 0 : direction);
    if (amount === null) return;
    setText(amount === 0 ? '' : formatNumberInput(Math.abs(amount), language, 2));
    onChange(amount);
  };

  return (
    <form
      className="max-w-md"
      onSubmit={(e) => {
        e.preventDefault();
        apply(withdraw);
      }}
    >
      <FormField
        label={t('taxonomies.rebalancing.amountToInvest', { currency })}
        hint={t(hidden ? 'attributes.hiddenHint' : 'taxonomies.rebalancing.amountToInvestHint')}
        error={invalid ? t('data.numberProblems.notANumber') : null}
      >
        {(field) => (
          <div className="flex items-center gap-2">
            <SegmentedControl
              value={withdraw ? 'withdraw' : 'invest'}
              onValueChange={(next) => apply(next === 'withdraw')}
              ariaLabel={t('taxonomies.rebalancing.direction')}
              options={(['invest', 'withdraw'] as const).map((v) => ({ value: v, label: t(`taxonomies.rebalancing.${v}`) }))}
            />
            <Input
              {...field}
              inputMode="decimal"
              enterKeyHint="done"
              autoComplete="off"
              placeholder="0"
              value={hidden ? '•••' : text}
              disabled={hidden}
              onChange={(e) => setText(e.target.value)}
              onBlur={() => apply(withdraw)}
              className="min-w-0 flex-1 tabular-nums text-right"
            />
          </div>
        )}
      </FormField>
    </form>
  );
}
