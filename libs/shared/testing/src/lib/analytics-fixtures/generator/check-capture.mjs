#!/usr/bin/env node
/* eslint-disable no-console -- a command-line script: what it prints is its report. */
// Check the fixtures against a real capture of the beta server's Analytics responses. LOCAL ONLY (NXSAT-943).
//
// The capture holds real user names, document titles and search terms. It never enters the repository, so this
// script needs a folder you pass in, and nothing in CI runs it. What CI runs instead is
// `analytics-fixtures.spec.ts`: the shape manifest this script writes, the byte-for-byte regeneration and the
// vocabulary of allowed strings.
//
//  1. Shape: every field path and value type in a captured response exists in `typical-12m`, and the fixture adds
//     none (`shapeDifferences`, the rule the spec applies: `null` only where the format makes it null).
//     Array lengths are not compared.
//  1b. Requests: each fixture's request equals the captured one, apart from `size: 0` and the time-zone offset.
//  2. Against the non-admin capture, when `<capture>/../nonadmin` exists: each 400 fixture equals the real
//     refusal byte for byte, and the empty fixtures have the shape of the real empty answers.
//  2a. Counts: no number in `typical-12m` equals the captured one at the same place (format fields aside).
//  2c. Figures: totals, other counts, metrics, range buckets and bucket sums are at least 25% from the real ones.
//  2b. Generator literals: no number from 100 up in `make-fixtures.mjs` appears anywhere in a capture.
//  3. Leaks: no string from either capture, nor any token in one, appears in any fixture, ignoring case, except
//     platform words that ship with Nuxeo (allow-list below). Prints counts, and fixture strings only.
//
// With --write-shape it also writes `shape.json`: per captured file, its field paths and value types. Paths are
// object keys, never values, and the shape check above makes them the same set as the fixtures' own paths, so the
// manifest says nothing the fixtures do not already show.
//
// Usage: node generator/check-capture.mjs --capture <dir with the admin capture> [--write-shape]
// Exit: 0 clean, 1 findings, 2 usage.

import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { responsePaths, shapeDifferences } from './response-paths.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = resolve(HERE, '..');
const captureArg = process.argv.indexOf('--capture');
if (captureArg < 0 || !process.argv[captureArg + 1]) {
  console.error('usage: node check-capture.mjs --capture <dir> [--write-shape]');
  process.exit(2);
}
const CAPTURE = resolve(process.argv[captureArg + 1]);
// A missing or unreadable input is a usage error (exit 2), never a finding (exit 1): pre-PR review round 3.
const usage = (msg) => {
  console.error(msg);
  process.exit(2);
};
if (!existsSync(CAPTURE) || !statSync(CAPTURE).isDirectory()) usage('--capture must name a folder');

const load = (f) => {
  try {
    return JSON.parse(readFileSync(f, 'utf8'));
  } catch (e) {
    // The error's name only: a JSON parse message quotes the file's text, which may be real data.
    return usage(`cannot read ${f}: ${e.code ?? e.name}`);
  }
};
const jsonFiles = (d) => readdirSync(d).filter((f) => f.endsWith('.json') && !f.startsWith('_'));
const paths = responsePaths;

// Every capture file must be { request: { method, path }, status, response } before anything reads it: a malformed
// one is a usage error, not a finding and not a crash (pre-PR review round 6). Names the file, never its content.
for (const dir of [CAPTURE, join(dirname(CAPTURE), 'nonadmin')].filter((d) => existsSync(d)))
  for (const file of jsonFiles(dir)) {
    const c = load(join(dir, file));
    const ok =
      c &&
      typeof c === 'object' &&
      typeof c.request?.method === 'string' &&
      typeof c.request?.path === 'string' &&
      Number.isInteger(c.status) &&
      'response' in c;
    if (!ok)
      usage(
        `${join(dir, file)}: not a capture file ({ request: { method, path }, status, response })`,
      );
  }

let findings = 0;
const report = (msg) => {
  findings++;
  console.log(`  ✗ ${msg}`);
};

// 1. Shape, against the typical scenario (the empty and error scenarios cannot have every path).
console.log('Shape: typical-12m vs beta capture');
const typicalDir = join(FIXTURES, 'typical-12m');
// Every typical-12m fixture needs a captured counterpart, or none of the comparisons below ever looks at it
// (round 8: a capture without R4b, the document lookup, came back clean).
for (const file of jsonFiles(typicalDir))
  if (!existsSync(join(CAPTURE, file)))
    report(`typical-12m/${file}: no captured response to compare with`);
