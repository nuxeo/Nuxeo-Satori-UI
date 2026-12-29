import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  MatSnackBar,
  type MatSnackBarRef,
  type TextOnlySnackBar,
} from '@angular/material/snack-bar';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom, of, throwError } from 'rxjs';

import { AppConfigService, DEFAULT_APP_BOOTSTRAP_CONFIG } from '@nuxeo/satori-platform/app-config';

import { AuthService, SignInError } from '../auth/auth.service';
import { testTranslateModule } from '../i18n/translate-testing';
import { LoginPageComponent } from './login-page.component';

/** Synthetic values for unit tests only — not Nuxeo or dev default credentials. */
const MOCK_LOGIN_USER = 'nxsat932-login-spec-user';
const MOCK_LOGIN_SECRET = 'nxsat932-login-spec-secret';

/**
 * The "Your session has expired" message opened by `/login?reason=session-expired` stayed on screen
 * for its full 8 seconds over the page the user was returned to after signing in again (NXSAT-932).
 */
describe('LoginPageComponent session-expired message (NXSAT-932)', () => {
  let auth: jasmine.SpyObj<Pick<AuthService, 'login' | 'startSamlLogin' | 'shareLinkEnded'>>;
  let expiredRef: jasmine.SpyObj<MatSnackBarRef<TextOnlySnackBar>>;
  let open: jasmine.Spy;

  async function create(reason: string | null) {
    auth = jasmine.createSpyObj('AuthService', ['login', 'startSamlLogin', 'shareLinkEnded']);
    // No share link ended in this tab (NXSAT-931): the page has only the expiry to say.
    auth.shareLinkEnded.and.returnValue(false);
    auth.login.and.returnValue(of(undefined));
    Object.defineProperty(auth, 'samlLoginOptions', { get: () => signal([]) });

    expiredRef = jasmine.createSpyObj<MatSnackBarRef<TextOnlySnackBar>>('MatSnackBarRef', [
      'dismiss',
    ]);
    open = jasmine.createSpy('open').and.returnValue(expiredRef);
    // The component imports MatSnackBarModule, which provides its own instance: replaced everywhere.
    TestBed.overrideProvider(MatSnackBar, { useValue: { open } });
    await TestBed.configureTestingModule({
      imports: [testTranslateModule(), LoginPageComponent],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: auth },
        {
          provide: ActivatedRoute,
          useValue: { queryParamMap: of(convertToParamMap(reason ? { reason } : {})) },
        },
        {
          provide: AppConfigService,
          useValue: {
            brandingLogo: signal(null),
            bootstrap: signal(DEFAULT_APP_BOOTSTRAP_CONFIG),
            reportBrandingLogoUnavailable: () => undefined,
          },
        },
      ],
    }).compileComponents();
    await firstValueFrom(TestBed.inject(TranslateService).use('en'));

    spyOn(TestBed.inject(Router), 'navigateByUrl').and.returnValue(Promise.resolve(true));

    const fixture = TestBed.createComponent(LoginPageComponent);
    fixture.detectChanges();
    return fixture;
  }

  async function signIn(fixture: Awaited<ReturnType<typeof create>>): Promise<void> {
    fixture.componentInstance.form.setValue({
      username: MOCK_LOGIN_USER,
      password: MOCK_LOGIN_SECRET,
    });
    fixture.componentInstance.submit();
    await Promise.resolve();
  }

  it('closes the message once the user has signed in again', async () => {
    const fixture = await create('session-expired');
    expect(open).toHaveBeenCalledTimes(1);

    await signIn(fixture);

    expect(expiredRef.dismiss).toHaveBeenCalled();
  });

  it('closes it when the page is left by any other way, too', async () => {
    const fixture = await create('session-expired');
    fixture.destroy();
    expect(expiredRef.dismiss).toHaveBeenCalled();
  });

  it('leaves a failed sign-in to say why, with the message replaced rather than closed after', async () => {
    const fixture = await create('session-expired');
    auth.login.and.returnValue(
      throwError(() => new SignInError('login.message.invalid-credentials')),
    );
    await signIn(fixture);
    // The failure's own message is the second one opened; the expired one is not closed under it.
    expect(open).toHaveBeenCalledTimes(2);
    expect(expiredRef.dismiss).not.toHaveBeenCalled();
  });

  it('does not open, or close, anything without the reason', async () => {
    const fixture = await create(null);
    await signIn(fixture);
    expect(open).not.toHaveBeenCalled();
  });
});
