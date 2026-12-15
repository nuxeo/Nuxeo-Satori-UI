/**
 * NXSAT-887 — the Saved searches entry opens a drawer, like Browse and Favorites, listing the user's
 * saved searches; choosing one asks the search page to open it, and each has Rename and Delete.
 */
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import {
  CURRENT_USERNAME,
  SearchAggregationService,
  SearchService,
} from '@nuxeo/satori-platform/nuxeo-client';
import { of } from 'rxjs';

import { testTranslateModule } from '../../i18n/translate-testing';
import type { AppNavItem } from '../../platform-nav-items';
import { NavDrawerComponent } from './nav-drawer.component';

const SAVED_SEARCHES: AppNavItem = {
  id: 'app.navbar.savedSearches',
  label: 'Saved searches',
  path: '/saved-searches',
  icon: 'save',
  hasDrawer: true,
};

describe('NavDrawer — Saved searches (NXSAT-887)', () => {
  let fixture: ComponentFixture<NavDrawerComponent>;
  let list: { id: string; title: string; description?: string }[];
  let writable: Set<string>;

  async function open(): Promise<HTMLElement> {
    await TestBed.configureTestingModule({
      imports: [NavDrawerComponent, testTranslateModule()],
      providers: [
        provideZonelessChangeDetection(),
        provideNoopAnimations(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: CURRENT_USERNAME, useValue: () => 'alice' },
      ],
    }).compileComponents();
    spyOn(TestBed.inject(SearchService), 'canEditSavedSearch').and.callFake(
      (id: string) => of(writable.has(id)) as never,
    );
    spyOn(TestBed.inject(SearchService), 'fetchSavedSearches').and.callFake(
      () => of(list) as never,
    );
    fixture = TestBed.createComponent(NavDrawerComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.componentRef.setInput('activeItem', SAVED_SEARCHES);
    fixture.detectChanges();
    TestBed.tick();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  beforeEach(() => (writable = new Set(['a', 'b'])));
  afterEach(() => fixture?.nativeElement.remove());

  it('lists each saved search by name', async () => {
    list = [
      { id: 'a', title: 'Mine' },
      { id: 'b', title: 'Other' },
    ];
    const el = await open();
    expect(
      Array.from(el.querySelectorAll('.saved-search-card-title')).map((e) => e.textContent?.trim()),
    ).toEqual(['Mine', 'Other']);
  });

  it('says so when there are none', async () => {
    list = [];
    const el = await open();
    expect(el.querySelector('.saved-search-card')).toBeNull();
    expect(el.querySelector('.tree-empty')).not.toBeNull();
  });

  it('asks the search page to open the chosen search, and tells the shell', async () => {
    list = [{ id: 'a', title: 'Mine' }];
    const el = await open();
    let chosen = 0;
    fixture.componentInstance.savedSearchChosen.subscribe(() => chosen++);
    (el.querySelector('.saved-search-card-main') as HTMLButtonElement).click();
    expect(TestBed.inject(SearchAggregationService).openSavedSearchRequest()).toEqual({
      id: 'a',
      title: 'Mine',
    });
    expect(chosen).toBe(1);
  });

  it('shows the description as a tooltip, and none for a search without one', async () => {
    list = [
      { id: 'a', title: 'Mine', description: 'Open invoices' },
      { id: 'b', title: 'Other' },
    ];
    const el = await open();
    const [described, plain] = Array.from(
      el.querySelectorAll('.saved-search-card-main'),
    ) as HTMLButtonElement[];
    described.dispatchEvent(new Event('mouseenter'));
    plain.dispatchEvent(new Event('mouseenter'));
    await new Promise((resolve) => setTimeout(resolve, 1500));
    fixture.detectChanges();
    expect(document.querySelector('.mat-mdc-tooltip')?.textContent).toContain('Open invoices');
    expect(document.querySelectorAll('.mat-mdc-tooltip').length).toBe(1);
  });

  it('gives a search the user may change an actions menu named after it', async () => {
    list = [{ id: 'a', title: 'Mine' }];
    const el = await open();
    const trigger = el.querySelector('.saved-search-card-menu') as HTMLButtonElement;
    expect(trigger.getAttribute('aria-label')).toContain('Mine');
  });

  it('gives a read-only share no Rename or Delete menu, and still opens it', async () => {
    writable = new Set(['a']);
    list = [
      { id: 'a', title: 'Mine' },
      { id: 'b', title: 'Shared with me' },
    ];
    const el = await open();
    const [mine, shared] = Array.from(el.querySelectorAll('.saved-search-card'));
    expect(mine.querySelector('.saved-search-card-menu')).not.toBeNull();
    expect(shared.querySelector('.saved-search-card-menu')).toBeNull();
    (shared.querySelector('.saved-search-card-main') as HTMLButtonElement).click();
    expect(TestBed.inject(SearchAggregationService).openSavedSearchRequest()).toEqual({
      id: 'b',
      title: 'Shared with me',
    });
  });
});
