import { useTranslation } from 'react-i18next';
import { BottomSheet } from '@/components/ui/Dialog';
import { ChoiceList } from '@/components/ui/ChoiceList';
import { usePortfolio } from '@/hooks/usePortfolioContext';

/** The theme choice of the settings, opened from the ⋯ menu; applies at once. */
export function ThemeSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t } = useTranslation();
  const { themeChoice, setThemeChoice } = usePortfolio();
  return (
    <BottomSheet open={open} onOpenChange={onOpenChange} title={t('controls.theme')}>
      <ChoiceList
        label={t('controls.theme')}
        hideLabel
        value={themeChoice}
        onValueChange={setThemeChoice}
        options={[
          { value: 'system', label: t('settings.themeSystem'), description: t('settings.themeSystemHint') },
          { value: 'light', label: t('settings.themeLight') },
          { value: 'dark', label: t('settings.themeDark') },
        ]}
      />
    </BottomSheet>
  );
}
