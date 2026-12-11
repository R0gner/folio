import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DropZone } from '@/components/ui/DropZone';
import { FolioLogo } from '@/components/ui/FolioLogo';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { MutationError } from '@/components/ui/QueryState';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';
import { useAddPortfolioFileMutation } from '@/hooks/useQueries';

const CURRENCIES = ['EUR', 'USD', 'CHF', 'GBP', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'CAD', 'AUD', 'JPY'];

/** First start without any portfolio file: import one from Portfolio Performance or start a new one. */
export function WelcomeScreen() {
  const { t } = useTranslation();
  const importFile = useAddPortfolioFileMutation();

  return (
    <main className="min-h-screen bg-bg px-4 py-10 md:py-16">
      <div className="mx-auto w-full max-w-md space-y-5">
        <div className="flex flex-col items-center text-center">
          <FolioLogo className="h-11 w-11 mb-3" />
          <h1 className="text-lg font-semibold tracking-tight text-fg">{t('welcome.title')}</h1>
          <p className="text-xs text-fg-muted mt-1">{t('welcome.subtitle')}</p>
        </div>

        <Card className="p-4 space-y-3">
          <DropZone
            accept=".portfolio,.xml"
            onFiles={(files) => importFile.mutate(files[0])}
            title={t('welcome.importTitle')}
            hint={t('welcome.importHint')}
            buttonLabel={t('welcome.choose')}
            busy={importFile.isPending}
          />
          <MutationError mutation={importFile} />
        </Card>

        <div className="flex items-center gap-3 text-xs text-fg-subtle" aria-hidden="true">
          <span className="h-px flex-1 bg-border" />
          {t('welcome.or')}
          <span className="h-px flex-1 bg-border" />
        </div>

        <NewPortfolioCard />

        <p className="text-center text-[11px] text-fg-subtle">{t('welcome.dataDir')}</p>
      </div>
    </main>
  );
}

function NewPortfolioCard() {
  const { t } = useTranslation();
  const create = useAddPortfolioFileMutation();
  const [name, setName] = useState(() => t('welcome.defaultName'));
  const [baseCurrency, setBaseCurrency] = useState('EUR');
  const [depotName, setDepotName] = useState(() => t('welcome.defaultDepot'));
  const [accountName, setAccountName] = useState(() => t('welcome.defaultAccount'));

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    create.mutate({ name, baseCurrency, depotName, accountName });
  }

  return (
    <Card className="p-4">
      <h2 className="text-sm font-medium text-fg mb-3">{t('welcome.createTitle')}</h2>
      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="grid grid-cols-[1fr_auto] gap-3">
          <FormField label={t('welcome.name')}>
            {(field) => <Input {...field} required value={name} onChange={(e) => setName(e.target.value)} />}
          </FormField>
          <FormField label={t('welcome.currency')}>
            {(field) => (
              <Select value={baseCurrency} onValueChange={setBaseCurrency}>
                <SelectTrigger id={field.id} aria-label={t('welcome.currency')} className="w-24">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CURRENCIES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </FormField>
        </div>
        <FormField label={t('welcome.depot')}>
          {(field) => <Input {...field} value={depotName} onChange={(e) => setDepotName(e.target.value)} />}
        </FormField>
        <FormField label={t('welcome.account')} hint={t('welcome.optional')}>
          {(field) => <Input {...field} value={accountName} onChange={(e) => setAccountName(e.target.value)} />}
        </FormField>
        <MutationError mutation={create} />
        <Button type="submit" className="w-full" busy={create.isPending} disabled={!name.trim()}>
          {t('welcome.create')}
        </Button>
      </form>
    </Card>
  );
}
