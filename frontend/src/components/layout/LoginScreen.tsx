import { useRef, useState, type FormEvent } from 'react';
import { Lock } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { FolioLogo } from '@/components/ui/FolioLogo';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { useAuth } from '@/hooks/useAuth';

export function LoginScreen() {
  const { t } = useTranslation();
  const { login } = useAuth();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(password);
    } catch {
      setError(t('auth.invalidPassword'));
      // Retype right away, also after a click on the button.
      passwordRef.current?.focus();
      passwordRef.current?.select();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-bg px-4 py-8">
      <Card className="w-full max-w-sm p-6">
        <div className="flex flex-col items-center text-center mb-6">
          <FolioLogo className="h-11 w-11 mb-3" />
          <h1 className="text-lg font-semibold tracking-tight text-fg">{t('auth.title')}</h1>
          <p className="text-xs text-fg-muted mt-1">{t('auth.description')}</p>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <FormField label={t('auth.passwordLabel')} error={error}>
            {(field) => (
              <div className="relative">
                <Lock className="h-4 w-4 text-fg-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  {...field}
                  ref={passwordRef}
                  type="password"
                  autoComplete="current-password"
                  autoFocus
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t('auth.passwordPlaceholder')}
                  className="pl-9"
                />
              </div>
            )}
          </FormField>

          <Button type="submit" className="w-full" disabled={submitting || !password}>
            {submitting ? t('auth.submitting') : t('auth.submit')}
          </Button>
        </form>
      </Card>
    </main>
  );
}
