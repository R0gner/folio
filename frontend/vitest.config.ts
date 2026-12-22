import path from 'node:path';
import { defineConfig } from 'vitest/config';

// Pure lib/ logic only (no DOM, no shared state, so files share a worker: isolate false halves the run). Every test runs in three time zones: west of UTC (date-only values
// once showed the previous day there, #82/#234), a DST zone, and UTC+14 (the earliest calendar day).
const TIME_ZONES = ['Europe/Berlin', 'America/Los_Angeles', 'Pacific/Kiritimati'];

export default defineConfig({
  resolve: { alias: { '@': path.resolve(import.meta.dirname, './src') } },
  test: {
    // A busy machine needs more than the default 5 s for the slowest files.
    testTimeout: 20_000,
    projects: TIME_ZONES.map((tz) => ({
      extends: true,
      test: { name: tz, isolate: false, include: ['src/**/*.test.ts'], env: { TZ: tz } },
    })),
  },
});
