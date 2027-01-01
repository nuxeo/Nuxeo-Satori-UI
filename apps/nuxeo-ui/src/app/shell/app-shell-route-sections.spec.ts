import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { NavigationEnd, Router, type Event as RouterEvent } from '@angular/router';
import type { Subject } from 'rxjs';

import { appConfig } from '../app.config';
import { AuthService } from '../auth/auth.service';
import { APP_NAV_ITEMS, PACKAGED_NAV_ITEMS } from '@nuxeo/satori-platform/extensions';
import { AppShellComponent } from './app-shell.component';

describe('AppShellComponent — a route-opened drawer with a hidden or nested section (NXSAT-920)', () => {
  const authMock = {
    isAuthenticated: signal(true),
    username: signal('Administrator'),
    hasAdministrationAccess: signal(true),
    isAdministrator: signal(true),
    basicCredentials: () => null,
    shareAuthToken: () => null,
    logout: () => undefined,
  } as unknown as AuthService;

  let http: HttpTestingController;
  let component: AppShellComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppShellComponent],
      providers: [
        ...appConfig.providers,
        provideHttpClientTesting(),
        // Collections hidden from the sidebar by a manifest, and a Contracts section with its own
        // drawer nested under /browse, the entry docs/extension-reference.md documents.
        {
          provide: APP_NAV_ITEMS,
          useValue: signal([
            ...PACKAGED_NAV_ITEMS.filter((item) => item.path !== '/collections'),
            {
              ...PACKAGED_NAV_ITEMS.find((item) => item.path === '/browse')!,
              id: 'acme.navbar.contracts',
              path: '/browse/default-domain/contracts',
            },
          ]),
        },
      ],
    })
      .overrideProvider(AuthService, { useValue: authMock })
      .compileComponents();

    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(AppShellComponent);
    fixture.detectChanges();
    component = fixture.componentInstance;
  });

  afterEach(() => {
    const emptyDocumentList = {
      entries: [],
      totalSize: 0,
      currentPageSize: 0,
      currentPageIndex: 0,
      numberOfPages: 0,
    };
    http.match(() => true).forEach((request) => request.flush(emptyDocumentList));
    http.verify();
  });

  function navigatedTo(url: string): void {
    (TestBed.inject(Router).events as Subject<RouterEvent>).next(new NavigationEnd(1, url, url));
  }

  it('closes a route-opened Browse for a Collections route the manifest hides from the sidebar', () => {
    navigatedTo('/browse/default-domain/workspaces/QA287');
    expect(component.activeDrawerItem()?.path).toBe('/browse');

    navigatedTo('/collections/abc');

    expect(component.drawerOpen()).toBe(false);
    expect(component.activeDrawerItem()).toBeNull();
  });

  it('opens the Contracts drawer, not Browse, for a route into it, and keeps it while inside', () => {
    navigatedTo('/browse/default-domain/workspaces/QA287');
    expect(component.activeDrawerItem()?.path).toBe('/browse');

    navigatedTo('/browse/default-domain/contracts');

    expect(component.drawerOpen()).toBe(true);
    expect(component.activeDrawerItem()?.path).toBe('/browse/default-domain/contracts');
  });
});
