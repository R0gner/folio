import type { ImportRequestSecurity } from '@/api/client';
import type { ImportResponse } from '@/api/types';

/**
 * Securities of the file that stand for ones only the documents name, by `newSecurities[].key`. `null`: the user
 * wants a new one, whatever an earlier import chose.
 */
export type ImportSecurities = Readonly<Record<string, string | null>>;

type NewSecurity = Pick<ImportResponse['newSecurities'][number], 'key' | 'securityUuid'>;

export function toRequestSecurities(securities: ImportSecurities): ImportRequestSecurity[] {
  return Object.entries(securities).flatMap(([key, securityUuid]) => (securityUuid ? [{ key, securityUuid }] : []));
}

const storageKey = (fileId: string) => `folio.importSecurities.${fileId}`;

function recall(fileId: string): Record<string, string> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(storageKey(fileId)) ?? '{}');
    if (typeof stored !== 'object' || stored === null) return {};
    return Object.fromEntries(Object.entries(stored).filter((e): e is [string, string] => typeof e[1] === 'string'));
  } catch {
    return {};
  }
}

/** What earlier imports chose for these securities, as far as it is still offered and nothing was chosen now. */
export function recallImportSecurities(
  fileId: string,
  found: readonly NewSecurity[],
  chosen: ImportSecurities,
  isOffered: (uuid: string) => boolean,
): Record<string, string> {
  const stored = recall(fileId);
  return Object.fromEntries(
    found.flatMap(({ key }) => (!(key in chosen) && stored[key] && isOffered(stored[key]) ? [[key, stored[key]]] : [])),
  );
}

/** Keeps what an import was booked with: the next document of the same broker names the security the same way. */
export function rememberImportSecurities(fileId: string, booked: readonly NewSecurity[]): void {
  const next = recall(fileId);
  for (const { key, securityUuid } of booked) {
    if (securityUuid) next[key] = securityUuid;
    else delete next[key];
  }
  try {
    localStorage.setItem(storageKey(fileId), JSON.stringify(next));
  } catch {
    // Private mode / storage disabled: it has to be chosen again next time.
  }
}
