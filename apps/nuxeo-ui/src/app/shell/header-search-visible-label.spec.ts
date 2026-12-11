import { signal } from '@angular/core';

import { fakeAsync, TestBed, tick } from '@angular/core/testing';

import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { TranslateService } from '@ngx-translate/core';

import { appConfig } from '../app.config';

import { AuthService } from '../auth/auth.service';

import { AppShellComponent } from './app-shell.component';

/** Stable id shared by the shell template and this spec's assertions. */

export const GLOBAL_HEADER_SEARCH_INPUT_ID = 'global-header-search-input';

const SEARCH_LABEL_KEY = 'shell.search.placeholder';

/** Distinct marker so the spec proves the catalogue resolved, not a raw key string. */

const SEARCH_LABEL_MARKER = '⟪NXENG-798-visible-search-label⟫';

const authMock = {
  isAuthenticated: signal(true),

  username: signal('test.user'),

  hasAdministrationAccess: signal(true),

  isAdministrator: signal(true),

  basicCredentials: () => null,

  shareAuthToken: () => null,

  logout: () => undefined,
} as unknown as AuthService;

describe('AppShellComponent — header global search name (NXENG-798, prototype placeholder)', () => {
  let http: HttpTestingController;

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

  /**
   * The visible text is the placeholder (design prototype); a visually hidden <label> with the same
   * text names the control. Visible text === accessible name satisfies WCAG 2.5.3 Label in Name.
   */
  it('shows the translated text as the placeholder and names the input with an identical hidden label', fakeAsync(() => {
    const fixture = TestBed.createComponent(AppShellComponent);
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', { [SEARCH_LABEL_KEY]: SEARCH_LABEL_MARKER }, true);
    translate.use('en');
    fixture.detectChanges();
    tick();
    fixture.detectChanges();

    const input = fixture.nativeElement.querySelector(
      `#${GLOBAL_HEADER_SEARCH_INPUT_ID}`,
    ) as HTMLInputElement;
    const label = fixture.nativeElement.querySelector(
      `label[for="${GLOBAL_HEADER_SEARCH_INPUT_ID}"].header-search-label`,
    ) as HTMLLabelElement;

    expect(input.placeholder).toBe(SEARCH_LABEL_MARKER);
    expect(label.textContent!.trim()).toBe(SEARCH_LABEL_MARKER);
    expect(Array.from(input.labels ?? [])).toContain(label);
    // Negative control: not display:none, so it still names the control.
    expect(getComputedStyle(label).display).not.toBe('none');
    expect(label.classList.contains('header-search-label--caption')).toBe(false);
  }));

  it('keeps the typed query in the field with the placeholder text never moving above it', fakeAsync(() => {
    const fixture = TestBed.createComponent(AppShellComponent);
    fixture.detectChanges();
    const input = fixture.nativeElement.querySelector(
      `#${GLOBAL_HEADER_SEARCH_INPUT_ID}`,
    ) as HTMLInputElement;
    const before = getComputedStyle(input).paddingTop;

    fixture.componentInstance.onGlobalSearchInput('reports');
    fixture.detectChanges();
    tick();

    expect(input.value).toBe('reports');
    expect(getComputedStyle(input).paddingTop)
      .withContext('typing must not reserve a caption row above the query')
      .toBe(before);
    expect(fixture.nativeElement.querySelector('.header-search-label--caption')).toBeNull();
  }));
});
