import { useTranslation } from 'react-i18next';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { MAX_DASHBOARD_NAME } from '@/lib/dashboards';

export function DashboardNameField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const { t } = useTranslation();
  return (
    <FormField label={t('dashboards.name')} error={value.trim() ? null : t('dashboards.nameRequired')}>
      {(field) => (
        <Input {...field} value={value} maxLength={MAX_DASHBOARD_NAME} autoComplete="off" onChange={(e) => onChange(e.target.value)} />
      )}
    </FormField>
  );
}
