import { signal } from '@angular/core';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { Router } from '@angular/router';
import { Subject, of } from 'rxjs';

import { ViewerOpenLink } from '@nuxeo/satori-platform/ui';

import { AuthService } from './auth.service';
import { POST_LOGIN_RETURN_STORAGE_KEY, PostLoginReturnService } from './post-login-return';
import { SESSION_TIMEOUT_CONFIG } from './session-timeout.config';
import { SessionTimeoutService } from './session-timeout.service';

describe('SessionTimeoutService', () => {
  let service: SessionTimeoutService;
  let auth: jasmine.SpyObj<AuthService>;
  let router: jasmine.SpyObj<Router>;
  let dialog: jasmine.SpyObj<MatDialog>;
  let afterClosed$: Subject<boolean | undefined>;

  const idleTimeoutMs = 5_000;
  const warningBeforeMs = 2_000;

  beforeEach(() => {
    sessionStorage.removeItem(POST_LOGIN_RETURN_STORAGE_KEY);
    auth = jasmine.createSpyObj<AuthService>('AuthService', [
      'isAuthenticated',
      'logout',
      'username',
    ]);
    auth.isAuthenticated.and.returnValue(true);
    auth.username.and.returnValue('alice');

    router = jasmine.createSpyObj<Router>('Router', ['navigate', 'serializeUrl'], {
      url: '/view/5f1c2b3a-0000-4000-8000-000000000001',
      currentNavigation: (() => null) as unknown as Router['currentNavigation'],
    });
    router.navigate.and.returnValue(Promise.resolve(true));

    afterClosed$ = new Subject<boolean | undefined>();
    dialog = jasmine.createSpyObj<MatDialog>('MatDialog', ['open', 'closeAll']);
    dialog.open.and.returnValue({
      afterClosed: () => afterClosed$.asObservable(),
      close: () => {
        afterClosed$.next(undefined);
        afterClosed$.complete();
      },
    } as never);

    TestBed.configureTestingModule({
      providers: [
        SessionTimeoutService,
        { provide: AuthService, useValue: auth },
        { provide: Router, useValue: router },
        { provide: MatDialog, useValue: dialog },
        {
          provide: SESSION_TIMEOUT_CONFIG,
          useValue: { idleTimeoutMs, warningBeforeMs },
        },
      ],
    });

    service = TestBed.inject(SessionTimeoutService);
  });

  afterEach(() => {
    service.stop();
    sessionStorage.removeItem(POST_LOGIN_RETURN_STORAGE_KEY);
  });

  it('saves the open address for the same user when the session expires (NXSAT-932)', () => {
    service.start();
    service.expireDueToServer();
    const returns = TestBed.inject(PostLoginReturnService);
    expect(returns.destination('bob')).toBe('/dashboard');

    auth.isAuthenticated.and.returnValue(true);
    service.start();
    service.expireDueToServer();
    expect(returns.destination('alice')).toBe('/view/5f1c2b3a-0000-4000-8000-000000000001');
  });

  it('saves the file open in the viewer, at its page, over the page behind it (NXSAT-932)', () => {
    // As Browse leaves it: the folder in the address, the file and its page in the viewer only.
    Object.defineProperty(router, 'url', { value: '/browse/default-domain/workspaces/Claims' });
    TestBed.inject(ViewerOpenLink).provide(signal('/view/f-1?page=3'));
    service.start();
    service.expireDueToServer();
    // Load-bearing: the folder alone was saved, and signing back in lost the file and its page.
    expect(TestBed.inject(PostLoginReturnService).destination('alice')).toBe('/view/f-1?page=3');
  });

  it('still saves a navigation in flight before the open file (NXSAT-932)', () => {
    const navigation = Object.getOwnPropertyDescriptor(router, 'currentNavigation')!
      .get as jasmine.Spy;
    navigation.and.returnValue(() => ({ finalUrl: {} }));
    router.serializeUrl.and.returnValue('/doc/next');
    TestBed.inject(ViewerOpenLink).provide(signal('/view/f-1?page=3'));
    service.start();
    service.expireDueToServer();
    expect(TestBed.inject(PostLoginReturnService).destination('alice')).toBe('/doc/next');
  });

  it('closes every open dialog before going to sign-in, so none stays over it (NXSAT-932)', () => {
    const order: string[] = [];
    dialog.closeAll.and.callFake(() => {
      order.push('closeAll');
    });
    router.navigate.and.callFake(() => {
      order.push('navigate');
      return Promise.resolve(true);
    });
    service.start();
    service.expireDueToServer();
    expect(order).toEqual(['closeAll', 'navigate']);
  });

  it('does not close dialogs when there is no session to expire', () => {
    auth.isAuthenticated.and.returnValue(false);
    service.expireDueToServer();
    expect(dialog.closeAll).not.toHaveBeenCalled();
  });

  it('saves the address after logout, which forgets any earlier one (NXSAT-932)', () => {
    const order: string[] = [];
    auth.logout.and.callFake(() => {
      order.push('logout');
    });
    const returns = TestBed.inject(PostLoginReturnService);
    spyOn(returns, 'remember').and.callFake(() => {
      order.push('remember');
    });
    service.start();
    service.expireDueToServer();
    expect(order).toEqual(['logout', 'remember']);
    expect(returns.remember).toHaveBeenCalledWith(
      '/view/5f1c2b3a-0000-4000-8000-000000000001',
      'alice',
    );
  });

  it('starts idle tracking when authenticated', () => {
    service.start();
    expect(service).toBeTruthy();
    service.stop();
    expect(auth.logout).not.toHaveBeenCalled();
  });

  it('does not start when the user is not authenticated', fakeAsync(() => {
    auth.isAuthenticated.and.returnValue(false);
    service.start();
    tick(idleTimeoutMs);
    expect(auth.logout).not.toHaveBeenCalled();
  }));

  it('logs out after the full idle period', fakeAsync(() => {
    service.start();
    tick(idleTimeoutMs);
    expect(auth.logout).toHaveBeenCalled();
    expect(router.navigate).toHaveBeenCalledWith(['/login'], {
      queryParams: { reason: 'session-expired' },
    });
  }));

  it('resets the idle countdown after recordActivity', fakeAsync(() => {
    service.start();
    tick(2_000);
    service.recordActivity();
    tick(4_999);
    expect(auth.logout).not.toHaveBeenCalled();
    tick(1);
    expect(auth.logout).toHaveBeenCalled();
  }));

  it('signs out without saving the open address when the user chooses Sign out in the warning (NXSAT-932)', fakeAsync(() => {
    const returns = TestBed.inject(PostLoginReturnService);
    // An address saved earlier in the tab must not survive an explicit sign-out either.
    returns.remember('/browse/default-domain', 'alice');
    service.start();
    tick(idleTimeoutMs - warningBeforeMs);
    expect(dialog.open).toHaveBeenCalled();

    afterClosed$.next(false);
    afterClosed$.complete();

    expect(auth.logout).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(POST_LOGIN_RETURN_STORAGE_KEY)).toBeNull();
    expect(returns.destination('alice')).toBe('/dashboard');
    // The user signed out; the session did not expire, so no "session expired" message.
    expect(router.navigate).toHaveBeenCalledWith(['/login']);
    expect(dialog.closeAll).toHaveBeenCalled();
    // Nothing left to fire: the warning's own logout timer is cleared.
    tick(warningBeforeMs * 2);
    expect(auth.logout).toHaveBeenCalledTimes(1);
  }));

  it('still saves the open address when the warning runs out unanswered (NXSAT-932)', fakeAsync(() => {
    service.start();
    tick(idleTimeoutMs);
    expect(auth.logout).toHaveBeenCalledTimes(1);
    expect(TestBed.inject(PostLoginReturnService).destination('alice')).toBe(
      '/view/5f1c2b3a-0000-4000-8000-000000000001',
    );
    expect(router.navigate).toHaveBeenCalledWith(['/login'], {
      queryParams: { reason: 'session-expired' },
    });
  }));

  it('opens a warning dialog before logout', fakeAsync(() => {
    dialog.open.and.returnValue({
      afterClosed: () => of(true),
      close: () => undefined,
    } as never);

    service.start();
    tick(idleTimeoutMs - warningBeforeMs);
    expect(dialog.open).toHaveBeenCalled();
    tick(warningBeforeMs);
    expect(auth.logout).not.toHaveBeenCalled();
  }));

  it('expires immediately when the server reports an invalid session', () => {
    service.start();
    service.expireDueToServer();
    expect(auth.logout).toHaveBeenCalled();
    expect(router.navigate).toHaveBeenCalledWith(['/login'], {
      queryParams: { reason: 'session-expired' },
    });
  });

  it('can expire again after a new session starts', () => {
    service.expireDueToServer();
    expect(auth.logout).toHaveBeenCalledTimes(1);

    auth.logout.calls.reset();
    router.navigate.calls.reset();
    auth.isAuthenticated.and.returnValue(true);

    service.start();
    service.expireDueToServer();
    expect(auth.logout).toHaveBeenCalledTimes(1);
  });

  it('logs out after idleTimeoutMs when warningBeforeMs exceeds idleTimeoutMs', fakeAsync(() => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        SessionTimeoutService,
        { provide: AuthService, useValue: auth },
        { provide: Router, useValue: router },
        { provide: MatDialog, useValue: dialog },
        {
          provide: SESSION_TIMEOUT_CONFIG,
          useValue: { idleTimeoutMs: 3_000, warningBeforeMs: 10_000 },
        },
      ],
    });
    service = TestBed.inject(SessionTimeoutService);

    service.start();
    tick(3_000);
    expect(auth.logout).toHaveBeenCalled();
  }));
});
