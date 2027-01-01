import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { provideZonelessChangeDetection, signal, type WritableSignal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { testTranslateModule } from '@agentic-ui/testing/i18n';
import {
  analyticsFixture,
  type AnalyticsFixtureName,
  type AnalyticsFixtureScenario,
} from '@agentic-ui/shared/testing';

import { AnalyticsDataService } from '../../analytics-data/analytics-data.service';
import { type AnalyticsRange, UTC_ANALYTICS_ZONE } from '../../analytics-data/analytics-queries';
import { AnalyticsPageState } from '../analytics-page-state';
import { AnalyticsRepositoryContentComponent } from './analytics-repository-content.component';

const json = (value: unknown) => value as string | number | boolean | object | null;

/** The fixtures' range: 12 months, so the line charts are per month. */
const TWELVE_MONTHS: AnalyticsRange = { from: '2025-12-30', to: '2026-12-30' };

type Widget =
  | 'total'
  | 'added'
  | 'types'
  | 'mime'
  | 'downloads'
  | 'creators'
  | 'created'
  | 'modified'
  | 'lookup';

/** Which widget a pending request is for, from its URL and body. */
function widgetOf(req: TestRequest): Widget {
  if (req.request.url.endsWith('/NXQL/execute')) return 'lookup';
  const body = req.request.body as {
    query: { bool: { must: unknown[] } };
    aggs: {
      metrics?: Record<string, unknown>;
      by?: { terms?: { field: string }; date_histogram?: { field: string } };
    };
  };
  if (body.aggs.metrics?.['value_count']) return 'total';
  if (body.aggs.metrics?.['cardinality']) return 'added';
  const field = body.aggs.by?.terms?.field ?? body.aggs.by?.date_histogram?.field;
  switch (field) {
    case 'ecm:primaryType':
      return 'types';
    case 'file:content.mime-type':
      return 'mime';
    case 'docUUID':
      return 'downloads';
    case 'dc:creator':
      return 'creators';
    case 'dc:created':
      return 'created';
    case 'dc:modified':
      return 'modified';
  }
  throw new Error(`Unexpected request ${req.request.url}`);
}

const FIXTURES: Record<Exclude<Widget, 'total'>, AnalyticsFixtureName> = {
  added: 'R1-total',
  types: 'R2-types',
  mime: 'R3-mime-types',
  downloads: 'R4-top-downloads',
  lookup: 'R4b-top-downloads-documents',
  creators: 'R5-creators',
  // 12 months is per month (Q18a); R7 has no monthly sample, so it is answered with R6's.
  created: 'satori-R6-created-per-month',
  modified: 'satori-R6-created-per-month',
};

describe('AnalyticsRepositoryContentComponent', () => {
  let fixture: ComponentFixture<AnalyticsRepositoryContentComponent>;
  let http: HttpTestingController;
  let range: WritableSignal<AnalyticsRange | null>;

  beforeEach(() => {
    range = signal<AnalyticsRange | null>(TWELVE_MONTHS);
    TestBed.configureTestingModule({
      imports: [testTranslateModule()],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AnalyticsPageState, useValue: { range } },
      ],
    });
    // The fixtures were recorded for UTC days.
    TestBed.inject(AnalyticsDataService).zone = UTC_ANALYTICS_ZONE;
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function render(): Promise<HTMLElement> {
    fixture = TestBed.createComponent(AnalyticsRepositoryContentComponent);
    await settle();
    return fixture.nativeElement as HTMLElement;
  }

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  /**
   * Answer every pending request from a scenario's fixtures (the top downloads lookup follows its ranking, so this
   * runs until nothing is left). `total` is R0's number: it has no fixture, Web UI has no such query.
   */
  async function answerAll(
    scenario: AnalyticsFixtureScenario,
    options: { total?: number; fail?: readonly Widget[] } = {},
  ): Promise<Widget[]> {
    const seen: Widget[] = [];
    for (let pending = http.match(() => true); pending.length; pending = http.match(() => true)) {
      for (const req of pending) {
        const widget = widgetOf(req);
        seen.push(widget);
        if (options.fail?.includes(widget)) {
          req.flush(json({ message: 'boom' }), { status: 500, statusText: 'Error' });
        } else if (widget === 'total') {
          req.flush(json({ aggregations: { metrics: { value: options.total ?? 0 } } }));
        } else {
          req.flush(json(analyticsFixture(scenario, FIXTURES[widget]).response));
        }
      }
      await settle();
    }
    return seen;
  }

  function card(root: HTMLElement, widget: string): HTMLElement {
    return root.querySelector<HTMLElement>(`[data-widget="${widget}"]`) as HTMLElement;
  }

  function chartLabel(root: HTMLElement, widget: string): string {
    return card(root, widget).querySelector('[role="img"]')?.getAttribute('aria-label') ?? '';
  }

  it('shows the seven cards, in Web UI’s widgets and the ticket’s words', async () => {
    const root = await render();
    await answerAll('typical-12m', { total: 5000 });

    expect(
      [...root.querySelectorAll('nxs-widget-card h2')].map((h) => h.textContent?.trim()),
    ).toEqual([
      'Documents',
      'Document types',
      'Files by type',
      'Top downloads',
      'Top 5 creators',
      'Documents created per month',
      'Documents modified per month',
    ]);
  });

  it('asks each widget once for the range, and the total once with no range', async () => {
    await render();
    const seen = await answerAll('typical-12m');

    expect(seen.sort()).toEqual(
      [
        'added',
        'created',
        'creators',
        'downloads',
        'lookup',
        'mime',
        'modified',
        'total',
        'types',
      ].sort(),
    );
  });

  it('Documents: the whole repository, then what was added in the period (R0, R1)', async () => {
    const root = await render();
    await answerAll('typical-12m', { total: 5000 });

    const documents = card(root, 'documents');
    expect(documents.querySelector('.analytics-repository__number')?.textContent?.trim()).toBe(
      '5,000',
    );
    expect(documents.querySelector('.analytics-repository__note')?.textContent?.trim()).toBe(
      'in the repository, 1,158 added in this period.',
    );
  });

  it('Document types: Web UI’s 10 groups, raw type names, no Other slice', async () => {
    const root = await render();
    await answerAll('typical-12m');

    const label = chartLabel(root, 'document-types');
    expect(label).toContain('Note');
    expect(label).toContain('Folder');
    expect(label).not.toMatch(/other/i);
    expect(card(root, 'document-types').querySelectorAll('.nxs-chart-legend__item')).toHaveLength(
      10,
    );
  });

  it('Files by type: labelled as Web UI labels them', async () => {
    const root = await render();
    await answerAll('typical-12m');

    const label = chartLabel(root, 'mime-types');
    // Web UI names, its extension codes, and a type it does not know, raw.
    for (const text of [
      'PDF',
      'JPG',
      'PNG',
      'OpenDocument Text',
      'Word',
      'Plain Text',
      'MP4',
      'MPGA',
    ]) {
      expect(label).toContain(text);
    }
    expect(label).toContain('text/x-freemarker');
    expect(label).not.toContain('application/pdf');
  });

  it('Top downloads: the documents that resolve, in rank order, each a link to the document', async () => {
    const root = await render();
    await answerAll('typical-12m');

    const rows = [...card(root, 'top-downloads').querySelectorAll('tbody tr')];
    // typical-12m: 3 of the 10 ranked ids resolve (Q23: fewer than 5 shows those).
    expect(rows).toHaveLength(3);
    const links = rows.map((r) => r.querySelector('a')?.getAttribute('href'));
    expect(links[0]).toBe('/doc/c1cce271-b040-424c-bfd2-62c73cd505e8');
    const values = rows.map((r) => Number(r.querySelector('td')?.textContent?.replace(/\D/g, '')));
    expect([...values].sort((a, b) => b - a)).toEqual(values);
  });

  it('Top 5 creators: the first 5 of Web UI’s 10', async () => {
    const root = await render();
    await answerAll('typical-12m');

    const label = chartLabel(root, 'top-creators');
    for (const user of ['user-01', 'user-02', 'user-03', 'user-04', 'user-05']) {
      expect(label).toContain(user);
    }
    expect(label).not.toContain('user-06');
  });

  it('the line charts and their titles follow the range: day, week, month (Q18a)', async () => {
    range.set({ from: '2026-12-01', to: '2026-12-30' });
    const root = await render();
    expect(card(root, 'created').querySelector('h2')?.textContent?.trim()).toBe(
      'Documents created per day',
    );
    range.set({ from: '2026-10-01', to: '2026-12-30' });
    await settle();
    expect(card(root, 'modified').querySelector('h2')?.textContent?.trim()).toBe(
      'Documents modified per week',
    );
    // The histograms asked for this range are weekly, so title and data agree. (`match` takes them out of the list.)
    const weekly = http.match(
      (req) =>
        req.url.endsWith('/_all/_search') &&
        Boolean(
          (req.body as { aggs: { by?: { date_histogram?: unknown } } }).aggs.by?.date_histogram,
        ) &&
        JSON.stringify(req.body).includes('2026-10-01'),
    );
    expect(weekly).toHaveLength(2);
    for (const req of weekly) {
      expect(
        (req.request.body as { aggs: { by: { date_histogram: { interval: string } } } }).aggs.by
          .date_histogram.interval,
      ).toBe('week');
    }
    range.set(TWELVE_MONTHS);
    await settle();
    expect(card(root, 'created').querySelector('h2')?.textContent?.trim()).toBe(
      'Documents created per month',
    );
    // The requests for the two earlier ranges were cancelled (switchMap); only the last range's are open.
    const all = http.match(() => true);
    const ranged = all.filter(
      (req) => req.request.url.endsWith('/_search') && widgetOf(req) !== 'total',
    );
    const open = ranged.filter((req) => !req.cancelled);
    expect(ranged.filter((req) => req.cancelled).length).toBe(2 * open.length - weekly.length);
    for (const req of open)
      expect(JSON.stringify(req.request.body)).toContain('2025-12-30T00:00:00');
    all.filter((req) => !req.cancelled).forEach((req) => req.flush(json({})));
  });

  it('labels the line chart’s buckets by month for 12 months, first to last', async () => {
    const root = await render();
    await answerAll('typical-12m');

    const ends = [
      ...card(root, 'created').querySelectorAll('.nxs-chart-plot__categories span'),
    ].map((t) => t.textContent?.trim());
    // The first bucket is labelled from the range start (Dec 2025), the last is the range's last month.
    expect(ends).toEqual(['Dec 2025', 'Dec 2026']);
  });

  it('an empty period shows each chart’s empty state, and the numbers as 0', async () => {
    range.set({ from: '2026-12-01', to: '2026-12-30' });
    const root = await render();
    const emptyFixtures = { ...FIXTURES };
    // empty-30d has per-day histograms for R6; R7 is answered with the same.
    emptyFixtures.created = 'satori-R6-created-per-day';
    emptyFixtures.modified = 'satori-R6-created-per-day';
    for (let pending = http.match(() => true); pending.length; pending = http.match(() => true)) {
      for (const req of pending) {
        const widget = widgetOf(req);
        if (widget === 'total') req.flush(json({ aggregations: { metrics: { value: 0 } } }));
        else req.flush(json(analyticsFixture('empty-30d', emptyFixtures[widget]).response));
      }
      await settle();
    }

    for (const widget of [
      'document-types',
      'mime-types',
      'top-downloads',
      'top-creators',
      'created',
      'modified',
    ]) {
      expect(card(root, widget).textContent).toContain('No data in this period');
    }
    expect(
      card(root, 'documents').querySelector('.analytics-repository__number')?.textContent?.trim(),
    ).toBe('0');
  });

  it('a failed widget shows its error with Try again, which asks that widget only again', async () => {
    const root = await render();
    await answerAll('typical-12m', { fail: ['types'] });

    const types = card(root, 'document-types');
    const retry = [...types.querySelectorAll('button')].find((b) =>
      /try again/i.test(b.textContent ?? ''),
    );
    expect(retry).toBeTruthy();
    // The other cards drew their data.
    expect(chartLabel(root, 'mime-types')).toContain('PDF');

    retry?.click();
    await settle();
    const again = http.match(() => true);
    expect(again.map(widgetOf)).toEqual(['types']);
    again[0].flush(json(analyticsFixture('typical-12m', 'R2-types').response));
    await settle();
    expect(chartLabel(root, 'document-types')).toContain('Note');
  });

  it('Documents: Try again asks again only the request that failed', async () => {
    const root = await render();
    await answerAll('typical-12m', { total: 5000, fail: ['added'] });

    const retry = [...card(root, 'documents').querySelectorAll('button')].find((b) =>
      /try again/i.test(b.textContent ?? ''),
    );
    retry?.click();
    await settle();
    const again = http.match(() => true);
    expect(again.map(widgetOf)).toEqual(['added']);
    again[0].flush(json(analyticsFixture('typical-12m', 'R1-total').response));
    await settle();
    expect(
      card(root, 'documents').querySelector('.analytics-repository__number')?.textContent?.trim(),
    ).toBe('5,000');
  });

  it('a refused history is "You don’t have access to this data", not an error', async () => {
    const root = await render();
    for (let pending = http.match(() => true); pending.length; pending = http.match(() => true)) {
      for (const req of pending) {
        const widget = widgetOf(req);
        if (widget === 'downloads') {
          req.flush(json(analyticsFixture('errors', 'R4-top-downloads').response), {
            status: analyticsFixture('errors', 'R4-top-downloads').status,
            statusText: 'Bad Request',
          });
        } else if (widget === 'total') {
          req.flush(json({ aggregations: { metrics: { value: 1 } } }));
        } else {
          req.flush(json(analyticsFixture('typical-12m', FIXTURES[widget]).response));
        }
      }
      await settle();
    }

    const downloads = card(root, 'top-downloads');
    expect(downloads.textContent).toContain('You don’t have access to this data'.replace('’', "'"));
    expect(downloads.querySelector('button')).toBeNull();
  });

  it('asks nothing for the range while a custom range is refused, only the total', async () => {
    range.set(null);
    const root = await render();

    const pending = http.match(() => true);
    expect(pending.map(widgetOf)).toEqual(['total']);
    pending[0].flush(json({ aggregations: { metrics: { value: 3 } } }));
    await settle();
    expect(card(root, 'document-types').textContent).toContain('Loading');
  });
});
