import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { SelectionService } from '@nuxeo/satori-platform/nuxeo-client';

import { appConfig } from '../app.config';
import { AuthService } from '../auth/auth.service';
import { AppShellComponent } from './app-shell.component';

/**
 * NXSAT-882 — the shell's selection bar steps aside for a page that offers the selection's actions
 * in its own header (Browse), so an action is never offered twice; every other page keeps it.
 */
describe('AppShellComponent — selection bar and page actions', () => {
  let http: HttpTestingController;

  const authMock: Partial<Record<keyof AuthService, unknown>> = {
    isAuthenticated: signal(true),
    username: signal('test.user'),
    hasAdministrationAccess: signal(true),
    isAdministrator: signal(true),
    basicCredentials: () => null,
    shareAuthToken: () => null,
    logout: () => undefined,
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppShellComponent],
      providers: [...appConfig.providers, provideHttpClientTesting()],
    })
      .overrideProvider(AuthService, { useValue: authMock })
      .compileComponents();
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    TestBed.inject(SelectionService).resetUiState();
    TestBed.inject(SelectionService).setPageActions(false);
    http
      .match(() => true)
      .forEach((request) =>
        request.flush({ entries: [], totalSize: 0, currentPageSize: 0, numberOfPages: 0 }),
      );
  });

  it('shows the bar for a selection, and hides it while the page offers the actions itself', () => {
    const fixture = TestBed.createComponent(AppShellComponent);
    const selection = TestBed.inject(SelectionService);
    const host = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    expect(host.querySelector('lib-selection-topbar')).toBeNull();

    selection.toggle('doc-1', 'Contract.pdf');
    fixture.detectChanges();
    expect(host.querySelector('lib-selection-topbar')).not.toBeNull();
    expect(host.querySelector('.has-selection-topbar')).not.toBeNull();

    selection.setPageActions(true);
    fixture.detectChanges();
    expect(host.querySelector('lib-selection-topbar')).toBeNull();
    expect(host.querySelector('.has-selection-topbar')).toBeNull();

    selection.setPageActions(false);
    fixture.detectChanges();
    expect(host.querySelector('lib-selection-topbar')).not.toBeNull();
  });
});
