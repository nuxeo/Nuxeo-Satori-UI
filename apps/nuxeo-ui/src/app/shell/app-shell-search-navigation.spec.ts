import { signal, ViewContainerRef } from '@angular/core';
import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { NavigationEnd, NavigationStart, Router } from '@angular/router';
import { of, Subject } from 'rxjs';
import {
  DocumentDetailService,
  SearchAggregationService,
  type NuxeoDocumentList,
} from '@nuxeo/satori-platform/nuxeo-client';
import {
  NxsColumnPickerComponent,
  NxsCommentsComponent,
  NxsRichTooltipComponent,
} from '@nuxeo/satori-platform/components';

import { appConfig } from '../app.config';
import { AuthService } from '../auth/auth.service';
import type { AppNavItem } from '../platform-nav-items';
import { AppShellComponent } from './app-shell.component';

describe('AppShellComponent — search return navigation', () => {
  let currentUrl: string;
  let navigation: Subject<NavigationEnd | NavigationStart>;
  let navigated: string[];

  beforeEach(async () => {
    currentUrl = '/browse/contracts?page=2';
    navigation = new Subject<NavigationEnd | NavigationStart>();
    navigated = [];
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
    const router = TestBed.inject(Router);
    spyOnProperty(router, 'url', 'get').and.callFake(() => currentUrl);
    spyOnProperty(router, 'events', 'get').and.returnValue(navigation);
    spyOn(router, 'navigateByUrl').and.callFake((url) => {
      navigated.push(String(url));
      return Promise.resolve(true);
    });
  });

  function finishNavigation(url: string): void {
    navigation.next(new NavigationStart(1, url));
    currentUrl = url;
    navigation.next(new NavigationEnd(1, url, url));
  }

  it('leaves the search field when Search is closed, so no caret keeps blinking', () => {
    const fixture = TestBed.createComponent(AppShellComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    const input = fixture.nativeElement.querySelector(
      '#global-header-search-input',
    ) as HTMLInputElement;
    input.focus();
    expect(document.activeElement).withContext('the field is focused before closing').toBe(input);
    fixture.componentInstance.closeSearch();
    expect(document.activeElement).withContext('closing releases the field').not.toBe(input);
    fixture.nativeElement.remove();
  });

  it('returns to Browse after a customer Search navigation entry opens the workspace', () => {
    const shell = TestBed.createComponent(AppShellComponent).componentInstance;
    shell.onNavClick(
      { id: 'customer.search', path: '/search', label: 'Search' } as AppNavItem,
      new MouseEvent('click'),
    );
    finishNavigation('/search');
    shell.closeSearch();
    expect(navigated.at(-1)).toBe('/browse/contracts?page=2');
  });

  it('retains the origin and submitted keyword when Enter follows a click before navigation ends', () => {
    const shell = TestBed.createComponent(AppShellComponent).componentInstance;
    shell.onGlobalSearchActivate();
    shell.onGlobalSearchInput('contract');
    shell.submitGlobalSearch();
    finishNavigation('/search');
    expect(TestBed.inject(SearchAggregationService).keywordRequest()).toEqual({
      term: 'contract',
    });
    shell.closeSearch();
    expect(navigated.at(-1)).toBe('/browse/contracts?page=2');
  });

  it('retains the completed origin when router.url changes before Search NavigationEnd', () => {
    const shell = TestBed.createComponent(AppShellComponent).componentInstance;
    shell.onGlobalSearchActivate();
    navigation.next(new NavigationStart(1, '/search'));
    currentUrl = '/search';
    shell.onGlobalSearchInput('contract');
    shell.submitGlobalSearch();
    navigation.next(new NavigationEnd(1, '/search', '/search'));
    expect(TestBed.inject(SearchAggregationService).keywordRequest()).toEqual({ term: 'contract' });
    shell.closeSearch();
    expect(navigated.at(-1)).toBe('/browse/contracts?page=2');
  });

  it('uses Dashboard as the fallback for a direct Search deep link', () => {
    currentUrl = '/search';
    const shell = TestBed.createComponent(AppShellComponent).componentInstance;
    shell.closeSearch();
    expect(navigated).toEqual(['/dashboard']);
  });

  it('keeps Ask Agent beside the open Search field, disabled until its picker exists', () => {
    const fixture = TestBed.createComponent(AppShellComponent);
    finishNavigation('/search');
    fixture.detectChanges();
    const pill = fixture.nativeElement.querySelector('.header-ask-agent') as HTMLButtonElement;
    expect(pill).not.toBeNull();
    // The test bed has no catalogue loaded, so the key itself is what renders.
    expect(pill.textContent).toContain('search.workspace.ask-agent');
    expect(pill.getAttribute('aria-disabled')).toBe('true');
  });

  it('shows Ask Agent, disabled, while Search is closed too, as in the prototype', () => {
    const fixture = TestBed.createComponent(AppShellComponent);
    finishNavigation('/dashboard');
    fixture.detectChanges();
    const pills = fixture.nativeElement.querySelectorAll('.header-ask-agent');
    expect(pills.length).toBe(1);
    expect((pills[0] as HTMLButtonElement).getAttribute('aria-disabled')).toBe('true');
  });

  it('restores the applied keyword when reopening a closed search with Enter', () => {
    const fixture = TestBed.createComponent(AppShellComponent);
    const shell = fixture.componentInstance;
    const state = TestBed.inject(SearchAggregationService);
    state.drawerFilters.set({ ecm_fulltext: 'contract' });
    finishNavigation('/search');
    fixture.detectChanges();
    shell.closeSearch();
    finishNavigation('/browse/contracts?page=2');
    fixture.detectChanges();
    const input = fixture.nativeElement.querySelector(
      '#global-header-search-input',
    ) as HTMLInputElement;
    expect(input.value).toBe('');
    input.focus();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(state.keywordRequest()).toEqual({ term: 'contract' });
    expect(navigated.at(-1)).toBe('/search');
  });

  it('preserves an intentionally empty draft when reopening with Enter', () => {
    const fixture = TestBed.createComponent(AppShellComponent);
    const state = TestBed.inject(SearchAggregationService);
    state.drawerFilters.set({ ecm_fulltext: 'contract' });
    fixture.detectChanges();
    const input = fixture.nativeElement.querySelector(
      '#global-header-search-input',
    ) as HTMLInputElement;
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(state.keywordRequest()).toEqual({ term: '' });
    expect(navigated.at(-1)).toBe('/search');
  });

  for (const key of ['Enter', 'Escape']) {
    it(`ignores ${key} during IME composition and handles it after composition ends`, () => {
      const fixture = TestBed.createComponent(AppShellComponent);
      const shell = fixture.componentInstance;
      const state = TestBed.inject(SearchAggregationService);
      finishNavigation('/search');
      fixture.detectChanges();
      shell.onGlobalSearchInput('契約');
      fixture.detectChanges();
      const input = fixture.nativeElement.querySelector(
        '#global-header-search-input',
      ) as HTMLInputElement;
      input.dispatchEvent(new KeyboardEvent('keydown', { key, isComposing: true, bubbles: true }));
      expect(navigated).toEqual([]);
      expect(state.keywordRequest()).toBeNull();
      expect(shell.globalSearchTerm()).toBe('契約');
      input.dispatchEvent(new KeyboardEvent('keydown', { key, isComposing: false, bubbles: true }));
      if (key === 'Enter') {
        expect(state.keywordRequest()).toEqual({ term: '契約' });
      } else {
        // As in the prototype: Escape clears typed keywords first, without leaving search...
        expect(navigated).toEqual([]);
        expect(shell.globalSearchTerm()).toBe('');
        expect(state.keywordRequest()).toEqual({ term: '', clear: true });
        // ...and a second Escape, on the empty field, closes it.
        fixture.detectChanges();
        input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
        expect(navigated).toEqual(['/browse/contracts?page=2']);
      }
    });
  }

  it('does not capture Login when constructed during the initial Search navigation', () => {
    currentUrl = '/login';
    const shell = TestBed.createComponent(AppShellComponent).componentInstance;
    // The initial NavigationStart preceded shell construction; only its completion is observed.
    currentUrl = '/search';
    navigation.next(new NavigationEnd(1, '/search', '/search'));
    shell.closeSearch();
    expect(navigated).toEqual(['/dashboard']);
  });

  it('tracks drawer-driven entry and retains its origin through search pagination', () => {
    const shell = TestBed.createComponent(AppShellComponent).componentInstance;
    finishNavigation('/doc/first?searchQueue=true&quickFilters=noFolder');
    finishNavigation('/search?quickFilters=noFolder');
    finishNavigation('/search?quickFilters=noFolder&page=2');
    shell.closeSearch();
    expect(navigated).toEqual(['/doc/first?searchQueue=true&quickFilters=noFolder']);
  });

  it('consumes Escape when closing expanded navigation', () => {
    const shell = TestBed.createComponent(AppShellComponent).componentInstance;
    shell.togglePlatformNav();
    const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    shell.closePlatformNavigation(event);
    expect(shell.platformNavCollapsed()).toBeTrue();
    expect(event.defaultPrevented).toBeTrue();
  });

  it('keeps navigation and Search open during IME Escape, then closes navigation first', () => {
    const fixture = TestBed.createComponent(AppShellComponent);
    const shell = fixture.componentInstance;
    finishNavigation('/search');
    fixture.detectChanges();
    shell.togglePlatformNav();
    shell.onGlobalSearchInput('契約');
    fixture.detectChanges();
    const input = fixture.nativeElement.querySelector(
      '#global-header-search-input',
    ) as HTMLInputElement;
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true }),
    );
    expect(shell.platformNavCollapsed()).toBeFalse();
    expect(shell.globalSearchTerm()).toBe('契約');
    expect(navigated).toEqual([]);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(shell.platformNavCollapsed()).toBeTrue();
    expect(shell.globalSearchTerm()).toBe('契約');
    expect(navigated).toEqual([]);
  });

  it('leaves Escape available when navigation is already collapsed', () => {
    const shell = TestBed.createComponent(AppShellComponent).componentInstance;
    const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    shell.closePlatformNavigation(event);
    expect(shell.platformNavCollapsed()).toBeTrue();
    expect(event.defaultPrevented).toBeFalse();
  });

  it('does not dismiss navigation when a child already consumed Escape', () => {
    const shell = TestBed.createComponent(AppShellComponent).componentInstance;
    shell.togglePlatformNav();
    const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    event.preventDefault();
    shell.closePlatformNavigation(event);
    expect(shell.platformNavCollapsed()).toBeFalse();
  });

  it('lets the column picker consume Escape and restore its opener without collapsing navigation', () => {
    const fixture = TestBed.createComponent(AppShellComponent);
    fixture.detectChanges();
    const shell = fixture.componentInstance;
    shell.togglePlatformNav();
    const content = fixture.nativeElement.querySelector(
      'sat-platform-nav-main-content',
    ) as HTMLElement;
    const opener = document.createElement('button');
    content.appendChild(opener);
    opener.focus();
    const picker = fixture.componentRef.injector
      .get(ViewContainerRef)
      .createComponent(NxsColumnPickerComponent);
    picker.setInput('columns', [{ key: 'title', label: 'Title', visible: true }]);
    content.appendChild(picker.location.nativeElement);
    let dismissed = false;
    picker.instance.dismiss.subscribe(() => {
      dismissed = true;
      picker.destroy();
    });
    picker.changeDetectorRef.detectChanges();
    const dialog = picker.location.nativeElement.querySelector('[role="dialog"]') as HTMLElement;
    dialog.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    expect(dismissed).toBeTrue();
    expect(shell.platformNavCollapsed()).toBeFalse();
    expect(document.activeElement).toBe(opener);
  });

  it('closes navigation before Search when Escape originates in the keyword field', () => {
    const shell = TestBed.createComponent(AppShellComponent).componentInstance;
    const closeSearch = spyOn(shell, 'closeSearch');
    shell.togglePlatformNav();
    shell.onSearchEscape(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    expect(shell.platformNavCollapsed()).toBeTrue();
    expect(closeSearch).not.toHaveBeenCalled();
  });

  it('retains Search Escape behavior when navigation is collapsed', () => {
    const shell = TestBed.createComponent(AppShellComponent).componentInstance;
    const closeSearch = spyOn(shell, 'closeSearch');
    shell.onSearchEscape(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(closeSearch).toHaveBeenCalledTimes(1);
  });

  for (const expanded of [false, true]) {
    it(`dismisses a hovered tooltip from Search with navigation ${expanded ? 'expanded' : 'collapsed'}`, fakeAsync(() => {
      const fixture = TestBed.createComponent(AppShellComponent);
      const shell = fixture.componentInstance;
      finishNavigation('/collections/example');
      fixture.detectChanges();
      if (expanded) shell.togglePlatformNav();
      fixture.detectChanges();
      const closeSearch = spyOn(shell, 'closeSearch');
      const content = fixture.nativeElement.querySelector(
        'sat-platform-nav-main-content',
      ) as HTMLElement;
      const tooltip = fixture.componentRef.injector
        .get(ViewContainerRef)
        .createComponent(NxsRichTooltipComponent);
      tooltip.setInput('heading', 'About');
      tooltip.setInput('content', 'Collection details');
      tooltip.setInput('triggerLabel', 'About');
      content.appendChild(tooltip.location.nativeElement);
      tooltip.changeDetectorRef.detectChanges();
      const input = content.querySelector('#global-header-search-input') as HTMLInputElement;
      input.focus();
      tooltip.location.nativeElement.dispatchEvent(
        new PointerEvent('pointerenter', { pointerType: 'mouse' }),
      );
      tick(200);
      tooltip.changeDetectorRef.detectChanges();
      expect(
        tooltip.location.nativeElement.querySelector('.nxs-rich-tooltip__panel'),
      ).not.toBeNull();
      expect(document.activeElement).toBe(input);
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
      tooltip.changeDetectorRef.detectChanges();
      expect(tooltip.location.nativeElement.querySelector('.nxs-rich-tooltip__panel')).toBeNull();
      expect(shell.platformNavCollapsed()).toBeTrue();
      expect(closeSearch).toHaveBeenCalledTimes(expanded ? 0 : 1);
      tooltip.destroy();
    }));
  }

  for (const buttonIndex of [0, 1]) {
    it(`keeps navigation expanded when Escape cancels a comment from edit button ${buttonIndex}`, fakeAsync(() => {
      const documents = TestBed.inject(DocumentDetailService);
      spyOn(documents, 'getAllComments').and.returnValue(
        of({
          entries: [
            {
              uid: 'comment-escape',
              title: 'Comment',
              type: 'Comment',
              path: '/doc/comment',
              lastModified: '2026-12-01T00:00:00Z',
              properties: {
                'comment:parentId': 'doc-escape',
                'comment:text': 'Original comment',
                'comment:author': 'test.user',
                'comment:creationDate': '2026-12-01T00:00:00Z',
              },
            },
          ],
          resultsCount: 1,
          totalSize: 1,
          currentPageSize: 1,
          currentPageIndex: 0,
          numberOfPages: 1,
        } satisfies NuxeoDocumentList),
      );
      const update = spyOn(documents, 'updateComment');
      const fixture = TestBed.createComponent(AppShellComponent);
      const shell = fixture.componentInstance;
      finishNavigation('/doc/doc-escape');
      fixture.detectChanges();
      shell.togglePlatformNav();
      fixture.detectChanges();
      const content = fixture.nativeElement.querySelector(
        'sat-platform-nav-main-content',
      ) as HTMLElement;
      const comments = fixture.componentRef.injector
        .get(ViewContainerRef)
        .createComponent(NxsCommentsComponent);
      comments.setInput('documentUid', 'doc-escape');
      content.appendChild(comments.location.nativeElement);
      comments.changeDetectorRef.detectChanges();
      tick();
      comments.changeDetectorRef.detectChanges();
      const root = comments.location.nativeElement as HTMLElement;
      const menu = root.querySelector<HTMLButtonElement>('.nxs-comments__menu');
      expect(menu).not.toBeNull();
      menu?.click();
      comments.changeDetectorRef.detectChanges();
      tick(300);
      const edit = document.querySelector<HTMLButtonElement>('.mat-mdc-menu-panel button');
      expect(edit).not.toBeNull();
      edit?.click();
      tick(500);
      comments.changeDetectorRef.detectChanges();
      const editor = root.querySelector('.nxs-comments__composer--edit');
      expect(editor).not.toBeNull();
      const control = editor?.querySelectorAll<HTMLButtonElement>('button')[buttonIndex];
      expect(control).toBeDefined();
      control?.focus();
      control?.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          keyCode: 27,
          bubbles: true,
          cancelable: true,
        }),
      );
      tick();
      comments.changeDetectorRef.detectChanges();
      expect(root.querySelector('.nxs-comments__composer--edit')).toBeNull();
      expect(shell.platformNavCollapsed()).toBeFalse();
      expect(update).not.toHaveBeenCalled();
      TestBed.tick();
      expect(document.activeElement).toBe(menu);
      comments.destroy();
    }));
  }

  for (const mobile of [false, true]) {
    it(`restores focus to the ${mobile ? 'mobile' : 'desktop'} navigation trigger`, () => {
      const fixture = TestBed.createComponent(AppShellComponent);
      fixture.detectChanges();
      const root: HTMLElement = fixture.nativeElement;
      const selector = mobile
        ? '[satAppHeaderPlatformNavMobileTrigger]'
        : '#sat-platform-nav-title-icon';
      const trigger = root.querySelector<HTMLButtonElement>(selector);
      if (!trigger) throw new Error(`Missing navigation trigger: ${selector}`);
      const focus = spyOn(trigger, 'focus');
      const matchMedia = window.matchMedia.bind(window);
      spyOn(window, 'matchMedia').and.callFake((query) => {
        const media = matchMedia(query);
        Object.defineProperty(media, 'matches', { value: mobile });
        return media;
      });
      fixture.componentInstance.togglePlatformNav();
      fixture.componentInstance.closePlatformNavigation(
        new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }),
      );
      expect(focus).toHaveBeenCalledTimes(1);
    });
  }
});
