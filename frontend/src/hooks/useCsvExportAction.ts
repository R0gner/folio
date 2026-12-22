import { useMemo } from 'react';
import { Download } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { csvExportUrl, IS_DEMO_MODE, triggerFileDownload, type CsvExportParams } from '@/api/client';
import type { PageAction } from '@/lib/pageActions';
import { usePortfolio } from './usePortfolioContext';

type CsvExportLabelKey = 'export.csv' | 'export.csvSecurities' | 'export.csvQuotes';

/**
 * Read-only "Download as CSV" entry for a page's top-bar ⋯ menu.
 * Available in read-only mode too (unlike maintenance edits); hidden in demo mode where no backend exists.
 */
export function useCsvExportAction(
  params: CsvExportParams | null,
  options?: { id?: string; labelKey?: CsvExportLabelKey; group?: string },
): PageAction | null {
  const { t } = useTranslation();
  const { selectedFileId } = usePortfolio();
  const key = JSON.stringify(params);
  const id = options?.id ?? 'export-csv';
  const labelKey: CsvExportLabelKey = options?.labelKey ?? 'export.csv';
  const group = options?.group ?? 'export';

  return useMemo(() => {
    if (IS_DEMO_MODE || !selectedFileId || !params) return null;
    const url = csvExportUrl(selectedFileId, params);
    return {
      id,
      label: t(labelKey),
      icon: Download,
      group,
      onSelect: () => triggerFileDownload(url),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for `params`
  }, [selectedFileId, key, id, labelKey, group, t]);
}
