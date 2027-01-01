import { beforeEach, describe, expect, it, vi } from 'vitest';
import { provideZonelessChangeDetection, signal, type WritableSignal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { Subject, of, type Observable } from 'rxjs';
import { analyticsFixture, type AnalyticsFixtureName } from '@agentic-ui/shared/testing';
import { testTranslateModule } from '@agentic-ui/testing/i18n';
import {
  AppConfigService,
  DEFAULT_APP_RUNTIME_MANIFEST,
  mergeRuntimeManifest,
  type AppRuntimeManifest,
} from '@nuxeo/satori-platform/app-config';

import { readGroups, readHoursOfDay, readRanges } from '../../analytics-data/analytics-answers';
import {
  type AnalyticsAnswer,
  AnalyticsDataService,
} from '../../analytics-data/analytics-data.service';
import type { AnalyticsRange } from '../../analytics-data/analytics-queries';
import { AnalyticsPageState } from '../analytics-page-state';
import { AnalyticsSearchTabComponent } from './analytics-search-tab.component';

/**
 * The Search tab (NXSAT-949) rendered on NXSAT-943's made-up responses: what each card shows, its states, and the
 * customer's hidden-filter list taking effect through the manifest.
 */

type Method =
  | 'searchesByProvider'
  | 'searchesPerHour'
  | 'topSearchTerms'
  | 'searchesByResultCount'
  | 'searchesByPage'
  | 'topFilters';

const FIXTURE: Readonly<Record<Method, AnalyticsFixtureName>> = {
  searchesByProvider: 'S1-by-page-provider',
  searchesPerHour: 'S2-per-hour',
  topSearchTerms: 'S3-fulltext-terms',
  searchesByResultCount: 'S4-results-count',
  searchesByPage: 'S5-page-index',
  topFilters: 'S6-filters',
};

function answer(method: Method, scenario: 'typical-12m' | 'empty-30d'): AnalyticsAnswer<unknown> {
  const response = analyticsFixture(scenario, FIXTURE[method]).response;
  const read =
    method === 'searchesPerHour'
      ? readHoursOfDay
      : method === 'searchesByResultCount' || method === 'searchesByPage'
        ? readRanges
        : readGroups;
  const data = read(response);
  if (data === null) throw new Error(`${method} did not read`);
  return { kind: 'ready', data };
}

const RANGE: AnalyticsRange = { from: '2025-12-30', to: '2026-12-30' };

describe('AnalyticsSearchTabComponent', () => {
  let range: WritableSignal<AnalyticsRange | null>;
  let manifest: WritableSignal<AppRuntimeManifest>;
  let data: Record<Method, ReturnType<typeof vi.fn>>;
  let fixture: ComponentFixture<AnalyticsSearchTabComponent>;

  function serve(scenario: 'typical-12m' | 'empty-30d'): void {
    for (const method of Object.keys(FIXTURE) as Method[]) {
      data[method].mockImplementation(() => of(answer(method, scenario)));
    }
  }

  beforeEach(() => {
    range = signal<AnalyticsRange | null>(RANGE);
    manifest = signal(DEFAULT_APP_RUNTIME_MANIFEST);
    data = Object.fromEntries(
      (Object.keys(FIXTURE) as Method[]).map((m) => [m, vi.fn()]),
    ) as Record<Method, ReturnType<typeof vi.fn>>;
    serve('typical-12m');
    TestBed.configureTestingModule({
      imports: [testTranslateModule(), AnalyticsSearchTabComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: AnalyticsDataService, useValue: data },
        { provide: AnalyticsPageState, useValue: { range } },
        { provide: AppConfigService, useValue: { manifest } },
      ],
    });
  });

  async function render(): Promise<HTMLElement> {
    fixture = TestBed.createComponent(AnalyticsSearchTabComponent);
    await settle();
    return fixture.nativeElement as HTMLElement;
  }

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const card = (root: HTMLElement, id: string) =>
    root.querySelector<HTMLElement>(`[data-search-widget="${id}"]`) as HTMLElement;
  const heading = (el: HTMLElement) => el.querySelector('h3')?.textContent?.trim();
  const chartLabel = (el: HTMLElement) =>
    el.querySelector('[role="img"]')?.getAttribute('aria-label') ?? '';
  const listRows = (el: HTMLElement) =>
    [...el.querySelectorAll('tbody tr')].map((tr) =>
      [...tr.querySelectorAll('th, td')].map((c) => c.textContent?.trim()),
    );
  const barLabels = (el: HTMLElement) =>
    [...el.querySelectorAll('.nxs-bar-chart__label')].map((l) => l.textContent?.trim());

  it('shows the six widgets of the ticket, in its order, as h3 cards in one grid', async () => {
    const root = await render();

    expect(
      [...root.querySelectorAll<HTMLElement>('[data-search-widget]')].map((c) => heading(c)),
    ).toEqual([
      'Searches by type',
      'Searches by hour of the day',
      'Most popular search terms',
      'Number of results',
      'Pages viewed',
      'Most used filters',
    ]);
    expect(root.querySelector('[data-analytics-slot="search"]')).toBeTruthy();
    for (const method of Object.keys(FIXTURE) as Method[]) {
      expect(data[method]).toHaveBeenCalledOnce();
      expect(data[method]).toHaveBeenCalledWith(RANGE);
    }
  });

  it('draws S1 as a donut, with "Other searches" for the searches with no type name', async () => {
    const root = await render();
    const s1 = card(root, 'by-type');

    const label = chartLabel(s1);
    expect(label).toContain('Other searches');
    // The fixture's groups, each name and count, in the description the chart reads out.
    const groups = (
      answer('searchesByProvider', 'typical-12m') as {
        data: { groups: { key: string; count: number }[] };
      }
    ).data.groups;
    for (const g of groups.filter((x) => x.key !== '')) expect(label).toContain(g.key);
    expect(s1.querySelector('nxs-donut-chart')).toBeTruthy();
  });

  it('draws S2 as 24 columns in the hour order', async () => {
    const root = await render();
    const s2 = card(root, 'by-hour');

    expect(s2.querySelectorAll('.nxs-bar-chart__column')).toHaveLength(24);
    const label = chartLabel(s2);
    expect(label.indexOf('00:00')).toBeGreaterThan(-1);
    expect(label.indexOf('23:00')).toBeGreaterThan(label.indexOf('00:00'));
  });

  it('lists S3 terms and S4 ranges with their headers and counts', async () => {
    const root = await render();

    const s3 = card(root, 'terms');
    expect([...s3.querySelectorAll('thead th')].map((t) => t.textContent?.trim())).toEqual([
      'Search',
      'Calls',
    ]);
    expect(listRows(s3)[0]).toEqual(['invoice', '278']);

    const s4 = card(root, 'results');
    expect([...s4.querySelectorAll('thead th')].map((t) => t.textContent?.trim())).toEqual([
      'Results',
      'Searches',
    ]);
    expect(listRows(s4).map((r) => r[0])).toEqual([
      'No results',
      'Less than 50',
      'Between 51 and 200',
      'Between 200 and 1000',
      'More than 1000',
    ]);
  });

  it('labels S5 pages in Web UI’s wording', async () => {
    const root = await render();
    expect(barLabels(card(root, 'pages'))).toEqual([
      'First page',
      'Page 2',
      'Pages 3 to 5',
      'Pages 6 to 10',
      'After 10 pages',
    ]);
  });

  it('shows S6 filters with readable names and without the internal ones', async () => {
    const root = await render();
    const labels = barLabels(card(root, 'filters'));

    expect(labels[0]).toBe('Location');
    expect(labels.length).toBeLessThanOrEqual(5);
    expect(labels.some((l) => l?.startsWith('saved:'))).toBe(false);
    expect(labels.some((l) => l?.includes('ecm_trashed'))).toBe(false);
  });

  it('applies a customer’s hidden-filter list from the manifest, without a reload of the data', async () => {
    const root = await render();
    // What a configuration package contributes, folded as the app folds it.
    manifest.set(
      mergeRuntimeManifest(DEFAULT_APP_RUNTIME_MANIFEST, {
        version: 1,
        presets: { 'analytics.search': { hiddenFilters: ['*:ecm_parentId'] } },
      }),
    );
    await settle();

    const labels = barLabels(card(root, 'filters'));
    expect(labels[0]).toBe('saved:currentPageIndex');
    expect(labels).not.toContain('Location');
    expect(data.topFilters).toHaveBeenCalledOnce();
  });

  it('keeps the packaged list when the manifest’s list is not a list', async () => {
    manifest.set(
      mergeRuntimeManifest(DEFAULT_APP_RUNTIME_MANIFEST, {
        presets: { 'analytics.search': { hiddenFilters: 'nothing' } },
      }),
    );
    const root = await render();
    expect(barLabels(card(root, 'filters'))[0]).toBe('Location');
  });

  it('relabels when the catalogue changes (the manifest’s labels are merged into it at load)', async () => {
    const root = await render();
    TestBed.inject(TranslateService).setTranslation(
      'en',
      { admin: { analytics: { search: { 'other-searches': 'Unnamed searches' } } } },
      true,
    );
    await settle();
    expect(chartLabel(card(root, 'by-type'))).toContain('Unnamed searches');
  });

  it('shows the empty state on a period with no searches', async () => {
    serve('empty-30d');
    const root = await render();
    for (const id of ['by-type', 'by-hour', 'terms', 'results', 'pages', 'filters']) {
      expect(card(root, id).textContent).toContain('No data in this period');
      expect(card(root, id).querySelector('[role="img"], table')).toBeNull();
    }
  });

  it('shows S6 as empty when every filter returned is hidden', async () => {
    data.topFilters.mockImplementation(() =>
      of({ kind: 'ready', data: { groups: [{ key: 'saved:queryParams', count: 4 }], total: 4 } }),
    );
    const root = await render();
    expect(card(root, 'filters').textContent).toContain('No data in this period');
  });

  it('says the user has no access when the server refuses, and offers no retry', async () => {
    data.searchesByProvider.mockImplementation(() => of({ kind: 'forbidden' }));
    const root = await render();
    const s1 = card(root, 'by-type');
    expect(s1.textContent).toContain("You don't have access to this data");
    expect(s1.querySelector('button')).toBeNull();
  });

  it('shows an error with Try again, which asks again', async () => {
    data.searchesPerHour.mockImplementation(() => of({ kind: 'error' }));
    const root = await render();
    const s2 = card(root, 'by-hour');
    const retry = [...s2.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Try again'),
    );
    expect(retry).toBeTruthy();

    data.searchesPerHour.mockImplementation(() => of(answer('searchesPerHour', 'typical-12m')));
    retry?.click();
    await settle();
    expect(data.searchesPerHour).toHaveBeenCalledTimes(2);
    expect(card(root, 'by-hour').querySelectorAll('.nxs-bar-chart__column')).toHaveLength(24);
  });

  it('asks again for a new range, and asks nothing while the range is refused', async () => {
    const pending = new Subject<AnalyticsAnswer<unknown>>();
    const root = await render();

    range.set(null);
    await settle();
    expect(data.searchesByProvider).toHaveBeenCalledOnce();
    expect(card(root, 'by-type').textContent).toContain('Loading');

    const next: AnalyticsRange = { from: '2026-12-01', to: '2026-12-30' };
    data.searchesByProvider.mockImplementation((): Observable<AnalyticsAnswer<unknown>> => pending);
    range.set(next);
    await settle();
    expect(data.searchesByProvider).toHaveBeenLastCalledWith(next);
    expect(card(root, 'by-type').textContent).toContain('Loading');

    pending.next(answer('searchesByProvider', 'typical-12m'));
    await settle();
    expect(card(root, 'by-type').querySelector('nxs-donut-chart')).toBeTruthy();
  });
});
