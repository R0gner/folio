import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FileCode2, KeyRound, Monitor, Moon, SlidersHorizontal, Sun } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageTabs, TabPanel } from '@/components/ui/PageTabs';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';
import { useScopeOptions } from '@/hooks/useScopeOptions';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { SETTINGS_TABS, type SettingsTab } from '@/lib/routes';
import { AccountingRulesSettings } from '@/components/domain/AccountingRulesSettings';
import { QuoteSourcesSettings } from '@/components/domain/QuoteSourcesSettings';

function isSettingsTab(value: string | null): value is SettingsTab {
  return SETTINGS_TABS.includes(value as SettingsTab);
}

/** App settings: appearance, default reporting currency, quote sources and accounting rules (`?tab=`). */
export function SettingsPage() {
  const { t } = useTranslation();
  const { selectedFileId } = usePortfolio();
  const [params, setParams] = useSearchParams();
  const raw = params.get('tab');
  const tab: SettingsTab = isSettingsTab(raw) ? raw : 'general';
  const setTab = (next: SettingsTab) =>
    setParams(next === 'general' ? {} : { tab: next }, { replace: true });

  return (
    <Page>
      <PageHeader
        title={t('settings.title')}
        tabs={
          <PageTabs
            value={tab}
            onValueChange={setTab}
            ariaLabel={t('settings.title')}
            tabs={[
              { value: 'general', label: t('settings.tabGeneral'), icon: SlidersHorizontal },
              { value: 'quote-sources', label: t('settings.tabQuoteSources'), icon: KeyRound },
              { value: 'rules', label: t('settings.tabRules'), icon: FileCode2 },
            ]}
          />
        }
      />
      <TabPanel index={SETTINGS_TABS.indexOf(tab)}>
        {tab === 'general' && <GeneralSettings />}
        {tab === 'quote-sources' && <QuoteSourcesSettings />}
        {tab === 'rules' && <AccountingRulesSettings key={selectedFileId} />}
      </TabPanel>
    </Page>
  );
}

function SettingRow({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 px-3.5 py-3 md:px-5 border-t border-border first:border-t-0">
      <div className="min-w-0">
        <div className="text-sm font-medium text-fg">{label}</div>
        {hint && <div className="text-xs text-fg-subtle mt-0.5">{hint}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function GeneralSettings() {
  const { t } = useTranslation();
  const { themeChoice, setThemeChoice, language, setLocale, currency, setCurrency, selectedFile } = usePortfolio();
  const { currencies } = useScopeOptions();
  const baseCurrency = selectedFile?.baseCurrency ?? 'EUR';

  return (
    <>
      <PageSection title={t('settings.appearance')}>
        <SettingRow label={t('controls.theme')}>
          <SegmentedControl
            value={themeChoice}
            onValueChange={setThemeChoice}
            ariaLabel={t('controls.theme')}
            options={[
              { value: 'system', label: t('settings.themeSystem'), icon: Monitor },
              { value: 'light', label: t('settings.themeLight'), icon: Sun },
              { value: 'dark', label: t('settings.themeDark'), icon: Moon },
            ]}
          />
        </SettingRow>
        <SettingRow label={t('controls.language')}>
          <SegmentedControl
            value={language}
            onValueChange={setLocale}
            ariaLabel={t('controls.language')}
            options={[
              // Endonyms: each language is named in itself, whatever the UI language.
              // eslint-disable-next-line no-restricted-syntax -- endonym
              { value: 'de', label: 'Deutsch' },
              // eslint-disable-next-line no-restricted-syntax -- endonym
              { value: 'en', label: 'English' },
            ]}
          />
        </SettingRow>
      </PageSection>

      <PageSection title={t('settings.reporting')} detached>
        <SettingRow label={t('controls.currency')} hint={t('settings.currencyHint', { base: baseCurrency })}>
          <Select value={currency} onValueChange={setCurrency}>
            <SelectTrigger aria-label={t('controls.currency')} className="w-[96px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {currencies.map((code) => (
                <SelectItem key={code} value={code}>
                  {code}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingRow>
      </PageSection>
    </>
  );
}
