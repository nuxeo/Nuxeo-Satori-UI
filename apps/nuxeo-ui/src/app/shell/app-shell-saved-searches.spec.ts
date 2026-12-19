import { computed, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Router } from '@angular/router';
import { SatPlatformNavState } from '@hylandsoftware/satori-ui/platform-nav';
import { TranslateService } from '@ngx-translate/core';
import type { SavedSearchOption } from '@nuxeo/satori-platform/nuxeo-client';

import { appConfig } from '../app.config';
import { AuthService } from '../auth/auth.service';
import { AppShellComponent } from './app-shell.component';
import { SavedSearchesNav } from './saved-searches-nav.service';

/**
 * The navigation's Saved searches group (NXSAT-887, after the prototype): inline with a heading
 * and count when the navigation is open, one search icon with a badge and a list beside it when it is
 * collapsed. The list and its actions are {@link SavedSearchesNav}'s, stubbed here.
 */
describe('AppShellComponent — Saved searches group (NXSAT-887)', () => {
  let searches: ReturnType<typeof signal<readonly SavedSearchOption[]>>;
  let currentId: ReturnType<typeof signal<string>>;
  let editable: Set<string>;
  let fixture: ComponentFixture<AppShellComponent>;
  let nav: {
    searches: typeof searches;
    count: ReturnType<typeof computed<number>>;
    badge: ReturnType<typeof computed<string>>;
    expanded: ReturnType<typeof signal<boolean>>;
    currentId: typeof currentId;
    canModify: (search: SavedSearchOption) => boolean;
    toggle: () => void;
    open: jasmine.Spy;
    editFilters: jasmine.Spy;
    rename: jasmine.Spy;
    remove: jasmine.Spy;
  };

  async function setup(
    list: readonly SavedSearchOption[],
    { collapsed = false } = {},
  ): Promise<HTMLElement> {
    searches = signal(list);
    currentId = signal('');
    editable = new Set(list.map((s) => s.id));
    const count = computed(() => searches().length);
    const expanded = signal(true);
    nav = {
      searches,
      count,
      badge: computed(() => (count() > 99 ? '99+' : `${count()}`)),
      expanded,
      currentId,
      canModify: (search) => editable.has(search.id),
      toggle: () => expanded.update((open) => !open),
      open: jasmine.createSpy('open'),
      editFilters: jasmine.createSpy('editFilters'),
      rename: jasmine.createSpy('rename'),
      remove: jasmine.createSpy('remove'),
    };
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
      .overrideProvider(SavedSearchesNav, { useValue: nav })
      .compileComponents();
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation(
      'en',
      {
        'nav.saved-searches.group': 'Saved searches ({{count}})',
        'nav.saved-searches.rail-label': 'Saved searches, {{count}}',
        'nav.saved-searches.options': 'Options for “{{name}}”',
        'nav.saved-searches.edit-filters': 'Edit filters',
        'shell.saved-searches.rename': 'Rename',
        'shell.saved-searches.delete': 'Delete',
      },
      true,
    );
    translate.use('en');
    spyOn(TestBed.inject(Router), 'navigateByUrl').and.resolveTo(true);
    fixture = TestBed.createComponent(AppShellComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    const state = TestBed.inject(SatPlatformNavState);
    if (state.collapsed() !== collapsed) state.toggleCollapsed();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  }

  const menuItems = (): string[] =>
    Array.from(document.querySelectorAll('.nav-saved-menu [mat-menu-item]')).map(
      (item) => item.textContent?.trim() ?? '',
    );

  afterEach(() => {
    document.querySelectorAll('app-shell').forEach((el) => el.remove());
    document.querySelectorAll('.cdk-overlay-container').forEach((el) => el.remove());
  });

  const two: SavedSearchOption[] = [
    { id: 'a', title: 'Budget papers', description: 'Budget documents across Assets.' },
    { id: 'b', title: 'Recent brand files' },
  ];

  it('is absent while the user has no saved searches', async () => {
    const el = await setup([]);
    expect(el.querySelector('[data-nav-id="app.navbar.savedSearches"]')).toBeNull();
    expect(el.querySelector('.nav-saved-rail')).toBeNull();
  });

  describe('with the navigation open', () => {
    it('heads the group with the count, and lists each search by name', async () => {
      const el = await setup(two);
      expect(el.querySelector('.nav-saved-head')?.textContent).toContain('Saved searches (2)');
      expect(
        Array.from(el.querySelectorAll('.nav-saved-name')).map((n) => n.textContent?.trim()),
      ).toEqual(['Budget papers', 'Recent brand files']);
    });

    it('sits after User’s Configurable View and before Tasks', async () => {
      const el = await setup(two);
      const group = el.querySelector('.nav-saved') as HTMLElement;
      const before = el.querySelector('[data-nav-id="app.navbar.configurableView"]');
      const after = el.querySelector('[data-nav-id="app.navbar.tasks"]');
      if (before)
        expect(
          before.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
      if (after)
        expect(
          group.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
      expect(before ?? after).toBeTruthy();
    });

    it('collapses and expands', async () => {
      const el = await setup(two);
      const head = el.querySelector('.nav-saved-head') as HTMLButtonElement;
      expect(head.getAttribute('aria-expanded')).toBe('true');
      head.click();
      await settle();
      expect(head.getAttribute('aria-expanded')).toBe('false');
      expect(el.querySelector('#nav-saved-list')).toBeNull();
      head.click();
      await settle();
      expect(el.querySelector('#nav-saved-list')).not.toBeNull();
    });

    it('opens a search when its row is clicked', async () => {
      const el = await setup(two);
      (el.querySelectorAll('.nav-saved-open')[1] as HTMLButtonElement).click();
      expect(nav.open).toHaveBeenCalledWith(two[1]);
    });

    it('marks the search on screen as current', async () => {
      const el = await setup(two);
      currentId.set('b');
      await settle();
      const rows = el.querySelectorAll('.nav-saved-open');
      expect(rows[0].getAttribute('aria-current')).toBeNull();
      expect(rows[1].getAttribute('aria-current')).toBe('page');
    });

    it('offers Rename, Edit filters and Delete from each row’s "…" menu', async () => {
      const el = await setup(two);
      const more = el.querySelector('.nav-saved-more') as HTMLButtonElement;
      expect(more.getAttribute('aria-label')).toBe('Options for “Budget papers”');
      more.click();
      await settle();
      expect(menuItems()).toEqual(['Rename', 'Edit filters', 'Delete']);
      (document.querySelectorAll('.nav-saved-menu [mat-menu-item]')[2] as HTMLElement).click();
      expect(nav.remove).toHaveBeenCalledWith(two[0]);
    });

    it('offers only Edit filters on a search shared read-only', async () => {
      const el = await setup(two);
      editable.delete('a');
      (el.querySelector('.nav-saved-more') as HTMLButtonElement).click();
      await settle();
      expect(menuItems()).toEqual(['Edit filters']);
      (document.querySelector('.nav-saved-menu [mat-menu-item]') as HTMLElement).click();
      // Only once the menu has closed, so its focus return does not take focus from the filters.
      await settle();
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(nav.editFilters).toHaveBeenCalledWith(two[0]);
    });
  });

  describe('with the navigation collapsed', () => {
    it('is one search icon with the count, named for screen readers', async () => {
      const el = await setup(two, { collapsed: true });
      const rail = el.querySelector('.nav-saved-rail') as HTMLButtonElement;
      expect(rail).not.toBeNull();
      expect(rail.getAttribute('aria-label')).toBe('Saved searches, 2');
      expect(rail.querySelector('.nav-saved-badge')?.textContent?.trim()).toBe('2');
      expect(el.querySelector('.nav-saved-head')).toBeNull();
    });

    it('caps the badge at 99+', async () => {
      const many = Array.from({ length: 120 }, (_, i) => ({ id: `s${i}`, title: `S${i}` }));
      const el = await setup(many, { collapsed: true });
      expect(el.querySelector('.nav-saved-badge')?.textContent?.trim()).toBe('99+');
    });

    it('opens the list beside the rail, and a pick opens the search and closes the list', async () => {
      const el = await setup(two, { collapsed: true });
      const rail = el.querySelector('.nav-saved-rail') as HTMLButtonElement;
      rail.click();
      await settle();
      expect(rail.getAttribute('aria-expanded')).toBe('true');
      const flyout = document.querySelector('.nav-saved-flyout') as HTMLElement;
      expect(flyout.querySelector('.nav-saved-flyout-title')?.textContent).toContain(
        'Saved searches (2)',
      );
      (flyout.querySelectorAll('.nav-saved-open')[0] as HTMLButtonElement).click();
      await settle();
      expect(nav.open).toHaveBeenCalledWith(two[0]);
      expect(document.querySelector('.nav-saved-flyout')).toBeNull();
    });

    it('closes the list on Escape', async () => {
      const el = await setup(two, { collapsed: true });
      (el.querySelector('.nav-saved-rail') as HTMLButtonElement).click();
      await settle();
      const flyout = document.querySelector('.nav-saved-flyout') as HTMLElement;
      flyout.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await settle();
      expect(document.querySelector('.nav-saved-flyout')).toBeNull();
      expect(document.activeElement).toBe(el.querySelector('.nav-saved-rail'));
    });

    describe('from the keyboard', () => {
      const press = (key: string, shiftKey = false): void => {
        (document.activeElement as HTMLElement).dispatchEvent(
          new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true }),
        );
      };
      const rows = (): HTMLElement[] =>
        Array.from(document.querySelectorAll<HTMLElement>('.nav-saved-flyout .nav-saved-open'));

      async function openFlyout(): Promise<HTMLElement> {
        const el = await setup(two, { collapsed: true });
        const rail = el.querySelector('.nav-saved-rail') as HTMLButtonElement;
        rail.focus();
        rail.click();
        await settle();
        return rail;
      }

      it('moves focus to the first search as the list opens', async () => {
        await openFlyout();
        expect(document.activeElement).toBe(rows()[0]);
      });

      it('moves between the searches with Up, Down, Home and End', async () => {
        await openFlyout();
        press('ArrowDown');
        expect(document.activeElement).toBe(rows()[1]);
        press('ArrowDown');
        expect(document.activeElement).toBe(rows()[0]);
        press('ArrowUp');
        expect(document.activeElement).toBe(rows()[1]);
        press('Home');
        expect(document.activeElement).toBe(rows()[0]);
        press('End');
        expect(document.activeElement).toBe(rows()[1]);
      });

      it('closes the list and returns to the rail button on Tab past the last control', async () => {
        const rail = await openFlyout();
        const stops = Array.from(
          document.querySelectorAll<HTMLElement>('.nav-saved-flyout button'),
        );
        stops[stops.length - 2].focus();
        press('Tab');
        await settle();
        // Not the last control yet: the browser moves focus, and the list stays open.
        expect(document.querySelector('.nav-saved-flyout')).not.toBeNull();
        stops[stops.length - 1].focus();
        press('Tab');
        await settle();
        expect(document.querySelector('.nav-saved-flyout')).toBeNull();
        expect(document.activeElement).toBe(rail);
      });

      it('closes the list and returns to the rail button on Shift+Tab before the first search', async () => {
        const rail = await openFlyout();
        press('Tab', true);
        await settle();
        expect(document.querySelector('.nav-saved-flyout')).toBeNull();
        expect(document.activeElement).toBe(rail);
      });
    });
  });
});
