import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Switch } from '@/components/ui/Switch';
import { DEFAULT_IMPORT_OPTIONS, type ImportOptions } from '@/lib/importTarget';

const OPTIONS = ['convertToDelivery', 'removeDividends', 'importNotes'] as const;

/** PP's options for a whole import. Folded unless one was changed, so nothing unusual happens unseen. */
export function ImportOptionFields({ value, onChange }: { value: ImportOptions; onChange: (value: ImportOptions) => void }) {
  const { t } = useTranslation();
  // Only how it starts: switching the last one back must not close it.
  const [open] = useState(() => OPTIONS.some((key) => value[key] !== DEFAULT_IMPORT_OPTIONS[key]));
  return (
    <details className="group" open={open}>
      <summary className="inline-flex min-h-11 cursor-pointer select-none list-none items-center gap-1 text-xs font-medium text-accent hover:underline md:min-h-0 [&::-webkit-details-marker]:hidden">
        <ChevronRight className="h-4 w-4 transition-transform group-open:rotate-90" aria-hidden="true" />
        {t('import.options')}
      </summary>
      <div className="mt-1 flex flex-col items-stretch md:mt-2">
        {OPTIONS.map((key) => (
          <Switch
            key={key}
            checked={value[key]}
            onCheckedChange={(on) => onChange({ ...value, [key]: on })}
            label={t(`import.option.${key}`)}
            className="justify-between text-left"
          />
        ))}
      </div>
    </details>
  );
}
