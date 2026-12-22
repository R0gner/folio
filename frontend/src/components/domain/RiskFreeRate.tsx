import { useId, useState } from 'react';
import { Pencil } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { BottomSheet } from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { MutationError } from '@/components/ui/QueryState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useCanWrite, useDataChangesMutation } from '@/hooks/useQueries';
import { formatNumberInput, parseNumber } from '@/lib/numberInput';

/** Pencil that opens the risk-free rate of the file (`rate` as a ratio); nothing without write access. */
export function RiskFreeRateButton({ rate }: { rate: number | null }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const canWrite = useCanWrite();
  const mutation = useDataChangesMutation();
  const formId = useId();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  if (!canWrite) return null;

  const percent = parseNumber(text, locale);
  const valid = percent !== null && percent > -100 && percent <= 100;
  const onOpenChange = (next: boolean) => {
    if (mutation.isPending) return;
    mutation.reset();
    if (next) setText(formatNumberInput((rate ?? 0) * 100, locale));
    setOpen(next);
  };

  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title={t('performance.riskFreeRate.title')}
      trigger={
        <Button
          variant="ghost"
          size="iconSm"
          className="-my-2 tap:-my-3.5"
          aria-label={t('performance.riskFreeRate.edit')}
          title={t('performance.riskFreeRate.edit')}
        >
          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      }
      footer={
        <>
          <Button variant="secondary" disabled={mutation.isPending} onClick={() => onOpenChange(false)}>
            {t('import.cancel')}
          </Button>
          <Button type="submit" form={formId} disabled={!valid} busy={mutation.isPending}>
            {t('watchlists.save')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={(e) => {
          e.preventDefault();
          if (!valid) return;
          mutation.mutate([{ op: 'file.update', input: { riskFreeRate: percent / 100 } }], { onSuccess: () => setOpen(false) });
        }}
      >
        <FormField
          label={t('performance.riskFreeRate.label')}
          hint={t('performance.riskFreeRate.hint')}
          error={text.trim() && !valid ? t('performance.riskFreeRate.invalid') : undefined}
        >
          {(field) => <Input {...field} autoFocus inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} />}
        </FormField>
      </form>
      <MutationError mutation={mutation} />
    </BottomSheet>
  );
}
