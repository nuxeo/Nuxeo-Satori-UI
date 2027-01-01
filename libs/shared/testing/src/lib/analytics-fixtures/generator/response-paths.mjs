// Field paths of a JSON response with the value types seen at each, for the fixture shape checks (NXSAT-943).
//
// Array elements merge under `[]`, so `$.aggregations.by.buckets[].key` covers every bucket.
// `$.hits.hits` is not descended: Web UI sends no `size`, so the beta server returned 10 raw index records per
// call that Analytics never reads. Satori sends `size: 0`, so the fixtures carry `hits.hits: []`.

/**
 * @param {unknown} value a parsed JSON response
 * @returns {Map<string, Set<string>>} path → types (`object`, `array`, `string`, `number`, `boolean`, `null`)
 */
export function responsePaths(value, path = '$', out = new Map()) {
  if (path.startsWith('$.hits.hits[]')) return out;
  const type = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
  if (!out.has(path)) out.set(path, new Set());
  out.get(path).add(type);
  if (type === 'array') value.forEach((e) => responsePaths(e, `${path}[]`, out));
  if (type === 'object')
    for (const [k, e] of Object.entries(value)) responsePaths(e, `${path}.${k}`, out);
  return out;
}

/** `max_score` is `null` on every `size: 0` answer, so a fixture cannot show the number the capture held there. */
const NULL_WHENEVER_SIZE_IS_0 = '$.hits.max_score';

/**
 * The paths where an answer to `request` may hold `null` though the capture held another type. Each is null by the
 * format, not by accident: `max_score` whenever `size` is 0, which Satori always sends, and an `avg` metric over no
 * documents (an average of nothing). A `cardinality` or other count is `0` over no documents, never `null`, so its
 * path is not listed (PR 900 review). Anywhere else, a `null` the capture never had is a type change.
 *
 * @param {{ aggs?: object } | undefined} request the search body: its `aggs` say where each `avg` sits
 * @returns {Set<string>}
 */
export function nullablePaths(request) {
  const out = new Set([NULL_WHENEVER_SIZE_IS_0]);
  let level = request?.aggs;
  let at = '$.aggregations';
  while (level) {
    if (level.metrics?.avg) out.add(`${at}.metrics.value`);
    if (!level.by) break;
    at = `${at}.by.buckets[]`;
    level = level.by.aggs; // a sub-aggregation sits beside `terms`, inside `by`
  }
  return out;
}

/**
 * Fields a list element may lack though the capture's merged paths list them: a range bucket has no `from` when
 * its range is open below and no `to` when open above (their values are pinned by the fixture spec's range test),
 * and a workflow model's variables are its own (beta finding F11: `index` exists only on SerialDocumentReview).
 */
const OPTIONAL_IN_ELEMENT = /\[\]\.(from|to)$|^\$\.entries\[\]\.variables\./;

/**
 * Element by element, the captured fields each object in a list must carry. `responsePaths` merges the elements of
 * a list, so one complete sibling would otherwise hide another's missing field (PR 900 review). Required are the
 * captured paths under the element that are not inside a further list; nested lists are checked element by
 * element in turn. An empty list has no elements, so requires nothing.
 */
function elementDifferences(value, captured, skip, path = '$', out = []) {
  if (path.startsWith('$.hits.hits')) return out;
  if (Array.isArray(value)) {
    const el = `${path}[]`;
    const required = [...captured.keys()].filter(
      (p) =>
        p.startsWith(`${el}.`) &&
        !p.slice(el.length).includes('[]') &&
        !OPTIONAL_IN_ELEMENT.test(p) &&
        !skip(p),
    );
    value.forEach((e, i) => {
      if (e === null || typeof e !== 'object' || Array.isArray(e)) return;
      const have = responsePaths(e, el);
      for (const p of required) if (!have.has(p)) out.push(`${path}[${i}] lacks ${p}`);
      elementDifferences(e, captured, skip, el, out);
    });
  } else if (value !== null && typeof value === 'object')
    for (const [k, e] of Object.entries(value))
      elementDifferences(e, captured, skip, `${path}.${k}`, out);
  return out;
}

