import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { appConfig } from '../app.config';
import { AuthService } from '../auth/auth.service';
import { AppShellComponent } from './app-shell.component';

/**
 * NXSAT-866: the profile flyout replaces the sidebar user button and the header gear. Its Settings
 * entry is an action that goes to settings, so it only ever opens them.
 */
describe('app shell — profile flyout (NXSAT-866)', () => {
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
  let fixture: ComponentFixture<AppShellComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppShellComponent],
      providers: [...appConfig.providers, provideHttpClientTesting()],
    })
      .overrideProvider(AuthService, { useValue: authMock })
      .compileComponents();
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(AppShellComponent);
    fixture.detectChanges();
  });

  afterEach(() => {
    const empty = {
      entries: [],
      totalSize: 0,
      currentPageSize: 0,
      currentPageIndex: 0,
      numberOfPages: 0,
    };
    http
      .match(() => true)
      .filter((request) => !request.cancelled)
      .forEach((request) => request.flush(empty));
    http.verify();
  });

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;

  /** Opens the flyout and chooses an entry. Change detection only: the shell's timers never settle. */
  function chooseFromFlyout(itemId: string): void {
    (el().querySelector('.nxs-profile-flyout__trigger') as HTMLButtonElement).click();
    fixture.detectChanges();
    (el().querySelector(`[data-item-id="${itemId}"]`) as HTMLButtonElement).click();
    fixture.detectChanges();
  }

  it('puts the flyout in the header, with the other header actions', () => {
    expect(el().querySelector('sat-app-header nxs-profile-flyout')).not.toBeNull();
  });

  it('no longer has the sidebar user button or the header gear', () => {
    expect(el().querySelector('sat-platform-nav-user')).toBeNull();
    expect(el().querySelector('.header-settings-menu-button')).toBeNull();
  });

  it('opens the settings drawer when Settings is chosen', () => {
    chooseFromFlyout('settings');
    expect(fixture.componentInstance.drawerOpen()).toBeTrue();
    expect(fixture.componentInstance.activeDrawerItem()?.path).toBe('/settings');
  });

  it('keeps settings open when Settings is chosen again, instead of closing it', () => {
    chooseFromFlyout('settings');
    chooseFromFlyout('settings');
    expect(fixture.componentInstance.drawerOpen()).toBeTrue();
    expect(fixture.componentInstance.activeDrawerItem()?.path).toBe('/settings');
  });

  it('switches to settings from another drawer', () => {
    fixture.componentInstance.drawerOpen.set(true);
    fixture.componentInstance.activeDrawerItem.set({
      id: 'app.navbar.browse',
      labelKey: 'nav.item.browse',
      label: 'Browse',
      path: '/browse',
      icon: 'folder',
      hasDrawer: true,
    });
    chooseFromFlyout('settings');
    expect(fixture.componentInstance.activeDrawerItem()?.path).toBe('/settings');
  });
});
