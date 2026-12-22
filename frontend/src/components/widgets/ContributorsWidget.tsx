import { Trophy } from 'lucide-react';
import { Contributors } from '@/components/domain/Contributors';
import { useContributorsQuery } from '@/hooks/useQueries';
import { PERFORMANCE_PATH } from '@/lib/routes';
import type { WidgetContentProps, WidgetDefinition } from './widget';
import { WidgetHeader } from './WidgetHeader';

function ContributorsContent({ title, aside }: WidgetContentProps) {
  return (
    <>
      <WidgetHeader title={title} aside={aside} />
      <Contributors />
    </>
  );
}

export const contributorsWidget: WidgetDefinition = {
  icon: Trophy,
  group: 'performance',
  widths: [6, 8, 12],
  defaultWidth: 12,
  options: [],
  figures: () => ['securityGain', 'ttwror'],
  ofSecurity: true,
  placeholderClassName: 'min-h-[340px]',
  moreTo: PERFORMANCE_PATH,
  useReport: () => useContributorsQuery(),
  Content: ContributorsContent,
};
