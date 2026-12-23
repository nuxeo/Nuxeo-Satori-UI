/**
 * `h.a11yCheck()` — an accessibility observation of the page a step is already showing.
 *
 * The evidence harness signs in, drives a feature and photographs it. This runs a11y-scout's
 * `scanPage` on that same live `Page`, at the moment of the screenshot, so the accessibility
 * record covers exactly the screens the evidence does (`docs/a11y-toolkit-harness-plan.md`).
 *
 * ## What it is, and what it is not
 *
 * **An observation, never a verdict.** `docs/accessibility.md` gives every concern exactly one
 * owning layer, and the published WCAG 2.1 AA number belongs to `phase-6-a11y`. Findings from here
 * are recorded in the step and written to a JSON file beside the screenshot. They never fail the
 * run and never enter `totals.checks`, because a count of findings is not a count of assertions.
 * A finding that disagrees with phase-6 is a defect to triage against phase-6.
 *
 * ## Decisions that were measured, not assumed (Phase 0 spike, 2026-12-23)
 *
 * - **Mock LLM unless asked.** Scout picks Bedrock whenever `AWS_PROFILE` is set, ahead of
 *   `A11Y_HAIP_MOCK=1`, so a developer with AWS configured silently sends page content to a paid
 *   model. This module never reads the shell's choice: it builds the provider itself, `mock`
 *   unless `A11Y_AI=1`. A mock scan reports no content-quality findings, which means
 *   "AI review: not run", not "no problems" — the record says so.
 * - **Keyboard walk off unless asked.** It presses real keys, and the evidence flow is still in
 *   progress: a Tab or Escape can close the dialog the next screenshot is meant to show.
 *   `keyboard: true` (or `A11Y_KEYBOARD=1`) turns it on for a step that ends its flow. Reflow
 *   and focus checks come with it.
 * - **Runs in the harness process.** `@hylandsoftware/a11y-scout` declares Node 26, and the harness
 *   is Node 24. The spike scanned the same routes under both and got identical findings, so no
 *   child process is used. The Node version is recorded with every result.
 * - **Not installed means not run, and says so.** The package is not a tracked dependency (the
 *   lockfile rules in CLAUDE.md), so a missing install is a visible note in the step. A scan that
 *   starts and then throws is a failed check, because the author asked for it.
 *
 * Install, in one command (`npm install --no-save` prunes earlier unsaved packages):
 *   npm install --no-save @playwright/test @axe-core/playwright@4.14.0 axe-core@4.14.1 \
 *     @hylandsoftware/a11y-scout@0.5.0
 * scout 0.5.0 pins axe-core 4.14.1, the engine `phase-6-a11y` is measured with, so the two share
 * one copy. Re-pinning is a re-measurement: change `PINNED_A11Y_SCOUT` and the prose below together.
 */

import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The scout the spike was measured with. */
export const PINNED_A11Y_SCOUT = '0.5.0';

export const A11Y_SCOUT_INSTALL = `npm install --no-save @playwright/test @axe-core/playwright@4.14.0 axe-core@4.14.1 @hylandsoftware/a11y-scout@${PINNED_A11Y_SCOUT}`;

/** Severity buckets scout reports, in the order they are shown. */
export const SEVERITIES = ['blocker', 'severe', 'major', 'minor', 'review'];

/**
 * Is `err` Node saying that *the package itself* is not installed?
 *
 * Node words it `Cannot find package '<name>' imported from <importing file>`. Matching the name
 * anywhere in the message is wrong: a missing transitive dependency of an installed scout reads
 * `Cannot find package 'axe-core' imported from …/@hylandsoftware/a11y-scout/dist/index.js`, which
 * contains the scout's name in the importing path. That would turn a broken install into the
 * optional "not installed" skip and send the developer to reinstall what is already there. So only
 * the quoted package name counts.
 *
 * @param {unknown} err
 * @param {string} [name]
 */
export function isPackageMissing(err, name = '@hylandsoftware/a11y-scout') {
  const e = /** @type {{ code?: string, message?: unknown }} */ (err ?? {});
  if (e.code !== 'ERR_MODULE_NOT_FOUND') return false;
  const quoted = String(e.message).match(/Cannot find package '([^']+)'/);
  return quoted?.[1] === name;
}

