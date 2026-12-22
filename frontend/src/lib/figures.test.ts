import { expect, it } from 'vitest';
import de from '@/i18n/de.json';
import en from '@/i18n/en.json';
import { explainedBy, FIGURE_IDS, figureNameKey, isFigureId } from '@/lib/figures';
import { RISK_METRICS } from '@/lib/riskMetrics';

const OTHER_KEYS = ['explain', 'title', 'withoutTaxes'];

const lookup = (texts: unknown, key: string) =>
  key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], texts);

it('names and explains every figure in every language', () => {
  for (const texts of [de, en]) {
    expect(Object.keys(texts.figures).filter((key) => !OTHER_KEYS.includes(key)).sort()).toEqual([...FIGURE_IDS].sort());
    for (const id of FIGURE_IDS) {
      expect(lookup(texts, figureNameKey(id)), id).toBeTypeOf('string');
      expect(texts.figures[id].what, id).toBeTruthy();
    }
  }
});

it('explains every risk figure, as the Risk card shows a sentence below each', () => {
  expect(RISK_METRICS.filter((id) => !isFigureId(id))).toEqual([]);
});

it('explains a key figure together with the one below it', () => {
  expect(explainedBy('irr')).toEqual(['irr', 'maxDrawdown']);
  expect(explainedBy('volatility')).toEqual(['volatility']);
  expect(explainedBy('cashValue')).toEqual([]);
});