/**
 * Where `actual` departs from the captured shape.
 *
 * Always: a path the capture lacks, a type the capture never had at that path (`null` only at
 * `nullablePaths(request)`), and a list element without a field the capture's elements carry. With `exact`, also
 * a captured path `actual` lacks, and a captured type `actual` never shows, so a fixture cannot drop a field, or
 * carry only `null` where the server also sent a value.
 * With `required`, every one of those paths must be present (used by the probe: the paths an empty server returns).
 *
 * @param {unknown} response
 * @param {Map<string, Iterable<string>> | Record<string, string[]>} captured path → types
 * @param {{ exact?: boolean, required?: Iterable<string>, ignore?: RegExp, request?: { aggs?: object } }} [options]
 *   `request`: the search body, which says where an `avg` may be null; without it only `max_score` may be
 * @returns {string[]} one line per difference; empty when the shapes agree
 */
export function shapeDifferences(
  response,
  captured,
  { exact = false, required = [], ignore, request } = {},
) {
  const expected = new Map(
    (captured instanceof Map ? [...captured] : Object.entries(captured)).map(([p, t]) => [
      p,
      new Set(t),
    ]),
  );
  const actual = responsePaths(response);
  const skip = (p) => ignore?.test(p) ?? false;
  const nullable = nullablePaths(request);
  const out = [];
  for (const [path, types] of actual) {
    if (skip(path)) continue;
    const want = expected.get(path);
    if (!want) {
      out.push(`extra ${path}`);
      continue;
    }
    for (const t of types) {
      if (want.has(t) || (t === 'null' && nullable.has(path))) continue;
      out.push(`${path}: ${t}, the capture has ${[...want].join('|')}`);
    }
  }
  if (exact) {
    for (const [path, types] of expected) {
      if (skip(path)) continue;
      const have = actual.get(path);
      if (!have) {
        out.push(`missing ${path}`);
        continue;
      }
      for (const t of types) {
        // A metric that may be null must still show its number somewhere: only max_score cannot.
        if (have.has(t) || (path === NULL_WHENEVER_SIZE_IS_0 && have.has('null'))) continue;
        out.push(`${path}: never ${t}, the capture has it`);
      }
    }
  }
  for (const path of required) if (!actual.has(path) && !skip(path)) out.push(`missing ${path}`);
  out.push(...elementDifferences(response, expected, skip));
  return out;
}

/**
 * Where a range aggregation's buckets depart from the ranges its request asked for: one bucket per range, in
 * order, with the same `key`, `from` and `to` (an absent bound stays absent). Compared field by field, so the
 * order a server writes an object's members in does not matter, and never throws on a malformed answer: a
 * `buckets` that is not a list, or a bucket that is not an object, is reported (PR 900 review). A line names
 * the bucket and the field, never the server's value, since the probe prints it.
 *
 * @param {unknown} buckets the answer's `aggregations.by.buckets`
 * @param {{ key?: string, from?: number, to?: number }[]} ranges the request's `aggs.by.range.ranges`
 * @returns {string[]} one line per difference; empty when they agree
 */
export function rangeDifferences(buckets, ranges) {
  if (!Array.isArray(buckets)) return ['range buckets are not a list'];
  const out = [];
  if (buckets.length !== ranges.length)
    out.push(`${buckets.length} range buckets, the request asks for ${ranges.length}`);
  buckets.slice(0, ranges.length).forEach((b, i) => {
    if (b === null || typeof b !== 'object' || Array.isArray(b)) {
      out.push(`range bucket ${i} is not an object`);
      return;
    }
    // The field only, never its value: the probe prints these lines, and a key can be a private name.
    for (const field of ['key', 'from', 'to'])
      if (b[field] !== ranges[i][field])
        out.push(`range bucket ${i}: ${field} differs from the request`);
  });
  return out;
}
