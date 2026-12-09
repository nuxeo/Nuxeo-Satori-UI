import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { of, Subject } from 'rxjs';
import type { SearchComponent } from '@agentic-ui/feature-search';
import {
  SearchAggregationService,
  SearchService,
  type SearchResponse,
} from '@nuxeo/satori-platform/nuxeo-client';

import { appConfig } from './app.config';

describe('Search selection menu browser behavior', () => {
  let fixture: ComponentFixture<SearchComponent>;
  let requests: Subject<SearchResponse>[];

  beforeEach(async () => {
    const { SearchComponent: SearchComponentClass } = await import('@agentic-ui/feature-search');
    requests = [];
    await TestBed.configureTestingModule({
      imports: [SearchComponentClass, MatIconTestingModule],
      providers: [...appConfig.providers, provideHttpClientTesting()],
    })
      .overrideProvider(ActivatedRoute, {
        useValue: { queryParamMap: of(convertToParamMap({})), parent: null },
      })
      .overrideProvider(SearchService, {
        useValue: {
          search: () => {
            const response = new Subject<SearchResponse>();
            requests.push(response);
            return response;
          },
          getSavedSearches: () => of([]),
          getUserCollections: () => of([]),
          getTagSuggestions: () => of([]),
        },
      })
      .compileComponents();
    spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    fixture = TestBed.createComponent(SearchComponentClass);
    // Opened on a bare URL the page waits for a search; the user runs one from the header.
    TestBed.inject(SearchAggregationService).keywordRequest.set({ term: '' });
    await settle();
    requests.at(-1)?.next({ items: [], aggregations: {}, totalSize: 120, hasNextPage: true });
    requests.at(-1)?.complete();
    await settle();
  });

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  }

  it('restores menu focus and keeps cancellation reachable during Select all', async () => {
    const trigger = fixture.nativeElement.querySelector(
      '.list-header .col-checkbox button',
    ) as HTMLButtonElement;
    window.focus();
    trigger.focus();
    expect(document.hasFocus()).withContext('the browser test document has focus').toBeTrue();
    expect(document.activeElement).toBe(trigger);
    trigger.click();
    await settle();
    const selectAll = document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')[1];
    expect(selectAll).toBeDefined();
    selectAll.focus();
    selectAll.click();
    await settle();

    expect(fixture.componentInstance.selectingAll()).toBeTrue();
    expect(document.activeElement).withContext('after the selection menu closes').toBe(trigger);
    expect(trigger.disabled).withContext('keep the scope menu reachable').toBeFalse();
    trigger.click();
    await settle();
    // The prototype's scope menu: this page, or every result. Clear selection is not in it.
    const items = document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]');
    expect(items.length).withContext('the menu reopens during Select all').toBe(2);
    if (items.length !== 2) return;
    expect(items[0].disabled).withContext('prevent page selection being overwritten').toBeTrue();
    expect(items[1].disabled).withContext('prevent another Select all request').toBeTrue();
    items[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle();

    // Cancellation sits beside the line above the list, and is there while nothing is selected
    // yet: Select all is still loading.
    const clear = fixture.nativeElement.querySelector('.results-clear') as HTMLButtonElement | null;
    expect(clear).withContext('allow cancellation while Select all loads').not.toBeNull();
    if (!clear) return;
    const requestCount = requests.length;
    clear.focus();
    clear.click();
    await settle();
    expect(fixture.componentInstance.selectingAll()).toBeFalse();
    expect(requests).toHaveSize(requestCount);
    expect(fixture.nativeElement.querySelector('.results-clear')).toBeNull();
    expect(document.activeElement)
      .withContext('after clearing, focus is on the header checkbox, not dropped')
      .toBe(fixture.nativeElement.querySelector('.list-header mat-checkbox input'));
  });
});
