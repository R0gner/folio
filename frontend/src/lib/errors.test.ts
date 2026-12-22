import { describe, expect, it } from 'vitest';
import { ApiError, NetworkError } from '@/api/client';
import i18n from '@/i18n';
import { retryQuery, warningMessage } from './errors';

describe('retryQuery', () => {
  const answer = (status: number) => new ApiError(status, 'x');

  it('shows an answer that stays the same at once', () => {
    for (const status of [400, 401, 404, 423]) expect(retryQuery(0, answer(status))).toBe(false);
  });

  it('asks once more after a failure that may pass', () => {
    for (const error of [answer(429), answer(500), answer(503), new NetworkError()]) {
      expect(retryQuery(0, error)).toBe(true);
      expect(retryQuery(1, error)).toBe(false);
    }
  });
});

it('shows the share count of a warning in the format of the UI language', async () => {
  await i18n.changeLanguage('de');
  const warning = { code: 'negative-shares', params: { security: 'A', portfolio: 'B', shares: -954.876543 }, message: '' };
  expect(warningMessage(warning, 'de')).toContain('-954,876543');
});
