import { useMemo } from 'react';
import { Download } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { IS_DEMO_MODE, taxonomyExportUrl, triggerFileDownload } from '@/api/client';
import type { PageAction } from '@/lib/pageActions';
import { usePortfolio } from './usePortfolioContext';

/** "Export as JSON" for one classification or (without an id) all of them. Also in read-only mode, not in the demo. */
export function useTaxonomyExportAction(taxonomyId?: string): PageAction | null {
  const { t } = useTranslation();
  const { selectedFileId } = usePortfolio();
  return useMemo(() => {
    if (IS_DEMO_MODE || !selectedFileId) return null;
    return {
      id: 'export-json',
      label: t(taxonomyId ? 'data.taxonomies.export' : 'data.taxonomies.exportAll'),
      icon: Download,
      group: 'export',
      onSelect: () => triggerFileDownload(taxonomyExportUrl(selectedFileId, taxonomyId)),
    };
  }, [selectedFileId, taxonomyId, t]);
}