for (const file of jsonFiles(CAPTURE)) {
  const fixtureFile = join(typicalDir, file);
  if (!existsSync(fixtureFile)) {
    report(`${file}: no fixture`);
    continue;
  }
  // The same rule as the spec: every captured path and type, no more, `null` only where the format makes it null.
  const fixture = load(fixtureFile);
  const bad = shapeDifferences(fixture.response, paths(load(join(CAPTURE, file)).response), {
    exact: true,
    request: fixture.request.body,
  });
  if (bad.length) bad.forEach((b) => report(`${file}: ${b}`));
  else console.log(`  ✓ ${file}`);
}

// Against the non-admin capture: a 400 fixture must equal the real refusal exactly, and an empty fixture must have
// the shape of the real empty answers (audit_wf and MIME types came back empty for the non-admin).
const NONADMIN = join(dirname(CAPTURE), 'nonadmin');
if (existsSync(NONADMIN)) {
  console.log('\nAgainst the non-admin capture');
  for (const file of jsonFiles(join(FIXTURES, 'errors'))) {
    const fix = load(join(FIXTURES, 'errors', file));
    if (fix.status !== 400) continue;
    const real = existsSync(join(NONADMIN, file)) && load(join(NONADMIN, file));
    if (!real || real.status !== 400) report(`errors/${file}: no captured 400 to compare with`);
    else if (JSON.stringify(real.response) !== JSON.stringify(fix.response))
      report(`errors/${file}: body differs from the captured 400`);
    else console.log(`  ✓ errors/${file} equals the real 400`);
  }
  for (const file of [
    'R3-mime-types.json',
    'W2-avg-workflow-length.json',
    'W3-initiators.json',
    'W4-actions-per-user.json',
    'W5-avg-task-duration.json',
  ]) {
    // Paths and value types, by the same exact rule as the typical-12m shape check: a string where the real
    // empty answer has null is drift too (PR review: the path-only comparison missed it).
    const empty = load(join(FIXTURES, 'empty-30d', file));
    const diff = shapeDifferences(empty.response, paths(load(join(NONADMIN, file)).response), {
      exact: true,
      request: empty.request.body,
    });
    if (diff.length)
      report(`empty-30d/${file}: shape differs from the real empty answer: ${diff.join(', ')}`);
    else console.log(`  ✓ empty-30d/${file} has the real empty shape`);
  }
} else console.log('\n(no non-admin capture: error and empty fixtures not compared)');

// Empty and error scenarios: same top-level shape where present.
for (const scenario of ['empty-30d', 'errors']) {
  const dir = join(FIXTURES, scenario);
  for (const file of jsonFiles(dir)) {
    const f = load(join(dir, file));
    if (f.status === 200 && !existsSync(join(CAPTURE, file)))
      report(`${scenario}/${file}: no capture to compare with`);
  }
}

// Requests: each typical-12m fixture records the request Web UI sends. Compared with the captured one, the only
// differences allowed are Satori's `size: 0` and the time-zone offset (the fixtures are in UTC). The R4b query holds
// real document ids, so only its parameter names, `pageSize` and the start of the NXQL are compared, never printed.
console.log('\nRequests: typical-12m vs beta capture');
const withoutZone = (v) =>
  JSON.parse(JSON.stringify(v ?? null, (k, x) => (k === 'time_zone' ? '<offset>' : x)));
for (const file of jsonFiles(CAPTURE)) {
  const fixtureFile = join(typicalDir, file);
  if (!existsSync(fixtureFile)) continue;
  const real = load(join(CAPTURE, file)).request;
  const fix = load(fixtureFile).request;
  const url = new URL(`http://capture${real.path}`);
  const bad = [];
  if (real.method !== fix.method) bad.push(`method ${fix.method}, the capture sent ${real.method}`);
  if (url.pathname !== fix.path) bad.push(`path ${fix.path}, the capture sent ${url.pathname}`);
  const realParams = [...url.searchParams.keys()].sort().join(',');
  const fixParams = Object.keys(fix.params ?? {})
    .sort()
    .join(',');
  if (realParams !== fixParams)
    bad.push(`query parameters ${fixParams || 'none'}, the capture sent ${realParams || 'none'}`);
  if (url.searchParams.has('pageSize') && url.searchParams.get('pageSize') !== fix.params?.pageSize)
    bad.push('pageSize differs');
  if (
    url.searchParams.has('query') &&
    !url.searchParams.get('query').startsWith(fix.params?.query?.split('(')[0] ?? '\u0000')
  )
    bad.push('the NXQL differs');
  if (real.body !== undefined || fix.body !== undefined) {
    const { size, ...rest } = fix.body ?? {};
    if (size !== 0) bad.push('the fixture body does not send size: 0');
    if (JSON.stringify(withoutZone(rest)) !== JSON.stringify(withoutZone(real.body)))
      bad.push('body differs from the captured one');
  }
  if (bad.length) bad.forEach((b) => report(`${file}: ${b}`));
  else console.log(`  ✓ ${file}`);
}

