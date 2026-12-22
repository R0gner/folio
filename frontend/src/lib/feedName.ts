import type { TFunction } from 'i18next';

/**
 * Name of a quote feed. PP's names are English; the ones that describe the source instead of naming a brand are
 * translated under `feedNames`, every other feed keeps the name PP gives it.
 */
export const feedName = (t: TFunction, id: string, ppName?: string | null): string =>
  t(`feedNames.${id}`, { defaultValue: ppName ?? id });
