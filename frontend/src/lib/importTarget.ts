/**
 * Default target depot/account for an import preview, keyed by the PP extractor label
 * (e.g. "Scalable Capital Bank GmbH"). UI pre-selection only: API/MCP imports always name
 * their target explicitly.
 *
 * Order: 1) what the user last committed for this label on this device, 2) exactly one depot
 * whose name shares a distinctive word with the label, 3) nothing (keep the default order).
 */

export interface ImportTarget {
  portfolioUuid: string;
  accountUuid?: string;
}

interface NamedEntity {
  uuid: string;
  name: string;
}

const storageKey = (fileId: string, label: string) => `folio.importTarget.${fileId}.${label}`;

export function recallImportTarget(fileId: string, label: string): ImportTarget | null {
  try {
    const raw = localStorage.getItem(storageKey(fileId, label));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ImportTarget>;
    return typeof parsed.portfolioUuid === 'string' ? (parsed as ImportTarget) : null;
  } catch {
    return null;
  }
}

export function rememberImportTarget(fileId: string, label: string, target: ImportTarget): void {
  try {
    localStorage.setItem(storageKey(fileId, label), JSON.stringify(target));
  } catch {
    // Private mode / storage disabled: pre-selection simply falls back to name matching.
  }
}

// Words that appear in many broker names and so say nothing about which depot is meant.
const GENERIC_WORDS = new Set([
  'ag', 'and', 'bank', 'banque', 'broker', 'capital', 'co', 'company', 'de', 'direct', 'eg',
  'europe', 'financial', 'gmbh', 'group', 'inc', 'international', 'invest', 'investment',
  'investments', 'kg', 'kgaa', 'limited', 'ltd', 'markets', 'nv', 'of', 'online', 'plc', 'sa',
  'se', 'securities', 'services', 'the', 'trading', 'trust', 'und',
]);

function distinctiveWords(name: string): Set<string> {
  return new Set(
    name
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length >= 3 && !GENERIC_WORDS.has(w)),
  );
}

/** The single depot whose name shares a distinctive word with the label, or null if none or ambiguous. */
export function matchPortfolioByLabel<T extends NamedEntity>(label: string, portfolios: T[]): T | null {
  const labelWords = distinctiveWords(label);
  if (labelWords.size === 0) return null;
  const matches = portfolios.filter((p) => [...distinctiveWords(p.name)].some((w) => labelWords.has(w)));
  return matches.length === 1 ? matches[0] : null;
}

export function resolveImportTarget<T extends NamedEntity>(
  fileId: string,
  label: string,
  portfolios: T[],
  accounts: NamedEntity[],
): ImportTarget | null {
  const recalled = recallImportTarget(fileId, label);
  if (recalled && portfolios.some((p) => p.uuid === recalled.portfolioUuid)) {
    const accountStillActive = recalled.accountUuid && accounts.some((a) => a.uuid === recalled.accountUuid);
    return { portfolioUuid: recalled.portfolioUuid, accountUuid: accountStillActive ? recalled.accountUuid : undefined };
  }
  const matched = matchPortfolioByLabel(label, portfolios);
  return matched ? { portfolioUuid: matched.uuid } : null;
}
