import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { LockOpen } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { LockedPortfolioFile, PortfolioFileSummary } from '@/api/types';
import { MaskFooter } from '@/components/maintenance/MaskLayout';
import { Button } from '@/components/ui/Button';
import { BottomSheet } from '@/components/ui/Dialog';
import { DropZone } from '@/components/ui/DropZone';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { MutationError } from '@/components/ui/QueryState';
import { useAddPortfolioFileMutation, useUnlockFileMutation } from '@/hooks/useQueries';
import { errorCode, errorMessage } from '@/lib/errors';

/** One password field for a protected file. The parent runs the request; a failure lands at the field. */
function PasswordForm({
  onSubmit,
  busy,
  error,
  mask = false,
  aside,
}: {
  onSubmit: (password: string, onFailed: () => void) => void;
  busy: boolean;
  error: unknown;
  /** Fills a `MaskFrame`: the button stands in the mask's footer. */
  mask?: boolean;
  /** With `mask`: left in its footer. */
  aside?: ReactNode;
}) {
  const { t } = useTranslation();
  const [password, setPassword] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy || !password) return;
    onSubmit(password, () => {
      input.current?.focus();
      input.current?.select();
    });
  };
  const field = (
    <FormField label={t('fileUnlock.password')} hint={t('fileUnlock.hint')} error={errorMessage(error)}>
      {(f) => (
        <Input
          {...f}
          ref={input}
          type="password"
          autoComplete="off"
          autoFocus
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      )}
    </FormField>
  );
  const button = (
    <Button type="submit" className={mask ? undefined : 'w-full'} busy={busy} disabled={!password}>
      <LockOpen className="h-4 w-4" aria-hidden="true" />
      {t('fileUnlock.open')}
    </Button>
  );
  return mask ? (
    <form onSubmit={submit}>
      <div className="px-3.5 py-4 md:px-5">{field}</div>
      <MaskFooter aside={aside}>{button}</MaskFooter>
    </form>
  ) : (
    <form onSubmit={submit} className="space-y-4">
      {field}
      {button}
    </form>
  );
}

/** Opens a password protected file, for everybody who uses this Folio, and switches to it. */
export function FileUnlockForm({
  file,
  onOpened,
  mask,
  aside,
}: {
  file: LockedPortfolioFile;
  onOpened?: () => void;
  mask?: boolean;
  aside?: ReactNode;
}) {
  const unlock = useUnlockFileMutation(onOpened);
  return (
    <PasswordForm
      mask={mask}
      aside={aside}
      busy={unlock.isPending}
      error={unlock.error}
      onSubmit={(password, onFailed) =>
        unlock.mutate({ fileId: file.id, password }, { onError: onFailed })
      }
    />
  );
}

export function FileUnlockSheet({ file, onClose }: { file: LockedPortfolioFile | null; onClose: () => void }) {
  return (
    <BottomSheet open={Boolean(file)} onOpenChange={(open) => !open && onClose()} title={file?.name ?? ''}>
      {file && <FileUnlockForm file={file} onOpened={onClose} />}
    </BottomSheet>
  );
}

/** Takes a file from Portfolio Performance; asks for the password when it has one. */
export function PortfolioFileImport({ onImported }: { onImported?: (file: PortfolioFileSummary) => void }) {
  const { t } = useTranslation();
  const importFile = useAddPortfolioFileMutation();
  const [protectedFile, setProtectedFile] = useState<File | null>(null);
  const send = (file: File, password?: string, onFailed?: () => void) =>
    importFile.mutate(
      { file, password },
      {
        onSuccess: onImported,
        onError: (error) => {
          const code = errorCode(error);
          setProtectedFile(code === 'file-encrypted' || code === 'file-password-wrong' ? file : null);
          onFailed?.();
        },
      },
    );
  return (
    <>
      <DropZone
        accept=".portfolio,.xml"
        onFiles={(files) => {
          setProtectedFile(null);
          send(files[0]);
        }}
        title={t('welcome.importTitle')}
        hint={t('welcome.importHint')}
        buttonLabel={t('welcome.choose')}
        busy={importFile.isPending}
      />
      {protectedFile ? (
        <div className="space-y-3">
          <p className="text-sm font-medium text-fg wrap-anywhere">{protectedFile.name}</p>
          <PasswordForm
            busy={importFile.isPending}
            // Asked for the first time, the empty field says it already.
            error={errorCode(importFile.error) === 'file-encrypted' ? null : importFile.error}
            onSubmit={(password, onFailed) => send(protectedFile, password, onFailed)}
          />
        </div>
      ) : (
        <MutationError mutation={importFile} />
      )}
    </>
  );
}
