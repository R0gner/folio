import type { TFunction } from 'i18next';
import type { ImportProblem } from '@/api/types';

/**
 * Why a file or one of its rows was not read, in the user's language ("Line 3: Value is missing"). A code or
 * column this version has no text for keeps Portfolio Performance's own message, which names the line itself.
 */
export function importProblemText(problem: ImportProblem, t: TFunction): string {
  const { code, line, value, message } = problem;
  const field = problem.field ? t(`import.csvFields.${problem.field}`, { defaultValue: problem.field }) : t('import.csvFields.unknown');
  const reason = t(`import.problems.${code}`, { field, value, defaultValue: '' });
  if (!reason) return message;
  return line === null ? reason : t('import.lineProblem', { line, reason });
}