// 2a. Counts. A number in `typical-12m` must not equal the captured one at the same place: totals, bucket counts,
// "other" counts and metrics are the beta server's own figures, and copying one into the generator by hand passes
// every other check (pre-PR review round 5, NXSAT-943: 33 such numbers had been). Not compared: numbers up to 10,
// which collide by chance; the 10,000 search cap; and fields that are format, not data (bucket keys and range
// bounds, page sizes, shard and timing fields). Prints paths only.
console.log('\nCounts: typical-12m vs beta capture');
const FORMAT_NUMBER =
  /(\.key|\.from|\.to|maxPageSize|pageSize|resultsCountLimit|_shards|\.took|pageIndex|pageCount)$/;
const numbersAt = (v, p = '$', out = new Map()) => {
  if (typeof v === 'number') out.set(p, v);
  else if (Array.isArray(v)) v.forEach((x, i) => numbersAt(x, `${p}[${i}]`, out));
  else if (v && typeof v === 'object')
    for (const [k, x] of Object.entries(v)) numbersAt(x, `${p}.${k}`, out);
  return out;
};
for (const file of jsonFiles(CAPTURE)) {
  const fixtureFile = join(typicalDir, file);
  if (!existsSync(fixtureFile)) continue;
  const real = numbersAt(load(join(CAPTURE, file)).response);
  const same = [...numbersAt(load(fixtureFile).response)].filter(
    ([p, n]) => n > 10 && n !== 10000 && !FORMAT_NUMBER.test(p) && real.get(p) === n,
  );
  if (same.length)
    report(
      `${file}: ${same.length} number(s) equal the captured ones, at ${[
        ...new Set(same.map(([p]) => p.replace(/\[\d+\]/g, '[]'))),
      ].join(', ')}`,
    );
  else console.log(`  ✓ ${file}`);
}

// 2c. Figures not merely different, but far. The headline figures of each answer (its total, its "other" count,
// its metric, every range bucket, and the sum of each bucket list) must be at least 25% away from the captured
// ones, so a real distribution nudged by a few percent cannot pass as made up (pre-PR review round 7: S4, S5 and the
// search total were within 3-19%). The 10,000 cap is format and is skipped; so are figures of 10 or less. Histogram
// and terms bucket counts are drawn at random by the generator, and 2a covers them. Prints paths only.
console.log('\nFigures: typical-12m at least 25% from the beta capture');
const FIGURE = /(\.hits\.total\.value|\.sum_other_doc_count|\.metrics\.value|\.totalSize)$/;
const figuresOf = (fileJson) => {
  const out = new Map();
  for (const [p, n] of numbersAt(fileJson.response)) if (FIGURE.test(p)) out.set(p, n);
  const by = fileJson.response?.aggregations?.by;
  if (Array.isArray(by?.buckets)) {
    out.set(
      'sum of $.aggregations.by.buckets[].doc_count',
      by.buckets.reduce((t, b) => t + (b.doc_count ?? 0), 0),
    );
    if (fileJson.request?.body?.aggs?.by?.range)
      by.buckets.forEach((b, i) =>
        out.set(`$.aggregations.by.buckets[${i}].doc_count`, b.doc_count),
      );
  }
  return out;
};
for (const file of jsonFiles(CAPTURE)) {
  const fixtureFile = join(typicalDir, file);
  if (!existsSync(fixtureFile)) continue;
  const real = figuresOf(load(join(CAPTURE, file)));
  const near = [...figuresOf(load(fixtureFile))].filter(([p, n]) => {
    const r = real.get(p);
    return (
      typeof r === 'number' &&
      r > 10 &&
      n > 10 &&
      r !== 10000 &&
      n !== 10000 &&
      Math.abs(n - r) < 0.25 * r
    );
  });
  if (near.length)
    report(
      `${file}: ${near.length} figure(s) within 25% of the captured ones, at ${[
        ...new Set(near.map(([p]) => p.replace(/\[\d+\]/g, '[]'))),
      ].join(', ')}`,
    );
  else console.log(`  ✓ ${file}`);
}

