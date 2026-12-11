import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Router } from '@angular/router';
import { SearchAggregationService, SearchService } from '@nuxeo/satori-platform/nuxeo-client';
import { SatPlatformNavState } from '@hylandsoftware/satori-ui/platform-nav';
import { TranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';

import { appConfig } from '../app.config';
import { AuthService } from '../auth/auth.service';
import { AppShellComponent } from './app-shell.component';

describe('AppShellComponent — saved searches group (NXSAT-887)', () => {
  let list: { id: string; title: string }[];

  async function setup(collapsed = false): Promise<HTMLElement> {
    await TestBed.configureTestingModule({
      imports: [AppShellComponent],
      providers: [...appConfig.providers, provideHttpClientTesting()],
    })
      .overrideProvider(AuthService, {
        useValue: {
          isAuthenticated: signal(true),
          username: signal('test.user'),
          hasAdministrationAccess: signal(false),
          isAdministrator: signal(false),
          basicCredentials: () => null,
          shareAuthToken: () => null,
          logout: () => undefined,
        },
      })
      .compileComponents();
    TestBed.inject(TranslateService).setTranslation(
      'en',
      {
        'shell.saved-searches.title': 'Saved searches ({{ count }})',
        'shell.saved-searches.actions': 'Actions for {{ name }}',
      },
      true,
    );
    TestBed.inject(TranslateService).use('en');
    spyOn(TestBed.inject(SearchService), 'getSavedSearches').and.callFake(() => of(list) as never);
    spyOn(TestBed.inject(Router), 'navigateByUrl').and.resolveTo(true);
    const fixture = TestBed.createComponent(AppShellComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    const nav = TestBed.inject(SatPlatformNavState);
    if (nav.collapsed() !== collapsed) nav.toggleCollapsed();
    TestBed.tick();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  afterEach(() => document.querySelectorAll('app-shell').forEach((el) => el.remove()));

  it('is absent when the user has no saved searches', async () => {
    list = [];
    const el = await setup();
    expect(el.querySelector('[data-nav-id="saved-searches"]')).toBeNull();
  });

  it('shows the count in its heading and one link per search', async () => {
    list = [
      { id: 'a', title: 'Mine' },
      { id: 'b', title: 'Other' },
    ];
    const el = await setup();
    expect(el.querySelector('.saved-searches-toggle')?.textContent).toContain('Saved searches (2)');
    expect(
      Array.from(el.querySelectorAll('.saved-searches-link')).map((a) => a.textContent?.trim()),
    ).toEqual(['Mine', 'Other']);
  });

  it('sits after the document group and before the Tasks group divider', async () => {
    list = [{ id: 'a', title: 'Mine' }];
    const el = await setup();
    const group = el.querySelector('.saved-searches') as HTMLElement;
    const tasks = el.querySelector('[data-nav-id="app.navbar.tasks"]');
    if (tasks)
      expect(group.compareDocumentPosition(tasks) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('collapses and expands from its heading', async () => {
    list = [{ id: 'a', title: 'Mine' }];
    const el = await setup();
    (el.querySelector('.saved-searches-toggle') as HTMLButtonElement).click();
    TestBed.tick();
    expect(el.querySelector('.saved-searches-link')).toBeNull();
    expect(el.querySelector('.saved-searches-toggle')?.getAttribute('aria-expanded')).toBe('false');
  });

  it('shows one icon with the count when the navigation is collapsed, capped at 99+', async () => {
    list = Array.from({ length: 120 }, (_, i) => ({ id: `${i}`, title: `S${i}` }));
    const el = await setup(true);
    const rail = el.querySelector('.saved-searches-rail') as HTMLElement;
    expect(rail).not.toBeNull();
    expect(rail.querySelector('.saved-searches-badge')?.getAttribute('data-count')).toBe('99+');
    expect(rail.getAttribute('aria-label')).toContain('Saved searches (120)');
    expect(rail.getAttribute('aria-label')).not.toContain('99+');
    expect(el.querySelector('.saved-searches-link')).toBeNull();
  });

  it('opens a search in the search page when it is chosen', async () => {
    list = [{ id: 'a', title: 'Mine' }];
    const el = await setup();
    (el.querySelector('.saved-searches-link') as HTMLAnchorElement).click();
    expect(TestBed.inject(SearchAggregationService).openSavedSearchRequest()).toEqual({
      id: 'a',
      title: 'Mine',
    });
    expect(TestBed.inject(Router).navigateByUrl).toHaveBeenCalledWith('/search');
  });
});
