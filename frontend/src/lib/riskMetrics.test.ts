import { expect, it } from 'vitest';
import de from '@/i18n/de.json';
import en from '@/i18n/en.json';
import { RISK_METRICS } from '@/lib/riskMetrics';

it('explains every risk figure in every language', () => {
  for (const { performance } of [de, en]) expect(Object.keys(performance.riskHints).sort()).toEqual([...RISK_METRICS].sort());
});
