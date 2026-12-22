import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { WidgetHeader } from './WidgetHeader';
import { WidgetMessage } from './WidgetMessage';
import type { useTileTaxonomy } from './useTileTaxonomy';
import type { WidgetContentProps } from './widget';

/** Card of a tile about one classification: names it in the header and says when there is none to show. */
export function TaxonomyTile({
  taxonomy,
  title,
  named,
  aside,
  children,
}: Pick<WidgetContentProps, 'title' | 'named' | 'aside'> & { taxonomy: ReturnType<typeof useTileTaxonomy>; children: ReactNode }) {
  const { t } = useTranslation();
  const { name, state } = taxonomy;
  return (
    <>
      <WidgetHeader title={named || !name ? title : `${title} · ${name}`} aside={aside} />
      {state === 'missing' ? (
        <WidgetMessage>{t('dashboards.taxonomyMissing')}</WidgetMessage>
      ) : state === 'none' ? (
        <WidgetMessage action={null}>{t('taxonomies.empty')}</WidgetMessage>
      ) : (
        children
      )}
    </>
  );
}