// 2b. Generator literals (code only; comments are skipped). A real figure kept as a constant in the generator (`docs - 153`), or moved to another
// path, passes 2a. So every number written in `make-fixtures.mjs` from 100 up must not appear anywhere in either
// capture, apart from format constants: HTTP statuses, page and result limits, and the search-range bounds Web UI
// itself defines (pre-PR review round 6, NXSAT-943). Below 100 chance collisions with real bucket counts are too
// common to mean anything; 2a covers those at their own path. Prints line numbers only.
console.log('\nGenerator literals: make-fixtures.mjs vs both captures');
const FORMAT_LITERAL = new Set([200, 201, 400, 500, 1000, 1001, 10000]);
const capturedNumbers = new Set();
const allNumbers = (v) => {
  if (typeof v === 'number') capturedNumbers.add(v);
  else if (v && typeof v === 'object') Object.values(v).forEach(allNumbers);
};
for (const dir of [CAPTURE, NONADMIN].filter((d) => existsSync(d)))
  for (const file of jsonFiles(dir)) allNumbers(load(join(dir, file)).response);
const literalLines = readFileSync(join(HERE, 'make-fixtures.mjs'), 'utf8')
  .split('\n')
  .flatMap((line, i) =>
    [
      ...(/^\s*(\/\*|\*)/.test(line) ? '' : line.replace(/\/\/.*$/, '')).matchAll(
        /(?<![\w.])\d[\d_]*(?![\w.])/g,
      ),
    ]
      .map((m) => Number(m[0].replaceAll('_', '')))
      .filter((n) => n >= 100 && !FORMAT_LITERAL.has(n) && capturedNumbers.has(n))
      .map(() => i + 1),
  );
if (literalLines.length)
  report(
    `make-fixtures.mjs: a number equal to a captured one, on line(s) ${[...new Set(literalLines)].join(', ')}`,
  );
else console.log('  ✓ no generator number from 100 up appears in a capture');

// 2. Leaks.
// Every captured string is checked, with no exemption by pattern, token by token: a token is a run of letters and
// digits, so "-", ".", "@", "_", ":" and "/" separate tokens and an e-mail address, a path or a dotted name is
// caught by its parts. Comparison ignores case, so "jane" in a fixture is caught by a captured "Jane". A whole
// string needs no comparison of its own: it can only match if each of its tokens does. Not compared: tokens shorter
// than 3 characters, tokens made only of digits (counts, years, hours) and the digit runs of an ISO date
// ("01t10", "000z"). Pre-PR review round 2, NXSAT-943: whole-string patterns such as "between .*" and "Pages .*"
// used to exempt everything after the platform words, and the comparison was case-sensitive.
// Letters and digits of any script (round 8: an ASCII-only split made a Cyrillic or CJK title yield no token at
// all, and cut accented names to fragments). A token with a non-ASCII letter counts from 2 characters, since two
// CJK characters are already a word.
const tokensOf = (s) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(
      (t) =>
        ([...t].some((c) => c.codePointAt(0) > 0x7f) ? t.length >= 2 : t.length >= 3) &&
        !/^\d+([tz]\d*)?$/.test(t),
    );
// Keys as well as values (pre-PR review round 5): a workflow variable or a custom field is named by a key, and
// `--write-shape` copies keys into `shape.json`, which is scanned below with the fixtures.
const tokensInto = (set) => {
  const walk = (v) => {
    if (typeof v === 'string') for (const t of tokensOf(v)) set.add(t);
    else if (v && typeof v === 'object')
      for (const [k, x] of Object.entries(v)) {
        if (!Array.isArray(v)) for (const t of tokensOf(k)) set.add(t);
        walk(x);
      }
  };
  return walk;
};
const capturedTokens = new Set();
const collect = tokensInto(capturedTokens);
for (const dir of [CAPTURE, NONADMIN].filter((d) => existsSync(d))) {
  // The whole file: a real value can sit in a captured request (an id in the R4b NXQL) as well as in a response.
  for (const file of jsonFiles(dir)) collect(load(join(dir, file)));
}

const fixtureTokens = new Set();
const collectFixture = tokensInto(fixtureTokens);
// shape.json is committed too: its keys are captured paths. Scanned as it is on disk and, with --write-shape, as it
// is about to be written, so a new captured key is checked in the run that would commit it (pre-PR review round 6).
const WRITE_SHAPE = process.argv.includes('--write-shape');
const newShape = {};
if (WRITE_SHAPE)
  for (const file of jsonFiles(CAPTURE).sort()) {
    const entries = [...paths(load(join(CAPTURE, file)).response)].map(([p, types]) => [
      p,
      [...types].sort(),
    ]);
    newShape[file.replace(/\.json$/, '')] = Object.fromEntries(
      entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    );
  }
