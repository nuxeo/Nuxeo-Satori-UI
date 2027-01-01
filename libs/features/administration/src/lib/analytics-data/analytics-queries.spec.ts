import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  UTC_ANALYTICS_ZONE,
  analyticsInterval,
  analyticsQueries,
  analyticsRangeDays,
  browserAnalyticsZone,
  isDocumentId,
  isValidAnalyticsRange,
  parseAnalyticsDay,
} from './analytics-queries';
import { analyticsFixture } from '@agentic-ui/shared/testing';

const QUERIES = join(dirname(fileURLToPath(import.meta.url)), 'analytics-queries.ts');

describe('analytics range', () => {
  it('accepts real days, from not after to, at most 12 calendar months apart', () => {
    expect(isValidAnalyticsRange({ from: '2025-12-30', to: '2026-12-30' })).toBe(true);
    expect(isValidAnalyticsRange({ from: '2026-12-30', to: '2026-12-30' })).toBe(true);
    expect(isValidAnalyticsRange({ from: '2025-12-29', to: '2026-12-30' })).toBe(false);
    expect(isValidAnalyticsRange({ from: '2026-12-31', to: '2026-12-30' })).toBe(false);
    // 12 months before 29 February is 28 February, not 1 March.
    expect(isValidAnalyticsRange({ from: '2027-02-28', to: '2028-02-29' })).toBe(true);
    expect(isValidAnalyticsRange({ from: '2027-02-27', to: '2028-02-29' })).toBe(false);
  });

  it('rejects anything that is not a calendar day', () => {
    for (const bad of ['2026-02-30', '2026-13-01', '26-12-01', '2026-12-1', '', 'x']) {
      expect(parseAnalyticsDay(bad), bad).toBeNull();
      expect(isValidAnalyticsRange({ from: bad, to: '2026-12-30' }), bad).toBe(false);
    }
    expect(parseAnalyticsDay(20261201)).toBeNull();
    expect(isValidAnalyticsRange(null)).toBe(false);
  });

  it('counts days with both ends included', () => {
    expect(analyticsRangeDays({ from: '2026-12-24', to: '2026-12-30' })).toBe(7);
    expect(analyticsRangeDays({ from: '2025-12-30', to: '2026-12-30' })).toBe(366);
  });
});

describe('analyticsInterval (Q18a)', () => {
  it('per day up to 31 days, per week up to 3 months, per month above', () => {
    expect(analyticsInterval({ from: '2026-12-24', to: '2026-12-30' })).toBe('day');
    expect(analyticsInterval({ from: '2026-12-01', to: '2026-12-30' })).toBe('day');
    expect(analyticsInterval({ from: '2026-11-30', to: '2026-12-30' })).toBe('day');
    expect(analyticsInterval({ from: '2026-11-29', to: '2026-12-30' })).toBe('week');
    expect(analyticsInterval({ from: '2026-09-30', to: '2026-12-30' })).toBe('week');
    expect(analyticsInterval({ from: '2026-09-29', to: '2026-12-30' })).toBe('month');
    expect(analyticsInterval({ from: '2025-12-30', to: '2026-12-30' })).toBe('month');
  });
});

describe('analytics zone', () => {
  it('UTC days run from the first to the last millisecond', () => {
    expect(UTC_ANALYTICS_ZONE.dayStart('2026-12-01')).toBe('2026-12-01T00:00:00.000+00:00');
    expect(UTC_ANALYTICS_ZONE.dayEnd('2026-12-30')).toBe('2026-12-30T23:59:59.999+00:00');
  });

  it('in Europe/Paris, each day gets its own offset (daylight saving) and the IANA name', () => {
    // A worker thread cannot change its own time zone, so the zone runs in a child Node with TZ set, whatever
    // zone the machine (or CI, usually UTC) is in. Node strips the module's types itself.
    const script = [
      `const { browserAnalyticsZone } = await import(${JSON.stringify(pathToFileURL(QUERIES).href)});`,
      'const z = browserAnalyticsZone();',
      "const days = ['2026-01-15', '2026-07-15', '2026-03-29'];",
      'console.log(JSON.stringify({ name: z.name, days: days.map((d) => [z.dayStart(d), z.dayEnd(d)]) }));',
    ].join('\n');
    const out = execFileSync(
      process.execPath,
      ['--input-type=module', '--no-warnings', '-e', script],
      {
        env: { ...process.env, TZ: 'Europe/Paris' },
        encoding: 'utf8',
      },
    );
    expect(JSON.parse(out)).toEqual({
      name: 'Europe/Paris',
      days: [
        ['2026-01-15T00:00:00.000+01:00', '2026-01-15T23:59:59.999+01:00'],
        ['2026-07-15T00:00:00.000+02:00', '2026-07-15T23:59:59.999+02:00'],
        // The day the clocks go forward is still one whole local day.
        ['2026-03-29T00:00:00.000+01:00', '2026-03-29T23:59:59.999+02:00'],
      ],
    });
  });

  it('a day ends one millisecond before the next starts, when the clocks change in its last hour', () => {
    const bounds = (tz: string, day: string) => {
      const script = [
        `const { browserAnalyticsZone } = await import(${JSON.stringify(pathToFileURL(QUERIES).href)});`,
        'const z = browserAnalyticsZone();',
        `console.log(JSON.stringify([z.dayStart(${JSON.stringify(day)}), z.dayEnd(${JSON.stringify(day)})]));`,
      ].join('\n');
      const out = execFileSync(
        process.execPath,
        ['--input-type=module', '--no-warnings', '-e', script],
        { env: { ...process.env, TZ: tz }, encoding: 'utf8' },
      );
      return JSON.parse(out) as [string, string];
    };
    // Nuuk goes forward at 23:00 on 28 March 2026: 23:59:59.999 does not exist, and the day ends at 22:59:59.999.
    expect(bounds('America/Nuuk', '2026-03-28')).toEqual([
      '2026-03-28T00:00:00.000-02:00',
      '2026-03-28T22:59:59.999-02:00',
    ]);
    // Santiago goes back at midnight after 4 April 2026: 23:00-23:59 happens twice, and the day ends after the second.
    expect(bounds('America/Santiago', '2026-04-04')).toEqual([
      '2026-04-04T00:00:00.000-03:00',
      '2026-04-04T23:59:59.999-04:00',
    ]);
  });

  it('in any zone, the bounds are the local day as the browser Date sees it, and the name is a real zone', () => {
    const zone = browserAnalyticsZone();
    expect(() => new Intl.DateTimeFormat('en', { timeZone: zone.name })).not.toThrow();
    expect(zone.name).not.toBe('Etc/Unknown');
    for (const day of ['2026-01-15', '2026-07-15']) {
      const [y, m, d] = day.split('-').map(Number);
      expect(Date.parse(zone.dayStart(day))).toBe(new Date(y, m - 1, d).getTime());
      expect(Date.parse(zone.dayEnd(day))).toBe(new Date(y, m - 1, d, 23, 59, 59, 999).getTime());
    }
  });
});

