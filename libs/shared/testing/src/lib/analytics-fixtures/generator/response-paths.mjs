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

/**
 * The paths where a fixture may hold `null` though the capture held another type. Each is null by the format, not
 * by accident: a metric over no documents is `null` (an average of nothing), and `max_score` is `null` whenever
 * `size` is 0, which Satori always sends (seen in the beta capture of a `size: 0` request). Anywhere else, a `null`
 * the capture never had is a type change and is reported.
 */
/** `max_score` is `null` on every `size: 0` answer, so a fixture cannot show the number the capture held there. */
const NULL_WHENEVER_SIZE_IS_0 = '$.hits.max_score';

export const NULL_BY_FORMAT = new Set([
  '$.aggregations.metrics.value',
  '$.aggregations.by.buckets[].metrics.value',
  '$.hits.max_score',
]);

/**
 * Where `actual` departs from the captured shape.
 *
 * Always: a path the capture lacks, and a type the capture never had at that path (`null` only at
 * `NULL_BY_FORMAT`). With `exact`, also a captured path `actual` lacks, and a captured type `actual` never shows,
 * so a fixture cannot drop a field, or carry only `null` where the server also sent a value.
 * With `required`, every one of those paths must be present (used by the probe: the paths an empty server returns).
 *
 * @param {unknown} response
 * @param {Map<string, Iterable<string>> | Record<string, string[]>} captured path → types
 * @param {{ exact?: boolean, required?: Iterable<string>, ignore?: RegExp }} [options]
 * @returns {string[]} one line per difference; empty when the shapes agree
 */
export function shapeDifferences(
  response,
  captured,
  { exact = false, required = [], ignore } = {},
) {
  const expected = new Map(
    (captured instanceof Map ? [...captured] : Object.entries(captured)).map(([p, t]) => [
      p,
      new Set(t),
    ]),
  );
  const actual = responsePaths(response);
  const skip = (p) => ignore?.test(p) ?? false;
  const out = [];
  for (const [path, types] of actual) {
    if (skip(path)) continue;
    const want = expected.get(path);
    if (!want) {
      out.push(`extra ${path}`);
      continue;
    }
    for (const t of types) {
      if (want.has(t) || (t === 'null' && NULL_BY_FORMAT.has(path))) continue;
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
  return out;
}
