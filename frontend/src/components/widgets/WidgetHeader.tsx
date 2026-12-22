import type { ReactNode } from 'react';
import { CardHeader, CardTitle } from '@/components/ui/Card';

/** Header row of a dashboard tile: title and what stands beside it, always on one line. */
export function WidgetHeader({ title, aside }: { title: string; aside?: ReactNode }) {
  return (
    <CardHeader className="h-12 flex-nowrap py-0 md:py-0">
      <CardTitle className="truncate">{title}</CardTitle>
      {aside}
    </CardHeader>
  );
}