describe('analyticsQueries', () => {
  const range = { from: '2026-12-01', to: '2026-12-30' };

  it('sends the browser zone to the histograms', () => {
    const zone = { ...UTC_ANALYTICS_ZONE, name: 'Europe/Paris' };
    const r6 = analyticsQueries.createdOverTime(range, zone);
    expect(r6.body.aggs).toEqual({
      by: {
        date_histogram: {
          field: 'dc:created',
          interval: 'day',
          format: 'yyyy-MM-dd',
          min_doc_count: 0,
          time_zone: 'Europe/Paris',
          extended_bounds: { min: '2026-12-01', max: '2026-12-30' },
        },
      },
    });
    const s2 = analyticsQueries.searchesPerHour(range, zone).body.aggs as {
      by: { date_histogram: { time_zone: string; format: string; extended_bounds?: unknown } };
    };
    expect(s2.by.date_histogram.time_zone).toBe('Europe/Paris');
    expect(s2.by.date_histogram.format).toBe('HH');
    expect(s2.by.date_histogram.extended_bounds).toBeUndefined();
  });

  it('every search body has size 0 and the right index', () => {
    const indexes = Object.entries(analyticsQueries).map(([name, build]) => {
      const req = (
        build as (
          r: typeof range,
          z: typeof UTC_ANALYTICS_ZONE,
          m: string,
        ) => { index: string; body: { size: number } }
      )(range, UTC_ANALYTICS_ZONE, 'SerialDocumentReview');
      expect(req.body.size, name).toBe(0);
      return [name, req.index];
    });
    expect(Object.fromEntries(indexes)).toEqual({
      documentTotal: '_all',
      documentCount: '_all',
      documentTypes: '_all',
      mimeTypes: '_all',
      topDownloads: 'audit',
      topCreators: '_all',
      createdOverTime: '_all',
      modifiedOverTime: '_all',
      searchesByProvider: 'audit',
      searchesPerHour: 'audit',
      topSearchTerms: 'audit',
      searchesByResultCount: 'audit',
      searchesByPage: 'audit',
      topFilters: 'audit',
      workflowDuration: 'audit_wf',
      workflowInitiators: 'audit_wf',
      workflowActions: 'audit_wf',
      workflowTaskDuration: 'audit_wf',
    });
  });

  it('a model name goes into a term value, not into the query text', () => {
    const odd = '"},{"match_all":{}}';
    const req = analyticsQueries.workflowInitiators(range, UTC_ANALYTICS_ZONE, odd);
    expect(req.body.query.bool.must[1]).toEqual({ term: { 'extended.modelName': odd } });
  });

  it('the fixture paths are the indexes the builders use', () => {
    expect(analyticsFixture('typical-12m', 'W4-actions-per-user').request.path).toBe(
      '/site/es/audit_wf/_search',
    );
    expect(analyticsFixture('typical-12m', 'R1-total').request.path).toBe('/site/es/_all/_search');
  });
});

describe('isDocumentId', () => {
  it('accepts letters, digits and dashes only (UUIDs and sequence ids), so no quote reaches the NXQL', () => {
    expect(isDocumentId('8764c245-1ba8-4fd1-9835-35e441a2ce25')).toBe(true);
    expect(isDocumentId('1042')).toBe(true);
    expect(isDocumentId("8764c245-1ba8-4fd1-9835-35e441a2ce25' OR '1")).toBe(false);
    expect(isDocumentId('a b')).toBe(false);
    expect(isDocumentId('x'.repeat(65))).toBe(false);
    expect(isDocumentId('')).toBe(false);
    expect(isDocumentId(42)).toBe(false);
  });
});