/** @returns {Promise<any | null>} the scout module, or `null` when it is not installed */
export async function loadScout() {
  try {
    return await import('@hylandsoftware/a11y-scout');
  } catch (err) {
    // Only "not installed" is a skip. Anything else, including a scout whose own dependency is
    // missing or whose code fails to load, is a broken install and propagates.
    if (isPackageMissing(err)) return null;
    throw err;
  }
}

/**
 * The version of scout that is installed, read from its manifest.
 *
 * The package's `exports` map hides `package.json`, so the entry file is resolved and the manifest
 * read from the package root above `dist/`. `null` when it cannot be determined, which the caller
 * treats as a mismatch: a version nobody read is not the pin.
 *
 * @returns {Promise<string | null>}
 */
export async function installedScoutVersion() {
  try {
    const entry = fileURLToPath(import.meta.resolve('@hylandsoftware/a11y-scout'));
    const manifest = JSON.parse(
      await readFile(resolve(dirname(entry), '..', 'package.json'), 'utf8'),
    );
    return typeof manifest.version === 'string' ? manifest.version : null;
  } catch {
    return null;
  }
}

/**
 * Findings counted by severity. Unknown severities are kept under their own name rather than
 * dropped, so a new scout bucket cannot make the total disagree with the parts.
 *
 * @param {{ severity?: string }[]} findings
 * @returns {Record<string, number>}
 */
