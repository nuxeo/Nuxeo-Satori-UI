#!/usr/bin/env node
/* eslint-disable no-console -- a command-line probe: what it prints is its report. */
/**
 * Does this Nuxeo answer the Analytics requests the beta server answers? (NXSAT-943)
 *
 * Replays the classic Web UI's Administration > Analytics requests: the workflow model list and the
 * 19 `/site/es` searches (with Satori's `size: 0`). It does not send R4b, the NXQL title lookup on
 * `/api/v1/search`, which is the ordinary search API and not the passthrough. Each answer is checked
 * three ways:
 *
 *  1. HTTP 200. A missing `/site/es` passthrough is a 404 on every search; that is the shared
 *     `nuxeo` container today, and running this against it is the negative control.
 *  2. It has every path the `empty-30d` fixture has: what the beta server returns even when there is
 *     no data (`aggregations.by.buckets`, `aggregations.metrics.value`, `hits.total`…). So a 200 that
 *     drops the aggregations fails.
 *  3. It adds no field path or value type the beta server's response lacks (`shape.json`, beside the
 *     Analytics fixtures). Not equality: a local server with little data has empty bucket lists, so
 *     it cannot show every path the capture had.
 *
 * Read-only: it POSTs searches and GETs the workflow models. It prints statuses and bucket counts
 * only, never a value, so nothing from the server's data reaches the terminal.
 *
 * Credentials come from NUXEO_USER and NUXEO_PASS only, with no default.
 *
 *   node scripts/analytics-passthrough-probe.mjs [--base http://localhost:8081/nuxeo] [--from YYYY-MM-DD] [--to YYYY-MM-DD]
 *
 * Exit: 0 every request sent answered 200 in the beta shape, 1 at least one did not, 2 usage or credentials.
 * Setup of a Nuxeo that passes: docs/opensearch-setup.md, "The /site/es passthrough".
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { basicAuthorization, nuxeoCredentialsOrExit } from './beta-harness/nuxeo-credentials.mjs';
import {
  responsePaths,
  shapeDifferences,
} from '../libs/shared/testing/src/lib/analytics-fixtures/generator/response-paths.mjs';
import { widgetRequests } from '../libs/shared/testing/src/lib/analytics-fixtures/generator/web-ui-requests.mjs';

const FIXTURES = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'libs/shared/testing/src/lib/analytics-fixtures',
);
const TIMEOUT_MS = 30_000;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

function usage(message) {
  console.error(`error: ${message}`);
  console.error(
    'usage: node scripts/analytics-passthrough-probe.mjs [--base <url>/nuxeo] [--from YYYY-MM-DD] [--to YYYY-MM-DD]',
  );
  process.exit(2);
}

function parseArgs(argv) {
  const args = { base: 'http://localhost:8081/nuxeo' };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const value = argv[++i];
    if (value === undefined || value.startsWith('--')) usage(`${flag} needs a value`);
    if (flag === '--base') args.base = value;
    else if (flag === '--from') args.from = value;
    else if (flag === '--to') args.to = value;
    else usage(`unknown argument ${flag}`);
  }
  let url;
  try {
    url = new URL(args.base);
  } catch {
    // Not echoed: what was typed may hold a password.
    usage('--base is not a URL');
  }
  // Credentials come from NUXEO_USER / NUXEO_PASS only. A user or password in the URL would be printed, by this
  // script and by every fetch error, so it is refused (pre-PR review round 4, NXSAT-943).
  if (url.username || url.password)
    usage('--base must not hold a user or password: set NUXEO_USER and NUXEO_PASS instead');
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !local)
    usage('--base must be https unless it is localhost: credentials go with every request');
  args.base = url.href.replace(/\/+$/, '');
  const today = new Date();
  const yearAgo = new Date(today);
  yearAgo.setUTCFullYear(today.getUTCFullYear() - 1);
  args.to ??= today.toISOString().slice(0, 10);
  args.from ??= yearAgo.toISOString().slice(0, 10);
  // A real calendar day: 2026-02-30 matches the pattern, and the server answers it with a 500 on every search,
  // which would read as a failing server rather than a typo (pre-PR review round 5).
  // A month or day out of range (2026-99-01) makes an invalid Date, whose toISOString() throws: test it first, so
  // the answer is a usage error, not a stack trace (PR review).
  const realDay = (d) => {
    const t = ISO_DAY.test(d) ? Date.parse(`${d}T00:00:00Z`) : NaN;
    return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === d;
  };
  if (!realDay(args.from) || !realDay(args.to))
    usage('--from and --to must be real days, YYYY-MM-DD');
  if (args.from >= args.to) usage('--from must be before --to');
  return args;
}

// A workflow model's variables are its own (beta finding F11: `index` exists only on SerialDocumentReview), and a
// server with other models installed has other variables. Their names are data, not shape.
const PER_MODEL = /^\$\.entries\[\]\.variables\./;

/** The paths the beta server returns for `name` even with no data: those of the `empty-30d` fixture. */
function pathsOnAnEmptyServer(name) {
  const fixture = JSON.parse(readFileSync(join(FIXTURES, 'empty-30d', `${name}.json`), 'utf8'));
  return responsePaths(fixture.response).keys();
}

