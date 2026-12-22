import { StickyNote } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNoReport, type WidgetContentProps, type WidgetDefinition } from './widget';
import { WidgetHeader } from './WidgetHeader';
import { WidgetMessage } from './WidgetMessage';

function NoteContent({ options, title, named }: WidgetContentProps) {
  const { t } = useTranslation();
  const text = options.text?.trim();
  return (
    <>
      {named || !text ? <WidgetHeader title={title} /> : <div className="pt-3.5 md:pt-5" />}
      {text ? (
        <p className="px-3.5 pb-3.5 text-sm whitespace-pre-wrap text-fg wrap-anywhere select-text md:px-5 md:pb-5">{text}</p>
      ) : (
        <WidgetMessage>{t('dashboards.noteEmpty')}</WidgetMessage>
      )}
    </>
  );
}

export const noteWidget: WidgetDefinition = {
  icon: StickyNote,
  group: 'text',
  widths: [4, 6, 8, 12],
  defaultWidth: 12,
  options: [{ kind: 'text', key: 'text', labelKey: 'dashboards.options.text' }],
  placeholderClassName: 'min-h-20',
  defaultTitle: (options, t) => options.text?.trim().split('\n')[0] || t('dashboards.widgets.note.name'),
  unscoped: 'all',
  useReport: useNoReport,
  Content: NoteContent,
};
