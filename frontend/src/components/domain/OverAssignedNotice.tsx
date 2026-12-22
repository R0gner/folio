import { useTranslation } from 'react-i18next';
import { Notice } from '@/components/ui/Notice';

/** Why the categories of a classification do not add up to the total; nothing when they do. */
export function OverAssignedNotice({ names, className }: { names: string[]; className?: string }) {
  const { t } = useTranslation();
  if (names.length === 0) return null;
  return (
    <Notice tone="warning" className={className}>
      {t('taxonomies.overAssigned', { names: names.join(', ') })}
    </Notice>
  );
}
