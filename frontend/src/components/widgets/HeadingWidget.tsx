import { Heading } from 'lucide-react';
import { useNoReport, type WidgetContentProps, type WidgetDefinition } from './widget';

function HeadingContent({ title }: WidgetContentProps) {
  return <h2 className="px-3.5 pt-3 pb-2 text-base font-semibold tracking-tight text-fg break-words md:px-0 md:pb-0">{title}</h2>;
}

export const headingWidget: WidgetDefinition = {
  icon: Heading,
  group: 'text',
  widths: [12],
  defaultWidth: 12,
  options: [],
  placeholderClassName: 'min-h-11',
  unscoped: 'all',
  bare: true,
  useReport: useNoReport,
  Content: HeadingContent,
};
