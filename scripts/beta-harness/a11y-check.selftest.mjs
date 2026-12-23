#!/usr/bin/env node
/**
 * Controls for `a11y-check.mjs` and `h.a11yCheck` — proof that each decision in them can fail.
 *
 * `CLAUDE.md`: a gate is not evidence until you have seen it fail on purpose. These controls come
 * in pairs for that reason: for each thing the helper must do there is a case where it does it and
 * a case where it must not.
 *
 * Two layers:
 *
 *   1. **Fake scout, no browser, no install.** Always runs. Proves the decisions: not installed is
 *      a visible skip and not a pass, the wrong version is refused, the provider is mock unless
 *      asked (even with `AWS_PROFILE` set), the keyboard walk is off unless asked, findings are
 *      counted and written, a scan that throws is a failed check, and findings never become checks.
 *   2. **The real engine, on a page with known violations.** Runs only when
 *      `@hylandsoftware/a11y-scout`, `@playwright/test` and Chromium are installed; otherwise it
 *      says so and is not counted as a pass. A control that never runs is the failure mode this
 *      file exists to prevent, so the message is loud.
 *
 * Usage:  node scripts/beta-harness/a11y-check.selftest.mjs
 */

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  PINNED_A11Y_SCOUT,
  countBySeverity,
  isPackageMissing,
  describeCounts,
  describeObservation,
  splitFindings,
  loadScout,
  runA11yCheck,
} from './a11y-check.mjs';
import { createHelpers } from './helpers.mjs';

const workspace = mkdtempSync(join(tmpdir(), 'a11y-check-selftest-'));
let passed = 0;
const failures = [];

async function control(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  ok    ${name}`);
  } catch (err) {
    failures.push(name);
    console.log(`  FAIL  ${name}\n        ${err instanceof Error ? err.message : err}`);
  }
}

/** A scout that records how it was called, so the controls can inspect the decisions. */
function fakeScout({ findings = [], throws = null, envProvider = 'real' } = {}) {
  const calls = { provider: [], scan: [] };
  return {
    calls,
    // Like scout: an explicit provider wins; otherwise the environment decides, and `envProvider:
    // 'mock'` is what A11Y_LLM_PROVIDER=mock or missing credentials produce.
    createLlmProvider: (opts) => {
      calls.provider.push(opts);
      const kind = opts.provider ?? envProvider;
      return { kind, isMock: kind === 'mock' };
    },
    createPlaywrightPageDriver: (page) => ({ page }),
    scanPage: async (opts) => {
      calls.scan.push(opts);
      if (throws) throw new Error(throws);
      return { findings, evidence: {}, passes: [{}, {}], inapplicable: [{}] };
    },
  };
}

const page = { url: () => 'http://localhost:4200/#/browse' };
const pinned = async () => PINNED_A11Y_SCOUT;
const args = (over = {}) => ({
  page,
  outDir: workspace,
  slug: '01-shot',
  version: pinned,
  ...over,
});

console.log('a11y-check controls — fake scout');

await control('not installed is a skip with the install command, and writes nothing', async () => {
  const before = readdirSync(workspace).length;
  const r = await runA11yCheck(args({ load: async () => null }));
  assert.equal(r.status, 'skipped');
  assert.match(r.reason, /not installed/);
  assert.match(r.reason, /npm install --no-save/);
  assert.equal(readdirSync(workspace).length, before);
});

await control('a different scout version is refused, and so is an unreadable one', async () => {
  for (const found of ['0.4.0', '0.5.1', null]) {
    const r = await runA11yCheck(
      args({ load: async () => fakeScout(), version: async () => found }),
    );
    assert.equal(r.status, 'skipped', `version ${found}`);
    assert.match(r.reason, new RegExp(found ?? 'unknown'));
  }
});