async function send(authorization, method, url, body) {
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: authorization,
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
    redirect: 'manual', // never follow a redirect to a login page with the credentials
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  return { status: res.status, json };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const authorization = basicAuthorization(
    nuxeoCredentialsOrExit('to probe the Analytics requests'),
  );
  const shape = JSON.parse(readFileSync(join(FIXTURES, 'shape.json'), 'utf8'));
  const range = { startDate: args.from, endDate: args.to };
  let failed = 0;

  async function probe(name, method, path, body) {
    let result;
    try {
      result = await send(authorization, method, `${args.base}${path}`, body);
    } catch (e) {
      failed++;
      console.log(
        `  ✗ ${name.padEnd(28)} ${e.name === 'TimeoutError' ? `timeout after ${TIMEOUT_MS} ms` : e.message}`,
      );
      return undefined;
    }
    const problems = [];
    if (result.status !== 200) problems.push(`HTTP ${result.status}`);
    else if (result.json === undefined) problems.push('not JSON');
    else {
      problems.push(
        ...shapeDifferences(result.json, shape[name] ?? {}, {
          required: pathsOnAnEmptyServer(name),
          ignore: PER_MODEL,
          request: body, // where an average may be null: a count never is
        }),
      );
      // A range bucket may lack `from` or `to` (an open range), so the shape check cannot pin them: the request can.
      const ranges = body?.aggs?.by?.range?.ranges;
      const got = result.json?.aggregations?.by?.buckets;
      if (
        ranges &&
        JSON.stringify(got?.map(({ doc_count: _, ...rest }) => rest)) !== JSON.stringify(ranges)
      )
        problems.push('range buckets differ from the ranges the request asks for');
      // The shape check stops at hits.hits[], so a server ignoring `size: 0` and returning raw records would pass
      // it. Every search sends size 0, so every answer must carry none (PR review).
      const hits = result.json?.hits?.hits;
      if (method === 'POST' && !(Array.isArray(hits) && hits.length === 0))
        problems.push(
          'hits.hits is not an empty list: the server returned index records for size 0',
        );
    }
    const buckets = result.json?.aggregations?.by?.buckets?.length;
    const detail = buckets === undefined ? '' : ` (${buckets} buckets)`;
    if (problems.length) {
      failed++;
      console.log(
        `  ✗ ${name.padEnd(28)} ${problems.slice(0, 3).join('; ')}${problems.length > 3 ? ` (+${problems.length - 3})` : ''}`,
      );
    } else console.log(`  ✓ ${name.padEnd(28)} 200${detail}`);
    return result.json;
  }

  console.log(`Probing ${args.base} for ${args.from} to ${args.to}\n`);
  const models = await probe('W1-workflow-models', 'GET', '/api/v1/workflowModel');
  const workflow = models?.entries?.[0]?.name;
  if (!workflow) console.log('  (no workflow model: W2-W5 not sent)');
  // The offset Web UI sends is the browser's; the probe sends UTC, which changes bucket edges, not the shape.
  for (const [name, req] of widgetRequests(range, workflow, '+00:00')) {
    await probe(name, 'POST', `/site/es/${req.index}/_search`, {
      size: 0,
      query: req.query,
      aggs: req.aggs,
    });
  }
  console.log(
    failed
      ? `\n${failed} request(s) not answered in the beta shape`
      : '\nEvery request answered 200 in the beta shape',
  );
  return failed ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
