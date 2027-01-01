/**
 * Specs only. A copy of NXSAT-943's Analytics fixtures and the same loader signature as its
 * `analyticsFixture(scenario, name)` from `@agentic-ui/shared/testing`, which is not merged yet. The JSON files
 * under `fixtures/` are byte for byte 943's generator output (made-up values in the beta server's exact shapes;
 * see 943's README). Once 943 lands, delete this folder and import its export instead.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// From this module's own path: under jsdom, `new URL('./x.json', import.meta.url)` becomes a dev-server URL.
const HERE = dirname(fileURLToPath(import.meta.url));

export type AnalyticsFixtureScenario = 'typical-12m' | 'empty-30d' | 'errors';

export interface AnalyticsFixture {
  readonly name: string;
  readonly scenario: AnalyticsFixtureScenario;
  readonly range: { readonly startDate: string; readonly endDate: string };
  readonly request: {
    readonly method: 'GET' | 'POST';
    readonly path: string;
    readonly body?: unknown;
    readonly params?: Readonly<Record<string, string>>;
  };
  readonly status: number;
  /** JSON from a server: the code under test checks it. */
  readonly response: unknown;
}

/** A fresh parse on each call, so a spec that mutates one changes nothing for the next. */
export function analyticsFixture(
  scenario: AnalyticsFixtureScenario,
  name: string,
): AnalyticsFixture {
  return JSON.parse(
    readFileSync(join(HERE, 'fixtures', scenario, `${name}.json`), 'utf8'),
  ) as AnalyticsFixture;
}

/** A fixture response as `TestRequest.flush` takes it: it is JSON, and the code under test checks it. */
export const json = (value: unknown) => value as string | number | boolean | object | null;