await control(
  'the provider is mock by default, even with AWS_PROFILE and A11Y_HAIP_MOCK unset',
  async () => {
    const scout = fakeScout();
    await runA11yCheck(args({ load: async () => scout, env: { AWS_PROFILE: 'some-profile' } }));
    assert.deepEqual(scout.calls.provider, [{ provider: 'mock' }]);
  },
);

await control('the provider follows the environment only when AI is asked for', async () => {
  const viaOption = fakeScout();
  await runA11yCheck(args({ load: async () => viaOption, options: { ai: true }, env: {} }));
  assert.deepEqual(viaOption.calls.provider, [{}]);
  const viaEnv = fakeScout();
  await runA11yCheck(args({ load: async () => viaEnv, env: { A11Y_AI: '1' } }));
  assert.deepEqual(viaEnv.calls.provider, [{}]);
  // The option wins over the environment in both directions.
  const off = fakeScout();
  await runA11yCheck(
    args({ load: async () => off, options: { ai: false }, env: { A11Y_AI: '1' } }),
  );
  assert.deepEqual(off.calls.provider, [{ provider: 'mock' }]);
});

await control('the keyboard walk and focus checks are off by default, on when asked', async () => {
  const off = fakeScout();
  await runA11yCheck(args({ load: async () => off, env: {} }));
  assert.equal(off.calls.scan[0].keyboard, false);
  assert.equal(off.calls.scan[0].focusChecks, false);
  const on = fakeScout();
  await runA11yCheck(args({ load: async () => on, options: { keyboard: true }, env: {} }));
  assert.equal(on.calls.scan[0].keyboard, true);
  assert.equal(on.calls.scan[0].focusChecks, true);
  const viaEnv = fakeScout();
  await runA11yCheck(args({ load: async () => viaEnv, env: { A11Y_KEYBOARD: '1' } }));
  assert.equal(viaEnv.calls.scan[0].keyboard, true);
});

await control(
  'findings are counted by severity and written with the engine that produced them',
  async () => {
    const scout = fakeScout({
      findings: [
        { severity: 'blocker' },
        { severity: 'blocker' },
        { severity: 'severe' },
        { severity: 'odd' },
      ],
    });
    const r = await runA11yCheck(args({ load: async () => scout, slug: '02-counted' }));
    assert.equal(r.status, 'scanned');
    assert.equal(r.total, 4);
    assert.deepEqual(r.counts, { blocker: 2, severe: 1, odd: 1 });
    assert.equal(describeCounts(r.counts), 'blocker 2, severe 1, odd 1');
    const file = JSON.parse(readFileSync(join(workspace, r.file), 'utf8'));
    assert.equal(file.scout, PINNED_A11Y_SCOUT);
    assert.equal(file.node, process.version);
    assert.equal(file.url, 'http://localhost:4200/#/browse');
    assert.equal(file.findings.length, 4);
  },
);

await control('AI coverage is what the provider is, not what was asked for', async () => {
  // asked for AI and got it
  const real = fakeScout();
  const ran = await runA11yCheck(args({ load: async () => real, options: { ai: true }, env: {} }));
  assert.equal(ran.aiReview, true);
  // asked for AI, but the environment resolves to the mock (A11Y_LLM_PROVIDER=mock, no credentials)
  const fallback = fakeScout({ envProvider: 'mock' });
  const fell = await runA11yCheck(
    args({ load: async () => fallback, options: { ai: true }, env: {}, slug: '05-fallback' }),
  );
  assert.equal(fell.aiReview, false, 'a mock provider must not be reported as AI review');
  assert.equal(JSON.parse(readFileSync(join(workspace, fell.file), 'utf8')).aiReview, false);
  // never asked: mock
  const none = await runA11yCheck(args({ load: async () => fakeScout(), env: {} }));
  assert.equal(none.aiReview, false);
  // a provider that does not say what it is is not claimed as AI
  const unknown = {
    ...fakeScout(),
    createLlmProvider: () => ({}),
  };
  const u = await runA11yCheck(args({ load: async () => unknown, options: { ai: true }, env: {} }));
  assert.equal(u.aiReview, false);
});

