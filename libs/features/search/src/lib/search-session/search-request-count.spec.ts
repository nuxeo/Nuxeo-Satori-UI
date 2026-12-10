import {
  Component,
  provideZonelessChangeDetection,
  signal,
  ChangeDetectionStrategy,
} from '@angular/core';
import { provideHttpClient, withXhr } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject, of } from 'rxjs';

import { AiFeatureFlagService, AiGatewayService } from '@agentic-ui/shared/ai-client';
import { NUXEO_API_ORIGIN, SearchAggregationService } from '@nuxeo/satori-platform/nuxeo-client';

import { SearchFiltersDrawerComponent } from '../search-filters-drawer/search-filters-drawer.component';
import { SearchComponent } from '../search/search';
import { SearchSession } from './search-session';

const EXECUTE = '/nuxeo/api/v1/search/pp/default_search/execute';

/** A `default_search` answer with aggregates, so the drawer's filters have choices. */
const answer = {
  'entity-type': 'documents',
  resultsCount: 2,
  entries: [
    { uid: 'a', title: 'Alpha', type: 'File', properties: {}, contextParameters: {} },
    { uid: 'b', title: 'Beta', type: 'Note', properties: {}, contextParameters: {} },
  ],
  aggregations: {
    dc_nature_agg: { buckets: [{ key: 'article', docCount: 2 }] },
    dc_modified_agg: { buckets: [{ key: 'last24h', docCount: 2 }] },
  },
};

@Component({ standalone: true, changeDetection: ChangeDetectionStrategy.Eager, template: '' })
class BlankPage {}

