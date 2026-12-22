import { useTranslation } from 'react-i18next';
import { Disclosure } from '@/components/ui/Disclosure';
import { Switch } from '@/components/ui/Switch';
import { DEFAULT_IMPORT_OPTIONS, type ImportOptions } from '@/lib/importTarget';

const OPTIONS = ['convertToDelivery', 'removeDividends', 'importNotes'] as const;

/** PP's options for a whole import. Folded unless one was changed, so nothing unusual happens unseen. */
export function ImportOptionFields({ value, onChange }: { value: ImportOptions; onChange: (value: ImportOptions) => void }) {
  const { t } = useTranslation();
  return (
    <Disclosure label={t('import.options')} defaultOpen={OPTIONS.some((key) => value[key] !== DEFAULT_IMPORT_OPTIONS[key])}>
      <div className="flex flex-col items-stretch">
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
    </Disclosure>
  );
}