await control(
  'the helper notes "AI content review not run" when the provider fell back to mock',
  async () => {
    const { h, recorder } = helpersWith({
      load: async () => fakeScout({ envProvider: 'mock' }),
      version: pinned,
      env: {},
    });
    await h.step('browse');
    await h.a11yCheck('browse-list', { ai: true });
    assert.ok(recorder.steps[0].notes.some((n) => /AI content review not run/.test(n)));
  },
);

await control('only the scout itself being absent counts as not installed', () => {
  const missing = (name, from) =>
    Object.assign(new Error(`Cannot find package '${name}' imported from ${from}`), {
      code: 'ERR_MODULE_NOT_FOUND',
    });
  assert.equal(
    isPackageMissing(missing('@hylandsoftware/a11y-scout', '/repo/a11y-check.mjs')),
    true,
  );
  // a missing dependency of an INSTALLED scout: the scout's name is in the importing path
  assert.equal(
    isPackageMissing(
      missing('axe-core', '/repo/node_modules/@hylandsoftware/a11y-scout/dist/index.js'),
    ),
    false,
  );
  assert.equal(isPackageMissing(new Error('boom')), false);
  assert.equal(isPackageMissing(Object.assign(new Error('x'), { code: 'ERR_REQUIRE_ESM' })), false);
  assert.equal(isPackageMissing(undefined), false);
});

await control('zero findings is a scan with no findings, not a skip', async () => {
  const r = await runA11yCheck(args({ load: async () => fakeScout(), slug: '03-clean' }));
  assert.equal(r.status, 'scanned');
  assert.equal(r.total, 0);
  assert.deepEqual(r.counts, {});
});

await control('a scan that throws is an error carrying the cause', async () => {
  const r = await runA11yCheck(args({ load: async () => fakeScout({ throws: 'page closed' }) }));
  assert.equal(r.status, 'error');
  assert.equal(r.error, 'page closed');
});

await control('countBySeverity keeps an unnamed severity visible', () => {
  assert.deepEqual(countBySeverity([{}, { severity: 'major' }]), { unknown: 1, major: 1 });
});

console.log('\nh.a11yCheck — how the result reaches the step record');

function helpersWith(a11y) {
  const recorder = { steps: [], consoleErrors: [] };
  const h = createHelpers(page, workspace, recorder, { a11y });
  return { h, recorder };
}

await control('findings are an observation: recorded on the step, never a check', async () => {
  const { h, recorder } = helpersWith({
    load: async () => fakeScout({ findings: [{ severity: 'blocker' }] }),
    version: pinned,
    env: {},
  });
  await h.step('browse');
  const r = await h.a11yCheck('browse-list');
  assert.equal(r.status, 'scanned');
  const step = recorder.steps[0];
  assert.equal(step.checks.length, 0, 'a finding must not become a check');
  assert.equal(step.a11y.length, 1);
  assert.equal(step.a11y[0].total, 1);
  assert.ok(
    step.notes.some((n) => /AI content review not run/.test(n)),
    'mock must be stated',
  );
  assert.ok(step.notes.some((n) => /keyboard, focus and reflow checks not run/.test(n)));
});

await control(
  'not installed leaves a not-run entry in the manifest and a note, not a pass and not a failure',
  async () => {
    const { h, recorder } = helpersWith({ load: async () => null, version: pinned, env: {} });
    await h.step('browse');
    const r = await h.a11yCheck('browse-list');
    assert.equal(r.status, 'skipped');
    const step = recorder.steps[0];
    assert.equal(step.checks.length, 0);
    // "called but could not run" must be distinguishable from "never called" without reading notes
    assert.equal(step.a11y.length, 1);
    assert.equal(step.a11y[0].status, 'not-run');
    assert.equal(step.a11y[0].name, 'browse-list');
    assert.match(step.a11y[0].reason, /not installed/);
    assert.ok(step.notes.some((n) => /did not run/.test(n)));
    const never = helpersWith({ load: async () => null, version: pinned, env: {} });
    await never.h.step('browse');
    assert.equal(
      never.recorder.steps[0].a11y,
      undefined,
      'a step that never called it has no entry',
    );
  },
);