/** The search page and the search drawer, side by side as the shell shows them. */
@Component({
  standalone: true,
  imports: [SearchComponent, SearchFiltersDrawerComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: '<lib-search-filters-drawer /><lib-search />',
})
class SearchScreen {}

/**
 * Register 14.2 A: one Enter in the drawer's full-text box sent three identical search requests —
 * the page's, the shell navigation drawer's (its effect read the filters, so it searched again on
 * every change) and the filters drawer's own "baseline" for its counts. This counts requests on the
 * wire, through the real `SearchService`, with the page and the drawer both on screen.
 */
describe('one change of the search, one request', () => {
  let fixture: ComponentFixture<SearchScreen>;
  let http: HttpTestingController;
  const queryParamMap = new BehaviorSubject(convertToParamMap({}));

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [SearchScreen],
      providers: [
        provideZonelessChangeDetection(),
        provideNoopAnimations(),
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
        provideRouter([{ path: 'search', component: BlankPage }]),
        { provide: NUXEO_API_ORIGIN, useValue: '' },
        { provide: ActivatedRoute, useValue: { queryParamMap, parent: null } },
        { provide: AiFeatureFlagService, useValue: { aiEnabled: signal(false) } },
        {
          provide: AiGatewayService,
          useValue: { nlToNxqlSuggestions: () => of({ suggestions: [] }), nlToNxql: () => of() },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    TestBed.inject(SearchAggregationService).drawerFilters.set({});
    fixture = TestBed.createComponent(SearchScreen);
    // Opened on a bare URL the page waits for the user to search (tested below); these tests are
    // about what each change sends once it has run.
    TestBed.inject(SearchSession).start();
    await settle();
  });

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  /** The search requests sent since the last call, answered with `body`. */
  function searches(body: object = answer): TestRequest[] {
    const sent = http.match((req) => req.url === EXECUTE);
    for (const req of sent) req.flush(body);
    return sent;
  }

  function fulltextInput(): HTMLInputElement {
    const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(
      'nxs-search-filters input[type="search"]',
    );
    if (!input) throw new Error('the drawer renders no full-text box');
    return input;
  }

  it('sends one request when the page and the drawer open together', async () => {
    expect(searches()).toHaveLength(1);
    await settle();
    expect(searches()).toHaveLength(0);
  });

  it('asks only for the filter options while the search waits, then one request when it runs', async () => {
    searches();
    await settle();
    TestBed.inject(SearchSession).showNotSearched();
    await settle();
    // One result a page: the answer fills the filter menus, and nothing is listed.
    const waiting = searches();
    expect(waiting).toHaveLength(1);
    expect(waiting[0].request.params.get('pageSize')).toBe('1');
    await settle();
    expect(
      Object.keys(TestBed.inject(SearchAggregationService).aggregations()).length,
    ).toBeGreaterThan(0);
    expect(TestBed.inject(SearchAggregationService).items()).toEqual([]);
    // The header reads this to offer Clear without a keyword.
    expect(TestBed.inject(SearchAggregationService).searchRun()).toBe(false);
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.search-not-searched')?.textContent).toContain(
      'Enter a keyword and apply filters to show search results.',
    );
    expect(root.querySelector('nxs-pager')).toBeNull();
    expect(root.querySelector('.result-table')).toBeNull();

    // Search with no keyword runs on the filters alone, as the prototype's Search button does.
    TestBed.inject(SearchAggregationService).keywordRequest.set({ term: '' });
    await settle();
    const run = searches();
    expect(run).toHaveLength(1);
    expect(run[0].request.params.get('pageSize')).toBe('50');
    await settle();
    expect(root.querySelector('.search-not-searched')).toBeNull();
    expect(TestBed.inject(SearchAggregationService).searchRun()).toBe(true);
  });

  it('runs the search again when a filter changes while it waits', async () => {
    searches();
    await settle();
    TestBed.inject(SearchSession).showNotSearched();
    await settle();
    expect(searches().map((r) => r.request.params.get('pageSize'))).toEqual(['1']);
    queryParamMap.next(convertToParamMap({ quickFilters: 'noFolder' }));
    await settle();
    expect(searches()).toHaveLength(1);
    // Removing it again shows the unfiltered results: once run, the search stays started.
    queryParamMap.next(convertToParamMap({}));
    await settle();
    expect(searches()).toHaveLength(1);
    await settle();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.search-not-searched')).toBeNull();
    expect(TestBed.inject(SearchSession).started()).toBe(true);
  });

  it('sends one request for one Enter in the full-text box', async () => {
    searches();
    await settle();

    const input = fulltextInput();
    input.value = 'contract';
    input.dispatchEvent(new Event('input'));
    await settle();
    expect(searches()).toHaveLength(0);

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await settle();
    // Past the drawer's old 150 ms baseline debounce, so a delayed duplicate is counted too.
    await new Promise((resolve) => setTimeout(resolve, 300));
    await settle();

    const sent = searches();
    expect(sent).toHaveLength(1);
    expect(sent[0].request.params.get('ecm_fulltext')).toBe('contract');
  });

  it('sends one request for one checkbox, and the drawer counts from its aggregates', async () => {
    searches();
    await settle();

    const checkbox = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(
      'nxs-search-filters mat-checkbox input',
    );
    expect(checkbox, 'the modification-date group is open with a choice').not.toBeNull();
    expect(checkbox?.closest('mat-checkbox')?.textContent).toContain('(2)');
    checkbox?.click();
    await settle();
    await new Promise((resolve) => setTimeout(resolve, 300));
    await settle();

    const sent = searches();
    expect(sent).toHaveLength(1);
    expect(sent[0].request.params.get('dc_modified_agg')).toBe('["last24h"]');
  });

  it('sends one request when the quick filters in the URL change', async () => {
    searches();
    await settle();

    queryParamMap.next(convertToParamMap({ quickFilters: 'noFolder' }));
    await settle();

    const sent = searches();
    expect(sent).toHaveLength(1);
    expect(sent[0].request.params.get('quickFilters')).toBe('noFolder');
    queryParamMap.next(convertToParamMap({}));
  });

  describe('paging', () => {
    /** Two of 5 matches on the page: the server has a next page. */
    const paged = { ...answer, resultsCount: 5, isNextPageAvailable: true };

    it('sends one request when the pager moves to the next page, and the URL follows', async () => {
      searches(paged);
      await settle();

      const next = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
        'nxs-pager .nxs-pager__next',
      );
      expect(next, 'the pager offers a next page').not.toBeNull();
      next?.click();
      await settle();

      const sent = searches(paged);
      expect(sent).toHaveLength(1);
      expect(sent[0].request.params.get('currentPageIndex')).toBe('1');
      expect(sent[0].request.params.get('offset')).toBe('50');
      expect(TestBed.inject(Router).url).toContain('page=2');
      queryParamMap.next(convertToParamMap({}));
      searches(paged);
    });

    it('keeps the same pager control on screen while the next page loads', async () => {
      searches(paged);
      await settle();

      const next = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
        'nxs-pager .nxs-pager__next',
      );
      next?.click();
      await settle();

      // The request is still in flight: the control a keyboard user just pressed is still there.
      const during = (fixture.nativeElement as HTMLElement).querySelector(
        'nxs-pager .nxs-pager__next',
      );
      expect(during).toBe(next);
      expect(next?.isConnected).toBe(true);

      expect(searches(paged)).toHaveLength(1);
      queryParamMap.next(convertToParamMap({}));
      searches(paged);
    });

    it('reopens the page a deep link names, with one request', async () => {
      searches();
      await settle();

      queryParamMap.next(convertToParamMap({ page: '3' }));
      await settle();

      const sent = searches(paged);
      expect(sent).toHaveLength(1);
      expect(sent[0].request.params.get('currentPageIndex')).toBe('2');
      queryParamMap.next(convertToParamMap({}));
      searches(paged);
    });

    it('goes back to the first page with one request when the filters change', async () => {
      searches(paged);
      await settle();
      queryParamMap.next(convertToParamMap({ page: '2' }));
      await settle();
      const onSecondPage = searches(paged);
      expect(onSecondPage).toHaveLength(1);
      expect(onSecondPage[0].request.params.get('currentPageIndex')).toBe('1');

      const checkbox = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(
        'nxs-search-filters mat-checkbox input',
      );
      checkbox?.click();
      await settle();
      await new Promise((resolve) => setTimeout(resolve, 300));
      await settle();

      const sent = searches(paged);
      expect(sent).toHaveLength(1);
      expect(sent[0].request.params.get('currentPageIndex')).toBe('0');
      expect(sent[0].request.params.get('dc_modified_agg')).toBe('["last24h"]');
      queryParamMap.next(convertToParamMap({}));
      searches(paged);
    });
  });
});