export function countBySeverity(findings) {
  /** @type {Record<string, number>} */
  const counts = {};
  for (const f of findings) {
    const key = f.severity ?? 'unknown';
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

/**
 * Split findings into **confirmed** and **needs review**.
 *
 * scout emits axe's `incomplete` results (axe could not decide: a partly obscured background, an
 * empty value, a fading dialog) as findings with the same severity a real violation would get and
 * `requiresHumanReview: true`. Counted together, "blocker 7" can be seven things axe did not claim
 * were wrong. Measured 2026-12-23 on `/#/dashboard` and `/#/browse`: every blocker was a
 * needs-review item, and the only confirmed findings were two `region` best-practice ones.
 * `phase-6-a11y` counts violations only, which is why the two disagreed.
 *
 * @param {{ severity?: string, requiresHumanReview?: boolean }[]} findings
 * @returns {{ counts: Record<string, number>, needsReview: number, needsReviewCounts: Record<string, number> }}
 */
export function splitFindings(findings) {
  const review = findings.filter((f) => f.requiresHumanReview === true);
  const confirmed = findings.filter((f) => f.requiresHumanReview !== true);
  return {
    counts: countBySeverity(confirmed),
    needsReview: review.length,
    needsReviewCounts: countBySeverity(review),
  };
}

/** `blocker 2, severe 1` — nothing when there are no findings. */
export function describeCounts(counts) {
  const known = SEVERITIES.filter((s) => counts[s]);
  const other = Object.keys(counts).filter((s) => !SEVERITIES.includes(s));
  return [...known, ...other].map((s) => `${s} ${counts[s]}`).join(', ');
}

/**
 * One line for `INDEX.md` / `STORY.md` about one observation on a step.
 *
 * Says what was measured as well as what was found, because "blocker 1" with no word about the
 * keyboard walk or the AI review reads as a complete scan. A scan that did not run is a line too,
 * so a report reader can tell "never called" from "called, could not run".
 *
 * @param {{ name: string, status?: string, total?: number, counts?: Record<string, number>,
 *   file?: string, keyboard?: boolean, aiReview?: boolean, reason?: string, error?: string }} o
 */
export function describeObservation(o) {
  if (o.status === 'not-run') return `${o.name} — scan did not run: ${o.reason}`;
  if (o.status === 'error') return `${o.name} — scan failed: ${o.error}`;
  const confirmed = Object.values(o.counts ?? {}).reduce((n, c) => n + c, 0);
  const review = o.needsReview
    ? `${o.needsReview} need review (${describeCounts(o.needsReviewCounts ?? {})})`
    : '';
  const found =
    confirmed === 0
      ? o.needsReview
        ? `no confirmed findings, ${review}`
        : 'no findings'
      : `${describeCounts(o.counts ?? {})} confirmed${review ? `, ${review}` : ''}`;
  const measured = `keyboard walk ${o.keyboard ? 'ran' : 'not run'}, AI review ${o.aiReview ? 'ran' : 'not run (mock)'}`;
  return `${o.name} — ${found} (${measured}) (\`${o.file}\`)`;
}

/**
 * Scan the page and write `<file>`. Pure of the harness: it takes a page, a directory and a name,
 * and returns a record, so it can be tested without a browser or a runner.
 *
 * @param {object} args
 * @param {import('@playwright/test').Page} args.page
 * @param {string} args.outDir
 * @param {string} args.slug `NN-name`, the screenshot's stem
 * @param {{ level?: 'A' | 'AA' | 'AAA', keyboard?: boolean, ai?: boolean }} [args.options]
 * @param {() => Promise<any | null>} [args.load] replaced by the self-test
 * @param {() => Promise<string | null>} [args.version] replaced by the self-test
 * @param {NodeJS.ProcessEnv} [args.env]
 * @returns {Promise<
 *   | { status: 'skipped', reason: string }
 *   | { status: 'error', error: string }
 *   | { status: 'scanned', file: string, url: string, total: number, counts: Record<string, number>,
 *       needsReview: number, needsReviewCounts: Record<string, number>,
 *       keyboard: boolean, aiReview: boolean, scout: string, node: string }
 * >}
 */
export async function runA11yCheck({
  page,
  outDir,
  slug,
  options = {},
  load = loadScout,
  version = installedScoutVersion,
  env = process.env,
}) {
  let scout;
  try {
    scout = await load();
  } catch (err) {
    return { status: 'error', error: err instanceof Error ? err.message : String(err) };
  }
  if (!scout) {
    return {
      status: 'skipped',
      reason: `@hylandsoftware/a11y-scout is not installed, so no accessibility scan ran — ${A11Y_SCOUT_INSTALL}`,
    };
  }

  // Refused rather than recorded: a patch release can change what a rule reports, and a finding
  // count with no way to say which engine produced it is how phase-6's verdict drifted (gap 8).
  const installed = await version();
  if (installed !== PINNED_A11Y_SCOUT) {
    return {
      status: 'skipped',
      reason: `@hylandsoftware/a11y-scout is ${installed ?? 'of unknown version'} but the harness is measured with ${PINNED_A11Y_SCOUT}, so no accessibility scan ran — ${A11Y_SCOUT_INSTALL}`,
    };
  }

  const keyboard = options.keyboard ?? env['A11Y_KEYBOARD'] === '1';
  const wantAi = options.ai ?? env['A11Y_AI'] === '1';
  const level = options.level ?? 'AA';

  try {
    // Explicit, never `createLlmProvider({})`: that reads AWS_PROFILE and may choose Bedrock.
    const llm = scout.createLlmProvider(wantAi ? {} : { provider: 'mock' });
    // What was measured is what the provider actually is, not what was asked for: `ai: true` with
    // `A11Y_LLM_PROVIDER=mock` (or no credentials) still yields the mock, and claiming AI coverage
    // then would put a false "AI review ran" in the evidence. Unknown counts as not run.
    const aiReview = llm?.isMock === false;
    const result = await scout.scanPage({
      page: scout.createPlaywrightPageDriver(page),
      url: page.url(),
      level,
      llm,
      keyboard,
      focusChecks: keyboard,
      aiFix: false,
    });

    const { counts, needsReview, needsReviewCounts } = splitFindings(result.findings);
    const file = `${slug}.a11y.json`;
    await writeFile(
      resolve(outDir, file),
      `${JSON.stringify(
        {
          url: page.url(),
          level,
          keyboard,
          aiReview,
          node: process.version,
          scout: installed,
          counts,
          needsReview,
          needsReviewCounts,
          findings: result.findings,
          passes: result.passes.length,
          inapplicable: result.inapplicable.length,
        },
        null,
        2,
      )}\n`,
      'utf8',
    );
    return {
      status: 'scanned',
      file,
      url: page.url(),
      total: result.findings.length,
      counts,
      needsReview,
      needsReviewCounts,
      keyboard,
      aiReview,
      scout: installed,
      node: process.version,
    };
  } catch (err) {
    return { status: 'error', error: err instanceof Error ? err.message : String(err) };
  }
}