await control('a scan that throws is a failed check on the step', async () => {
  const { h, recorder } = helpersWith({
    load: async () => fakeScout({ throws: 'boom' }),
    version: pinned,
    env: {},
  });
  await h.step('browse');
  await h.a11yCheck('browse-list');
  const [check] = recorder.steps[0].checks;
  assert.equal(check.passed, false);
  assert.match(check.name, /accessibility scan "browse-list" ran/);
  assert.equal(check.detail, 'boom');
});

await control('a scan that throws also leaves an error entry carrying the cause', async () => {
  const { h, recorder } = helpersWith({
    load: async () => fakeScout({ throws: 'boom' }),
    version: pinned,
    env: {},
  });
  await h.step('browse');
  await h.a11yCheck('browse-list');
  assert.deepEqual(recorder.steps[0].a11y, [
    { name: 'browse-list', status: 'error', error: 'boom' },
  ]);
});

console.log('\nthe INDEX line says what was measured, not only what was found');

await control('a scanned line states keyboard and AI status, both ways', () => {
  const base = { name: 'n', status: 'scanned', total: 1, counts: { blocker: 1 }, file: 'f.json' };
  const off = describeObservation({ ...base, keyboard: false, aiReview: false });
  assert.match(off, /blocker 1/);
  assert.match(off, /keyboard walk not run/);
  assert.match(off, /AI review not run \(mock\)/);
  const on = describeObservation({ ...base, keyboard: true, aiReview: true });
  assert.match(on, /keyboard walk ran/);
  assert.match(on, /AI review ran/);
  assert.doesNotMatch(on, /not run/);
});

await control(
  'needs-review findings are counted apart, so they cannot read as confirmed blockers',
  () => {
    // The numbers measured on /#/browse: 7 blockers that axe left incomplete, 2 confirmed `region`s.
    const findings = [
      ...Array.from({ length: 7 }, () => ({ severity: 'blocker', requiresHumanReview: true })),
      { severity: 'severe' },
      { severity: 'severe', requiresHumanReview: false },
    ];
    const split = splitFindings(findings);
    assert.deepEqual(split.counts, { severe: 2 });
    assert.equal(split.needsReview, 7);
    assert.deepEqual(split.needsReviewCounts, { blocker: 7 });
    const line = describeObservation({
      name: 'browse',
      status: 'scanned',
      total: 9,
      ...split,
      file: 'f.json',
      keyboard: false,
      aiReview: false,
    });
    assert.match(line, /severe 2 confirmed/);
    assert.match(line, /7 need review \(blocker 7\)/);
    assert.doesNotMatch(line, /blocker 7 confirmed|^browse — blocker/);
  },
);

await control('only needs-review findings read as no confirmed findings, not as clean', () => {
  const line = describeObservation({
    name: 'n',
    status: 'scanned',
    total: 2,
    counts: {},
    needsReview: 2,
    needsReviewCounts: { blocker: 2 },
    file: 'f.json',
    keyboard: true,
    aiReview: false,
  });
  assert.match(line, /no confirmed findings, 2 need review \(blocker 2\)/);
  assert.doesNotMatch(line, /no findings/);
});

await control('the scan result and the JSON file both carry the split', async () => {
  const scout = fakeScout({
    findings: [{ severity: 'blocker', requiresHumanReview: true }, { severity: 'severe' }],
  });
  const r = await runA11yCheck(args({ load: async () => scout, slug: '04-split' }));
  assert.equal(r.total, 2);
  assert.deepEqual(r.counts, { severe: 1 });
  assert.equal(r.needsReview, 1);
  const file = JSON.parse(readFileSync(join(workspace, r.file), 'utf8'));
  assert.equal(file.needsReview, 1);
  assert.deepEqual(file.needsReviewCounts, { blocker: 1 });
});

