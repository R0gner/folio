import type { ImportRequestTarget } from '@/api/client';
import type { ImportFileResult } from '@/api/types';

/**
 * Default target depot/account for an import preview, keyed by the PP extractor label
 * (e.g. "Scalable Capital Bank GmbH"). UI pre-selection only: API/MCP imports always name
 * their target explicitly.
 *
 * Order: 1) what the user last committed for this label on this device, 2) exactly one depot
 * whose name shares a distinctive word with the label, 3) nothing (keep the default order).
 */

export interface ImportTarget {
  /** Undefined: the first depot. */
  portfolioUuid?: string;
  /** One per currency; a currency without one goes to the depot's reference account, else to the first in it. */
  accountUuids: string[];
}

/** Targets by what they are for: `bank:<extractor label>` or, for a single document, `document:<id>`. */
export type ImportTargets = Readonly<Record<string, ImportTarget>>;

const bankKey = (label: string | null) => `bank:${label ?? ''}`;
export const documentKey = (id: string) => `document:${id}`;

interface NamedEntity {
  uuid: string;
  name: string;
}

const storageKey = (fileId: string, label: string) => `folio.importTarget.${fileId}.${label}`;

function recallImportTarget(fileId: string, label: string): ImportTarget | null {
  try {
    const raw = localStorage.getItem(storageKey(fileId, label));
    if (!raw) return null;
    // Up to 0.3 there was one account for every currency.
    const parsed = JSON.parse(raw) as { portfolioUuid?: unknown; accountUuid?: unknown; accountUuids?: unknown };
    if (typeof parsed.portfolioUuid !== 'string') return null;
    const accounts = Array.isArray(parsed.accountUuids) ? parsed.accountUuids : [parsed.accountUuid];
    return { portfolioUuid: parsed.portfolioUuid, accountUuids: accounts.filter((a) => typeof a === 'string') };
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
function matchPortfolioByLabel<T extends NamedEntity>(label: string, portfolios: T[]): T | null {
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
    return { ...recalled, accountUuids: recalled.accountUuids.filter((uuid) => accounts.some((a) => a.uuid === uuid)) };
  }
  const matched = matchPortfolioByLabel(label, portfolios);
  return matched ? { portfolioUuid: matched.uuid, accountUuids: [] } : null;
}

type TargetedFile = Pick<ImportFileResult, 'document' | 'filename' | 'extractorLabel' | 'itemCount' | 'portfolioUuid' | 'accounts'>;

export interface TargetGroup {
  key: string;
  bank: string | null;
  /** The document this target is for alone. */
  single: boolean;
  files: TargetedFile[];
  /** Where the server puts them now. */
  portfolioUuid: string | null;
  accounts: ImportFileResult['accounts'];
}

/** The recognized files by target: one group per bank, plus one for every document with a target of its own. */
export function targetGroups(files: readonly TargetedFile[], targets: ImportTargets): TargetGroup[] {
  const groups = new Map<string, TargetGroup>();
  for (const file of files) {
    if (file.itemCount === 0) continue;
    const single = documentKey(file.document) in targets;
    const key = single ? documentKey(file.document) : bankKey(file.extractorLabel);
    const group = groups.get(key);
    if (!group) {
      groups.set(key, { key, bank: file.extractorLabel, single, files: [file], portfolioUuid: file.portfolioUuid, accounts: file.accounts });
      continue;
    }
    group.files.push(file);
    const more = file.accounts.filter((a) => !group.accounts.some((b) => b.currency === a.currency));
    if (more.length > 0) group.accounts = [...group.accounts, ...more];
  }
  return [...groups.values()];
}

/** What a group's files get now, spelled out. */
export function targetOf(group: TargetGroup): ImportTarget {
  return {
    portfolioUuid: group.portfolioUuid ?? undefined,
    accountUuids: group.accounts.flatMap((a) => (a.accountUuid ? [a.accountUuid] : [])),
  };
}

/** Another account for one currency; accounts of the other currencies stay. */
export function withAccount(group: TargetGroup, currency: string, accountUuid: string): ImportTarget {
  return targetOf({ ...group, accounts: group.accounts.map((a) => (a.currency === currency ? { currency, accountUuid } : a)) });
}

/** The targets as the import request takes them. */
export function toRequestTargets(targets: ImportTargets): ImportRequestTarget[] {
  return Object.entries(targets).map(([key, target]) => {
    const [kind, name] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
    return { document: kind === 'document' ? name : null, bank: kind === 'bank' ? name : null, portfolioUuid: target.portfolioUuid ?? null, accountUuids: target.accountUuids };
  });
}

/** What PP's import review offers for all entries at once. */
export interface ImportOptions {
  convertToDelivery: boolean;
  removeDividends: boolean;
  importNotes: boolean;
}

export const DEFAULT_IMPORT_OPTIONS: ImportOptions = { convertToDelivery: false, removeDividends: false, importNotes: true };

export function isImportOptions(value: unknown): value is ImportOptions {
  const v = value as Partial<ImportOptions> | null;
  return typeof v?.convertToDelivery === 'boolean' && typeof v.removeDividends === 'boolean' && typeof v.importNotes === 'boolean';
}
