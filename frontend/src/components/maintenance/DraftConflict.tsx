import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import type { DraftGuard } from '@/hooks/useDraft';

/** Says that an edited field was changed elsewhere: take the stored values or save over them. */
export function DraftConflict({
  guard,
  saving,
  canSave = true,
  onSaveAnyway,
  className,
}: {
  guard: DraftGuard;
  saving: boolean;
  canSave?: boolean;
  onSaveAnyway: () => void;
  className?: string;
}) {
  const { t } = useTranslation();
  if (!guard.conflict || saving) return null;
  return (
    <Notice
      tone="warning"
      className={className}
      actions={
        <>
          <Button type="button" variant="secondary" size="sm" onClick={guard.takeStored}>
            {t('data.conflict.reload')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!canSave}
            onClick={() => {
              guard.keepMine();
              onSaveAnyway();
            }}
          >
            {t('data.conflict.saveAnyway')}
          </Button>
        </>
      }
    >
      {t('data.conflict.changed')}
    </Notice>
  );
}
