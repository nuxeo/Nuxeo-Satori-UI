# Analytics fixtures

Made-up Administration > Analytics responses, in the exact format the Nuxeo 2025 beta server returns (NXSAT-943,
for the NXSAT-925 story). Every value is invented. The format is real: each file is one request the classic Web
UI's Analytics page sends, and the response the server gave to it, with the values replaced. The two 500s in
`errors` are the exception: no real 500 was captured, so their bodies follow Nuxeo's exception format and nothing
compares them with a real one.

```ts
import { analyticsFixture } from '@agentic-ui/shared/testing';

const { request, status, response } = analyticsFixture('typical-12m', 'S1-by-page-provider');
```

`response` is `unknown` on purpose. It is JSON from a server: the code under test must check it, not trust a
type the fixture carries. Each call parses the file again, so a spec that mutates a fixture changes nothing for the
next one. Node only (the files are read from disk).

## Scenarios

| Scenario      | Range                    | Files | What it covers                                                                                                                                                                                                                                                                                                                                               |
| ------------- | ------------------------ | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `typical-12m` | 2025-12-30 to 2026-12-30 | 21    | Every widget, with the beta server's shapes and behaviours; the figures are invented                                                                                                                                                                                                                                                                         |
| `empty-30d`   | 2026-12-01 to 2026-12-30 | 20    | Nothing in the period: zero-filled histograms, an empty hourly histogram, range buckets at 0, averages `null`. No `R4b`, because there are no ids to look up                                                                                                                                                                                                 |
| `errors`      | 2026-12-01 to 2026-12-30 | 4     | `R4` and `S1`: the audit index refused with **400** (not 403), as the beta server answers a non-admin. `R2` and `R4b`: a 500 in Nuxeo's exception format, invented (none was captured). These are failures to serve one at a time, not one server state: a client whose `R4` got the 400 never sends `R4b`, so test the `R4b` 500 after `typical-12m`'s `R4` |

The names are the NXSAT-925 widget ids: `R` repository content, `S` search, `W` workflow. `R4b` is the NXQL lookup
of the downloaded document ids, and `satori-*` are the day and month intervals Satori adds to Web UI's week.

What the beta server showed, and the spec pins, so a regenerated fixture cannot lose a case a consumer relies on:

- **Every search sends `size: 0`.** Without it, each call also returned 10 raw index records.
- **Search totals are capped.** `hits.total` is `{ value: 10000, relation: 'gte' }` while the buckets add up to
  more. Sum the buckets; never read `hits.total` as a count.
- **Calls per hour** come back one bucket per hour of the whole period, keyed `"00"` to `"23"`, starting at the
  first event. Fold them into 24 hour-of-day totals.
- **Top downloads:** only 3 of the 10 most downloaded ids still resolve to a document.
- **One page provider has an empty name** (`""`), and it is a real slice.
- **Weekly data is sparse**, and the zero buckets are present: "no data" means every bucket is 0. Weeks start on
  Monday, so the first bucket starts on the Monday on or before the range's first day: before it in `typical-12m`
  and `empty-30d`, whose ranges start on a Tuesday, and on that day when the range starts on a Monday.

Also true of the data, but not pinned by the spec: durations are milliseconds, and task names and workflow
titles are message keys (`wf.parallelDocumentReview.give_opinion.title`).

## What keeps them honest

| Check                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Where                                       | Runs             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | ---------------- |
| Every file is **byte for byte** what the seeded generator writes, and no other file is there. A hand edit to a fixture fails it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `analytics-fixtures.spec.ts`                | every `test` run |
| Every string in a response is a named platform value or a made-up pattern (`user-NN`, `Sample document N.pdf`, seeded ids…). A real name or title added **through the generator** fails it until someone also adds it to that list, in the spec, where a reviewer sees it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `analytics-fixtures.spec.ts`                | every `test` run |
| `typical-12m` has **every field path, and every value type**, the beta capture has, and no more. `empty-30d` adds none, and keeps every captured path outside a list. `null` stands in for another type only where the format makes it null: a metric over nothing, and `max_score` when `size` is 0 (`NULL_BY_FORMAT`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `analytics-fixtures.spec.ts` + `shape.json` | every `test` run |
| A search answered with 200 has `hits.hits` empty, as `size: 0` makes the server answer. The shape check stops at that list, so this keeps index records out                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `analytics-fixtures.spec.ts`                | every `test` run |
| No word from the real capture, in a value or a key, appears in any fixture or in `shape.json`, ignoring case and splitting on every character that is not a letter or digit in any script, apart from the platform words listed in the script. No number in `typical-12m` above 10 equals the captured one at the same place (the 10,000 cap and format fields aside), and every total, "other" count, metric, range bucket and bucket sum is at least 25% from the real one, and no number from 100 up written in the generator appears anywhere in a capture (format constants aside), so no real total or distribution is copied in. `--write-shape` writes `shape.json` only from a clean run, after checking the new keys. Each `typical-12m` request equals the captured one, apart from `size: 0` and the time-zone offset; R4b, the document lookup, is compared by path, parameter names, `pageSize` and its NXQL up to the id list, not by the ids. The `empty-30d` and `errors` requests are not compared. The 400s equal the real refusal byte for byte | `generator/check-capture.mjs`               | locally, by hand |

The checks in the spec cannot prove that no real value got in: only a comparison with the real data can, and that
data cannot be in the repository. They make adding one a visible change. The last row is the comparison, and it needs the
capture folder, so it runs by hand, after any change to the generator and after each new capture.

The generator, `generator/make-fixtures.mjs`, **never reads a real response**. The only names it reuses are
platform names that ship with Nuxeo: document types, MIME types, page provider names, workflow models, task
message keys and search filter fields. Users are `user-01` to `user-12`, documents are `Sample document N.pdf`
and ids are seeded random UUIDs. The requests come from `generator/web-ui-requests.mjs`, a port of the Web UI's
query builders.

`shape.json` holds field paths and value types only, never values, and the shape check makes its paths the same
set the fixtures already show. It is the beta format only as far as it is what `check-capture.mjs --write-shape`
last wrote: nothing in CI ties it to a capture, so changing the generator and `shape.json` together passes every
`test` run. Treat a change to `shape.json` in a diff as a change to the claimed beta format, and confirm it by
running `check-capture.mjs` against a capture.

**The real capture never enters the repository.** It holds real user names, document titles and search terms.
`check-capture.mjs` takes its folder as an argument, so nothing in CI can run it.

## Changing them

```bash
node libs/shared/testing/src/lib/analytics-fixtures/generator/make-fixtures.mjs
```

Edit the generator, never a fixture. The JSON files are in `.prettierignore`, because Prettier would reformat them
and break the byte comparison.

After a new capture of the beta server, refresh the shape manifest and run the leak check, from the folder that
holds the capture (outside the repository):

```bash
node libs/shared/testing/src/lib/analytics-fixtures/generator/check-capture.mjs --capture <capture>/admin --write-shape
```

It exits non-zero on a shape difference or a leaked value. A sibling `<capture>/nonadmin` folder adds the
comparison of the 400s and of the empty answers.
