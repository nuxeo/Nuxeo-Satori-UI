// @vitest-environment jsdom
/**
 * The feature libraries run their specs under jsdom, where Vite rewrites `new URL('./x', import.meta.url)` into a
 * dev-server asset URL that `readFileSync` cannot open. The loader must work there, not only in this library's own
 * `node` environment (pre-PR review, NXSAT-943).
 */
import { analyticsFixture, analyticsFixtureNames } from './analytics-fixtures';

describe('Analytics fixtures under jsdom', () => {
  it('loads every fixture of every scenario', () => {
    for (const scenario of ['typical-12m', 'empty-30d', 'errors'] as const) {
      for (const name of analyticsFixtureNames(scenario)) {
        expect(analyticsFixture(scenario, name).name).toBe(name);
      }
    }
  });
});
