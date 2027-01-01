/**
 * Made-up Administration > Analytics responses, in the exact format the beta server returns (NXSAT-943).
 *
 * Each fixture is one request the classic Web UI's Analytics page sends (with Satori's `size: 0`), and the
 * response the server gave, with every value made up. See `README.md` beside this file for the scenarios,
 * how they are generated and what keeps them honest.
 *
 * `response` is deliberately `unknown`: it is JSON from a server, and the code under test must check it
 * rather than trust a type a fixture happened to carry. Cast it to your own model in the spec.
 *
 * Specs only, in the `node` or `jsdom` environment: the files are read from disk when asked for, so a spec pays only
 * for the fixtures it uses. Not for a browser bundle (Storybook).
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// A path from this module's own location, not `new URL('./x.json', import.meta.url)`: under jsdom, which every
// feature library's specs use, Vite rewrites that form into a dev-server asset URL that `readFileSync` cannot open.
const HERE = dirname(fileURLToPath(import.meta.url));

/** The three scenarios. */
// Frozen, here and below: the loader reads these lists, so a caller that sorts or pushes onto one must get an error,
// not change what every later caller reads (pre-PR review round 7).
export const ANALYTICS_FIXTURE_SCENARIOS = Object.freeze([
  'typical-12m',
  'empty-30d',
  'errors',
] as const);
export type AnalyticsFixtureScenario = (typeof ANALYTICS_FIXTURE_SCENARIOS)[number];

/** Every fixture name. The ids match the widget ids of NXSAT-925 (R repository, S search, W workflow). */
export const ANALYTICS_FIXTURE_NAMES = Object.freeze([
  'R1-total',
  'R2-types',
  'R3-mime-types',
  'R4-top-downloads',
  'R4b-top-downloads-documents',
  'R5-creators',
  'R6-created-per-week',
  'R7-modified-per-week',
  'satori-R6-created-per-day',
  'satori-R6-created-per-month',
  'S1-by-page-provider',
  'S2-per-hour',
  'S3-fulltext-terms',
  'S4-results-count',
  'S5-page-index',
  'S6-filters',
  'W1-workflow-models',
  'W2-avg-workflow-length',
  'W3-initiators',
  'W4-actions-per-user',
  'W5-avg-task-duration',
] as const);
export type AnalyticsFixtureName = (typeof ANALYTICS_FIXTURE_NAMES)[number];

/**
 * Which names each scenario has. `empty-30d` has no `R4b` (no download ids to look up); `errors` has only the
 * four failures: the audit index refused with 400 (R4, S1) and a 500 on repository content and the title lookup.
 */
const SCENARIO_NAMES: ReadonlyMap<string, readonly AnalyticsFixtureName[]> = new Map<
  AnalyticsFixtureScenario,
  readonly AnalyticsFixtureName[]
>([
  ['typical-12m', ANALYTICS_FIXTURE_NAMES],
  [
    'empty-30d',
    Object.freeze(ANALYTICS_FIXTURE_NAMES.filter((n) => n !== 'R4b-top-downloads-documents')),
  ],
  [
    'errors',
    Object.freeze([
      'R2-types',
      'R4-top-downloads',
      'R4b-top-downloads-documents',
      'S1-by-page-provider',
    ] as const),
  ],
]);

/**
 * The names of a scenario. A `Map`, not an object index: the argument is unchecked at runtime (a cast, or a
 * JavaScript caller), and an object lookup of an unknown or inherited key (`toString`) would not say so.
 */
function namesOf(scenario: AnalyticsFixtureScenario): readonly AnalyticsFixtureName[] {
  const names = SCENARIO_NAMES.get(scenario);
  if (!names) {
    throw new Error(
      `There is no ${String(scenario)} Analytics scenario. The scenarios are ${ANALYTICS_FIXTURE_SCENARIOS.join(', ')}.`,
    );
  }
  return names;
}

/** The request recorded with a fixture. `body` for the `/site/es` searches, `params` (the query string) for the NXQL lookup. */
export interface AnalyticsFixtureRequest {
  readonly method: 'GET' | 'POST';
  /** Relative to `/nuxeo`, for example `/site/es/audit/_search`. */
  readonly path: string;
  readonly body?: unknown;
  /** Query-string parameters, for the R4b NXQL lookup: `query` (with `<R4 bucket keys>` for the ids) and `pageSize`. */
  readonly params?: Readonly<Record<string, string>>;
}

export interface AnalyticsFixture {
  readonly name: AnalyticsFixtureName;
  readonly scenario: AnalyticsFixtureScenario;
  /** The range the request was built for, `YYYY-MM-DD`, as Web UI sends it. */
  readonly range: { readonly startDate: string; readonly endDate: string };
  readonly request: AnalyticsFixtureRequest;
  /** The HTTP status the server answered with. */
  readonly status: number;
  /** The response body, unchecked. */
  readonly response: unknown;
}

/**
 * The names a scenario has, in widget order.
 *
 * @throws when there is no such scenario.
 */
export function analyticsFixtureNames(
  scenario: AnalyticsFixtureScenario,
): readonly AnalyticsFixtureName[] {
  // A copy: `readonly` stops nothing at runtime, and a caller that sorts the list must not reorder it for the next.
  return [...namesOf(scenario)];
}

/**
 * One fixture, freshly parsed on every call, so a spec that mutates it cannot change what the next one reads.
 *
 * @throws when there is no such scenario, or it has no fixture of that name (for example `R4b` in `empty-30d`).
 */
export function analyticsFixture(
  scenario: AnalyticsFixtureScenario,
  name: AnalyticsFixtureName,
): AnalyticsFixture {
  if (!namesOf(scenario).includes(name)) {
    throw new Error(`The ${scenario} Analytics scenario has no ${name} fixture.`);
  }
  return JSON.parse(readFileSync(join(HERE, scenario, `${name}.json`), 'utf8')) as AnalyticsFixture;
}