if (existsSync(join(FIXTURES, 'shape.json'))) collectFixture(load(join(FIXTURES, 'shape.json')));
collectFixture(newShape);
for (const scenario of readdirSync(FIXTURES, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)) {
  const dir = join(FIXTURES, scenario);
  for (const file of jsonFiles(dir)) collectFixture(load(join(dir, file)));
}
// Nuxeo vocabulary that appears in requests and records on every server, lower case, one token each.
// Named one by one: a pattern such as `[A-Z][A-Za-z]+` here once exempted every capitalised real title word and
// search term (pre-PR review, NXSAT-943). A new platform word that collides is added to this list, by hand, after
// checking it ships with Nuxeo (a type, field, event, label, operator or MIME part). Never add a word only because
// it collides. The words after "wordprocessingml" are the Web UI's request vocabulary (methods, paths, audit field
// names), then the words of the fixture names themselves ("R4b-top-downloads", "satori-R6-created-per-day"), which
// each captured file also records. Two plain English words are here because platform labels use them: "and"
// ("between 10 and 50") and "user" (the made-up "user-01" ids, and ACL entries' own prefix). The words after
// "satori" are keys: the OpenSearch answer, Nuxeo's document and page-provider JSON, the fixture envelope, and the
// variables of the two default workflow models. A custom model's or field's key is not here, so it is caught.
const VOCAB = new Set(
  `
  note folder file files picture workspace workspaces workspaceroot userprofile favorites templatebasedfile
  collection templatesource video domain root sectionroot templateroot section default project validated approved
  deleted gte document documents workflow workflows exception dublincore common uid versionable commentable
  paralleldocumentreview serialdocumentreview select from where invalid doc download view search defaults terms
  validation validate ended afterworkflowfinish afterworkflowstarted afterworkflowtaskended content modified
  created creator ecm primarytype uuid eventdate eventid audit nuxeo all sample saved plain api workflowmodel graph
  index submitted java lang illegalargumentexception advanced picker application image text audio pdf octet stream
  pages page first after less than more between result and user trash trashed title task give opinion
  chooseparticipants consolidate month week day hour yyyy expired parentid nxql currentpageindex queryparams jpeg
  png mp4 mpeg msword freemarker vnd oasis opendocument openxmlformats officedocument wordprocessingml
  get post site execute docuuid extended pageprovidername pageindex resultscount searchdocumentmodel properties
  fulltext searchfields workflowinitiator taskactor taskname timesincewfstarted timesincetaskstarted
  total types mime type top downloads r4b creators per provider results count filters models avg length
  initiators actions duration satori
  name range startdate enddate request method path body query bool must lte aggs metrics cardinality field status
  response took timed out shards successful skipped failed hits value relation max score aggregations size error
  upper bound sum other buckets key term date histogram interval format min time zone bounds string params ranges
  repository isproxy istrashed isversion isrecord haslegalhold changetoken state parentref ischeckedout
  retainuntil isunderretentionorlegalhold lastmodified facets schemas prefix downloadreason entity null pagesize
  ispaginable maxpagesize resultscountlimit currentpagesize currentpageoffset numberofpages
  ispreviouspageavailable isnextpageavailable islastpageavailable issortable haserror errormessage totalsize
  pagecount entries message workflowmodelname initiator attacheddocumentids variables graphresource modelname
  end initiatorcomment participants review validationorreview
  `
    .split(/\s+/)
    .filter(Boolean),
);
const leaked = [...capturedTokens].filter((t) => fixtureTokens.has(t) && !VOCAB.has(t));
console.log(`\nLeaks: ${capturedTokens.size} captured tokens checked, ignoring case`);
// Safe to print: a leaked string or token is by definition in a fixture, and every fixture string was written by
// make-fixtures.mjs. A real leak would show up here as a name, title or id, and must be fixed in the generator.
if (leaked.length)
  report(
    `${leaked.length} captured value(s) appear in the fixtures: ${leaked.map((s) => JSON.stringify(s)).join(', ')}`,
  );
else console.log('  ✓ none of them appears in any fixture');

if (WRITE_SHAPE) {
  // Only from a clean run: the new shape's keys were leak-checked above, with everything else.
  if (findings) console.log('\nshape.json NOT written: fix the findings first');
  else {
    writeFileSync(join(FIXTURES, 'shape.json'), `${JSON.stringify(newShape, null, 2)}\n`);
    console.log(`\nWrote shape.json (${Object.keys(newShape).length} responses)`);
  }
}

console.log(findings ? `\n${findings} finding(s)` : '\nclean');
process.exit(findings ? 1 : 0);