await control('a clean scan reads "no findings" and is still tagged with what ran', () => {
  const line = describeObservation({
    name: 'n',
    status: 'scanned',
    total: 0,
    counts: {},
    file: 'f.json',
    keyboard: false,
    aiReview: false,
  });
  assert.match(line, /no findings/);
  assert.match(line, /keyboard walk not run/);
});

await control(
  'a scan that did not run, and one that failed, each say so in their own words',
  () => {
    assert.equal(
      describeObservation({ name: 'n', status: 'not-run', reason: 'not installed' }),
      'n — scan did not run: not installed',
    );
    assert.equal(
      describeObservation({ name: 'n', status: 'error', error: 'boom' }),
      'n — scan failed: boom',
    );
  },
);

console.log('\na11y-check controls — the real engine');

// `loadScout` already returns null when scout is absent; anything else it throws is a broken install
// and must fail this run, not be reported as "not installed" and skipped.
const realScout = await loadScout();
let playwright = null;
try {
  playwright = await import('@playwright/test');
} catch (err) {
  if (!isPackageMissing(err, '@playwright/test')) throw err;
}

/** A browser that cannot launch is a skip with its reason, not an uncaught crash. */
let browser = null;
let launchError = null;
if (realScout && playwright) {
  try {
    browser = await playwright.chromium.launch();
  } catch (err) {
    launchError = err instanceof Error ? err.message.split('\n')[0] : String(err);
  }
}

if (!realScout || !playwright || !browser) {
  console.log(
    '  SKIPPED the real-engine controls: ' +
      (realScout ? '' : '@hylandsoftware/a11y-scout ') +
      (playwright ? '' : '@playwright/test ') +
      (realScout && playwright
        ? `chromium cannot launch (${launchError}; run npx playwright install chromium)`
        : 'not installed') +
      '. These are the controls that prove the scan can go red; the fake-scout ones above\n' +
      '  do not. Install with the command in a11y-check.mjs and run this again before relying on h.a11yCheck.',
  );
} else {
  const real = async (html, name) => {
    const p = await (await browser.newContext()).newPage();
    await p.setContent(html);
    const r = await runA11yCheck({ page: p, outDir: workspace, slug: name });
    const file =
      r.status === 'scanned' ? JSON.parse(readFileSync(join(workspace, r.file), 'utf8')) : null;
    await p.close();
    return { r, rules: new Set((file?.findings ?? []).map((f) => f.ruleId)) };
  };
  try {
    const bad =
      '<!doctype html><html lang="en"><head><title>t</title></head><body><main>' +
      '<img src="x.png"><button></button></main></body></html>';
    const good =
      '<!doctype html><html lang="en"><head><title>t</title></head><body><main><h1>Title</h1>' +
      '<img src="x.png" alt="A chart of monthly sales"><button>Save</button></main></body></html>';
    await control(
      'a page with an image without alt and a nameless button is reported',
      async () => {
        const { r, rules } = await real(bad, '90-bad');
        assert.equal(r.status, 'scanned', r.reason ?? r.error);
        assert.ok(rules.has('image-alt'), `image-alt missing from ${[...rules]}`);
        assert.ok(rules.has('button-name'), `button-name missing from ${[...rules]}`);
      },
    );
    await control('the same page, fixed, is not reported for those rules', async () => {
      const { r, rules } = await real(good, '91-good');
      assert.equal(r.status, 'scanned', r.reason ?? r.error);
      assert.ok(
        !rules.has('image-alt') && !rules.has('button-name'),
        `still reported: ${[...rules]}`,
      );
    });
  } finally {
    await browser.close();
  }
}

rmSync(workspace, { recursive: true, force: true });
console.log(`\n${passed} control(s) passed, ${failures.length} failed`);
if (failures.length) {
  console.log(`failed: ${failures.join('; ')}`);
  process.exit(1);
}
