import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ImportFileResult, ImportProblem } from '@/api/types';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { importProblemText } from '@/lib/importProblem';
import { cn } from '@/lib/cn';

/** Rows shown at once: a wrong column makes every row of a long file fail the same way. */
const FIRST_PROBLEMS = 3;

/**
 * What came out of one file of the import: where it is from and how many bookings it has, and every row
 * that will be left out with the reason. Always on screen, never only in a tooltip (touch has none).
 */
export function ImportFileStatus({ result }: { result: ImportFileResult }) {
  const { t } = useTranslation();
  const { extractorLabel, csvType, itemCount, problems, csv } = result;
  const found = itemCount > 0;
  const source = csvType ? t(`import.csvTypes.${csvType}`, { defaultValue: t('import.presetGeneric') }) : extractorLabel;
  // A bank document nobody knows says so; a table was read, so its problems say what to change.
  const missing = csv?.missing.map((code) => t(`import.csvFields.${code}`, { defaultValue: code })).join(', ');
  const nothingRead = () => {
    if (problems.length === 0) return t('import.csvNoRows');
    // With every column found, the header and separator are right: only values are missing.
    return t(csv && problems.every((p) => p.code.startsWith('missing-')) ? 'import.csvRowsIncomplete' : 'import.csvNothingRead');
  };
  const failure = missing ? t('import.columns.missing', { fields: missing }) : csvType ? nothingRead() : problems[0];

  return (
    <>
      <div className={cn('mt-0.5 break-words', found ? 'text-fg-muted' : 'text-negative')}>
        {found
          ? source
            ? t('import.fileRecognized', { bank: source, count: itemCount })
            : t('import.fileItems', { count: itemCount })
          : typeof failure === 'string'
            ? failure
            : failure
              ? importProblemText(failure, t)
              : t('import.problems.unsupported')}
      </div>
      {(csvType || found) && <ImportProblems problems={problems} className="mt-2" />}
    </>
  );
}

/** The rows an import leaves out, or left out once it is `done`; nothing when it takes them all. */
export function ImportProblems({ problems, done = false, className }: { problems: readonly ImportProblem[]; done?: boolean; className?: string }) {
  const { t } = useTranslation();
  const [all, setAll] = useState(false);
  if (problems.length === 0) return null;
  const rows = problems.filter((p) => p.line !== null).length;
  const shown = all ? problems : problems.slice(0, FIRST_PROBLEMS);
  return (
    <Notice
      tone="warning"
      className={className}
      actions={
        shown.length < problems.length && (
          <Button type="button" variant="secondary" size="sm" onClick={() => setAll(true)}>
            {t('import.allProblems', { count: problems.length })}
          </Button>
        )
      }
    >
      {rows > 0 && <p className="font-medium">{t(done ? 'import.rowsNotImported' : 'import.rowsLeftOut', { count: rows })}</p>}
      <ul className="max-h-60 overflow-y-auto break-words">
        {shown.map((p, i) => (
          <li key={i}>{importProblemText(p, t)}</li>
        ))}
      </ul>
    </Notice>
  );
}
