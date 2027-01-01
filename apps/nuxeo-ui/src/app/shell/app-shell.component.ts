import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  DestroyRef,
  ElementRef,
  OnDestroy,
  ViewChild,
  afterRenderEffect,
  computed,
  effect,
  inject,
  signal,
  untracked,
  ChangeDetectionStrategy,
} from '@angular/core';
import { NavigationEnd, NavigationStart, Router, RouterOutlet } from '@angular/router';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { catchError, filter, map, of, switchMap } from 'rxjs';
import { MatDialogModule } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatSidenavModule } from '@angular/material/sidenav';
import { MatTooltipModule } from '@angular/material/tooltip';
import { SatAppHeaderModule } from '@hylandsoftware/satori-ui/app-header';
import { SatAvatarModule } from '@hylandsoftware/satori-ui/avatar';
import { SatLogoModule } from '@hylandsoftware/satori-ui/logo';
import { SatPlatformNavModule, SatPlatformNavState } from '@hylandsoftware/satori-ui/platform-nav';
import {
  CollectionService,
  BrowseContextService,
  SearchAggregationService,
  SelectionMessageService,
  SelectionService,
  UserService,
  readClipboardDocs,
  isBrowseRouterUrl,
  parseBrowseNuxeoPathFromRouterUrl,
  toBrowseRouterUrl,
  docTypeIcon,
} from '@nuxeo/satori-platform/nuxeo-client';
import {
  NXS_PROFILE_FLYOUT_ID,
  NxsProfileFlyoutComponent,
  type NxsProfileItemId,
  type NxsProfileRowId,
} from '@nuxeo/satori-platform/components';
import {
  AdminPageNavComponent,
  AdminPageSelectComponent,
  PageHeaderService,
  PageIntroComponent,
  SelectionTopbarComponent,
  ViewerHostComponent,
  DocumentOpener,
} from '@nuxeo/satori-platform/ui';
import { AiChatService, AiFeatureFlagService } from '@agentic-ui/shared/ai-client';
import { AppConfigService } from '@nuxeo/satori-platform/app-config';
import {
  APP_ADMIN_PAGES,
  APP_NAV_ITEMS,
  APP_SEARCH_QUEUE_ITEM,
  AppExtensionsService,
  EXTENSION_SLOTS,
  ExtensionRuleContextService,
  type NavItemDescriptor,
  DescriptorLabelPipe,
  ExtensionOutletComponent,
  ADMIN_PAGES_ROOT,
  APP_REGISTERED_ADMIN_PAGES,
  adminPageForUrl,
  isAdministrationUrl,
  PACKAGED_NAV_ITEMS,
  PACKAGED_SEARCH_QUEUE_ITEM,
} from '@nuxeo/satori-platform/extensions';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';

import { AuthService } from '../auth/auth.service';
import { SessionTimeoutService } from '../auth/session-timeout.service';
import { BrandLogoFallbackDirective } from '../config/brand-logo-fallback.directive';
import { AppNavItem, SETTINGS_DRAWER_ITEMS, navGroup, toAppNavItem } from '../platform-nav-items';
import { AppThemeService } from '../theme/app-theme.service';
import { drawerToOpenForRoute, routeOpenedDrawerShouldClose } from './drawer-route-match';
import {
  ADMIN_WIDTH_QUERIES,
  adminHeaderPage,
  adminUrlIsPageItself,
  adminLayout,
  adminRailAction,
  adminRailOwnership,
  adminWantsRail,
  adminWidthBand,
} from './admin-layout';
import { NavDrawerComponent } from './nav-drawer/nav-drawer.component';
import { PresetBadgeComponent } from './preset-badge/preset-badge.component';
import { profileDisplayName, profileInitials } from './profile-identity';
import { profileTimeZoneLabel } from './profile-time-zone';
import { AiMarkdownPipe } from '../pipes/ai-markdown.pipe';

@Component({
  selector: 'app-shell',
  imports: [
    NgTemplateOutlet,
    RouterOutlet,
    SatPlatformNavModule,
    SatAppHeaderModule,
    SatAvatarModule,
    SatLogoModule,
    MatDialogModule,
    MatButtonModule,
    MatIconModule,
    MatSnackBarModule,
    MatSidenavModule,
    MatTooltipModule,
    NavDrawerComponent,
    AdminPageNavComponent,
    AdminPageSelectComponent,
    PageIntroComponent,
    DescriptorLabelPipe,
    ExtensionOutletComponent,
    PresetBadgeComponent,
    NxsProfileFlyoutComponent,
    SelectionTopbarComponent,
    ViewerHostComponent,
    BrandLogoFallbackDirective,
    FormsModule,
    AiMarkdownPipe,
    TranslatePipe,
  ],
  templateUrl: './app-shell.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './app-shell.component.scss',
})
export class AppShellComponent implements OnDestroy {
  @ViewChild('platformNavigation', { read: ElementRef })
  private platformNavigation?: ElementRef<HTMLElement>;

  @ViewChild('mobileNavigationTrigger', { read: ElementRef })
  private mobileNavigationTrigger?: ElementRef<HTMLButtonElement>;

  @ViewChild('globalSearchContainer')
  private globalSearchContainer?: ElementRef<HTMLElement>;

  private readonly settingsDrawerItem: AppNavItem = {
    id: 'app.navbar.settings',
    labelKey: 'nav.item.settings',
    label: 'Settings',
    path: '/settings',
    icon: 'settings',
    hasDrawer: true,
  };

  private readonly router = inject(Router);
  private readonly opener = inject(DocumentOpener);
  /** The title a page puts in the header in place of the section name, if it does. */
  protected readonly pageHeader = inject(PageHeaderService);
  private readonly platformNavState = inject(SatPlatformNavState);
  readonly platformNavCollapsed = this.platformNavState.collapsed;
  private readonly auth = inject(AuthService);
  private readonly sessionTimeout = inject(SessionTimeoutService);
  private readonly snackBar = inject(MatSnackBar);
  readonly selectionService = inject(SelectionService);
  /**
   * The shell's selection bar, for a page that offers no selection actions of its own. Browse
   * offers them in its header (NXSAT-882), and a Collections page in its header and intro row
   * (`bindPageHeader({ ownsSelection: true })`); either replaces this bar there.
   */
  readonly showSelectionTopbar = computed(
    () =>
      this.selectionService.selectedCount() > 0 &&
      !this.selectionService.pageActions() &&
      // A page that shows the selection itself (Collections) turns this bar off as well.
      !this.pageHeader.ownsSelection(),
  );
  /** What a list of several pages says about the selection, for the selection bar to show. */
  protected readonly selectionMessage = inject(SelectionMessageService);
  private readonly collectionService = inject(CollectionService);
  private readonly searchState = inject(SearchAggregationService);
  private readonly browseContext = inject(BrowseContextService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly appConfig = inject(AppConfigService);
  /** Layer 0 `branding.logo`; `null` keeps the Satori word mark. */
  protected readonly brandLogo = this.appConfig.brandingLogo;
  private readonly translate = inject(TranslateService);
  /**
   * The active language, as a signal.
   *
   * `TranslateService.currentLang` is a plain getter and `instant()` is not reactive, so a
   * `computed()` that reads either would never recompute on a language change. `onLangChange`
   * is the only reactive surface ngx-translate offers for this.
   */
  private readonly currentLang = toSignal(
    this.translate.onLangChange.pipe(map((event) => event.lang)),
    { initialValue: this.translate.getCurrentLang() ?? 'en' },
  );
  readonly aiChat = inject(AiChatService);
  readonly featureFlags = inject(AiFeatureFlagService);
  private readonly appTheme = inject(AppThemeService);
  private readonly users = inject(UserService);

  readonly aiChatOpen = this.aiChat.panelOpen;
  readonly aiChatInput = signal('');

  /**
   * The navigation, resolved from the extension registry.
   *
   * Nothing is filtered here any more. Administration is hidden by the
   * `app.rules.hasAdministrationAccess` rule on its descriptor, which a manifest
   * can see, override or replace — the previous hardcoded `path === '/administration'`
   * test could do none of those.
   */
  private readonly navDescriptors = inject(APP_NAV_ITEMS);
  private readonly searchQueueDescriptor = inject(APP_SEARCH_QUEUE_ITEM);
  protected readonly navGroup = navGroup;
  protected readonly navItems = computed(() => this.navDescriptors().map(toAppNavItem));
  private readonly extensions = inject(AppExtensionsService);
  private readonly extensionRuleContext = inject(ExtensionRuleContextService);
  /**
   * Every section a route can belong to, hidden entries included: a manifest hides an entry from
   * the sidebar, not its route, so a route-opened drawer must still close for it. That is the
   * merged navbar descriptors including the hidden ones (a customer's own `/contracts` entry too),
   * with the packaged entries as a fallback. Opening a drawer keeps using the visible `navItems()`.
   */
  private readonly routeSections = computed(() => {
    this.navDescriptors();
    return [
      ...this.extensions
        .resolveIncludingHidden<NavItemDescriptor>(
          EXTENSION_SLOTS.navbar,
          this.extensionRuleContext.context(),
        )
        .map(toAppNavItem),
      ...this.navItems(),
      ...PACKAGED_NAV_ITEMS.map(toAppNavItem),
    ];
  });

  /**
   * The signed-in person's Nuxeo user record: first and last name, email and company. The
   * session only carries the username, and a failed read leaves the flyout with the username.
   */
  private readonly profileUser = toSignal(
    toObservable(this.auth.username).pipe(
      switchMap((username) =>
        username ? this.users.getUser(username).pipe(catchError(() => of(null))) : of(null),
      ),
    ),
    { initialValue: null },
  );

  readonly displayName = computed(() =>
    profileDisplayName(this.profileUser()?.properties, this.auth.username()),
  );
  readonly profileInitials = computed(() =>
    profileInitials(this.profileUser()?.properties, this.auth.username()),
  );

  readonly profileEmail = computed(() => this.profileUser()?.properties.email?.trim() ?? '');
  readonly profileCompany = computed(() => this.profileUser()?.properties.company?.trim() ?? '');
  /** Nuxeo's user record has no time zone, so this is the browser's. */
  readonly profileTimeZone = computed(() => profileTimeZoneLabel(this.currentLang()));

  /** The Dark theme switch's state: the person's choice, or `null` to follow the system. */
  protected readonly profileDarkTheme = computed(() => {
    const scheme = this.appTheme.colorScheme();
    return scheme === null ? null : scheme === 'dark';
  });

  /**
   * Entries with nothing behind them yet. They say so in the flyout rather than doing nothing
   * quietly. Settings and Sign out are handled in `onProfileItem`.
   */
  protected readonly profileUnavailableItems: readonly NxsProfileItemId[] = [
    'language',
    'about',
    'documentation',
    'help',
    'switch-account',
  ];

  /**
   * Rows left out of the flyout. The Dark theme switch goes where the theme cannot change
   * between light and dark: the `dark`, `kawaii` and `light` palettes are one scheme each.
   */
  protected readonly profileHiddenItems = computed<readonly NxsProfileRowId[]>(() =>
    this.appTheme.supportsColorScheme() ? [] : ['dark-theme'],
  );
  readonly drawerOpen = signal(false);
  readonly activeDrawerItem = signal<AppNavItem | null>(null);
  /**
   * The path of the drawer the ROUTE opened (a deep link, a reload, "Open original location"), or
   * `null` when the user opened, or closed, it. Only a route-opened drawer closes again when the
   * route moves to another nav section (NXSAT-920 item 9).
   */
  private routeOpenedDrawerPath: string | null = null;
  readonly clipboardCount = signal(this.readClipboardCount());
  readonly clipboardBadgeLabel = computed(() => {
    const count = this.clipboardCount();
    return count > 99 ? '99+' : String(count);
  });
  readonly clipboardBadgeCssContent = computed(() => {
    const label = this.clipboardBadgeLabel();
    return this.clipboardCount() > 0 ? `"${label}"` : null;
  });
  readonly favoritesCount = signal(0);
  readonly globalSearchTerm = signal('');
  /**
   * Clear has something to do while there is a keyword, or once a search has run without one: it
   * removes the keywords and the results and returns the page to "not searched yet".
   */
  readonly canClearSearch = computed(
    () => this.globalSearchTerm() !== '' || this.searchState.searchRun(),
  );

  private lastCompletedUrl = this.router.url;
  private readonly currentUrl = signal(this.lastCompletedUrl.split('?')[0]);
  readonly searchExpanded = computed(() => this.currentUrl() === '/search');

  /**
   * The pages of Administration the signed-in user may see, from the `adminPages` slot. One list
   * drives the Administration column, its narrow-screen select and each page's subtitle, so a
   * manifest that hides, reorders or adds a page changes all three.
   */
  protected readonly adminPages = inject(APP_ADMIN_PAGES);
  /** Every registered admin page, so the header can name one whose entry is hidden. */
  private readonly registeredAdminPages = inject(APP_REGISTERED_ADMIN_PAGES);
  /** Whether the page on screen is part of Administration. */
  protected readonly inAdministration = computed(() => isAdministrationUrl(this.currentUrl()));
  /** The Administration page on screen; a user's detail page belongs to Users & Groups. */
  protected readonly currentAdminPage = computed(() =>
    this.inAdministration() ? adminPageForUrl(this.adminPages(), this.currentUrl()) : null,
  );
  /** The page the header names, which is also a page a manifest hid but whose route still opens. */
  protected readonly headerAdminPage = computed(() =>
    this.inAdministration()
      ? adminHeaderPage(this.adminPages(), this.registeredAdminPages(), this.currentUrl())
      : null,
  );
  /** Whether the URL is the header page's own, rather than a page beneath it such as a user's. */
  protected readonly headerOnPageItself = computed(() =>
    adminUrlIsPageItself(this.headerAdminPage(), this.currentUrl()),
  );
  /** The window's width, updated when it crosses one of the guide's Administration band edges. */
  private readonly windowWidth = signal(window.innerWidth);
  /**
   * Whether the main navigation is a rail because the shell collapsed it for Administration
   * (901 to 1100px), rather than by the user's choice. Only a collapse of its own is undone.
   */
  private autoCollapsedForAdmin = false;
  /** Column, compact column or select, for this width and navigation state. */
  protected readonly adminLayout = computed(() =>
    adminLayout({
      inAdministration: this.inAdministration(),
      pageCount: this.adminPages().length,
      band: adminWidthBand(this.windowWidth()),
      navCollapsed: this.platformNavCollapsed(),
    }),
  );
  private searchReturnUrl = '/dashboard';
  private hasKeywordDraft = false;
  private readonly appliedKeyword = computed(
    () => this.searchState.drawerFilters()['ecm_fulltext'] ?? '',
  );
  private readonly syncSearchKeywords = effect(() => {
    const term = this.appliedKeyword();
    this.searchState.keywordSyncVersion();
    untracked(() => {
      this.clearGlobalSearch();
      this.globalSearchTerm.set(term);
    });
  });

  readonly pageTitle = computed(() => {
    const url = this.currentUrl();
    const parts = url.split('/').filter(Boolean);
    // Administration returns BEFORE the descriptor lookup below, so none of these titles ever
    // reached `navText` and all of them stayed English in every locale. The route is guarded by
    // `adminGuard`, so the pseudo-locale audit was redirected away from it and could not see them
    // either — which is how they survived being reported as fixed. Keyed here, at the only place
    // they are produced.
    if (parts[0] === 'administration') {
      // The header says "Administration" on every page of it (design guide, Layout
      // "Administration"); the column or the select shows which page, and a visually hidden h2
      // names it for screen readers.
      this.currentLang();
      return this.translate.instant('admin.page-title.administration');
    }
    // Resolved entries first so a manifest relabel wins, then the packaged list
    // as a fallback. Matching only against `navItems()` — which is filtered —
    // meant hiding an entry by manifest or rule also stripped its page title,
    // and a user who reached the route directly saw the brand name instead of
    // "Trash". Hiding an entry is a navigation decision, not a route decision:
    // the route still exists and is still reachable. That is also why the
    // unfiltered settings list is used here while the drawer uses
    // `visibleSettingsDrawerItems` — the theming flag hides the *link*, and
    // `themingGuard` closes the *route*; neither should blank the title.
    const queue = this.searchQueueDescriptor();
    const candidates = [
      ...this.navItems(),
      ...(queue ? [toAppNavItem(queue)] : []),
      ...PACKAGED_NAV_ITEMS.map(toAppNavItem),
      ...SETTINGS_DRAWER_ITEMS,
      toAppNavItem(PACKAGED_SEARCH_QUEUE_ITEM),
    ];
    const match = candidates.find((item) => url === item.path || url.startsWith(item.path + '/'));
    // Layer 0: the product name on an unmatched route is branding, not a literal.
    return match ? this.navText(match) : this.appConfig.bootstrap().branding.applicationTitle;
  });

  /**
   * The text of a nav entry, preferring its translation key over its literal label.
   *
   * ## Why this exists instead of a pipe
   *
   * The nav descriptor's text reaches the user through three paths, and only one of them is a
   * template binding. This heading is built in TypeScript, so is the clipboard entry's composed
   * accessible name below, and so is the adf-core `DataColumn.title` in the browse feature —
   * that last one is rendered by upstream's own DataTable, where we have no template at all.
   * "Apply the pipe at the render site" has no render site in any of the three.
   *
   * `instant()` is a synchronous read of the already-loaded catalogue, which is correct here
   * because `APP_INITIALIZER` awaits `translate.use(...)` before the shell renders.
   *
   * ## Why it depends on `currentLang`
   *
   * `instant()` is not reactive. Read inside a `computed()` with nothing else changing, the
   * heading would keep the language it was first evaluated in. Touching the language signal
   * makes the dependency explicit, so a language change recomputes the heading rather than
   * leaving one stale string in the middle of a translated page.
   */
  protected navText(item: { readonly label: string; readonly labelKey?: string }): string {
    this.currentLang();
    if (!item.labelKey) return item.label;
    const translated = this.translate.instant(item.labelKey);
    // ngx-translate passes an unresolved key straight through. Rendering `nav.browse` as a
    // page heading would be worse than the English it replaced, so fall back deliberately.
    return translated === item.labelKey ? item.label : translated;
  }

  private storageListener = (e: StorageEvent) => {
    if (e.key === 'nuxeo_clipboard') {
      this.clipboardCount.set(this.readClipboardCount());
    }
  };

  private clipboardChangedListener = () => this.refreshClipboardCount();
  private favoritesChangedListener = () => this.refreshFavoritesCount();

  constructor() {
    this.sessionTimeout.start();

    // The browser tab title is set at application scope by `syncDocumentTitle`, not here: this
    // component only mounts on authenticated routes, so a title written here never reached the
    // sign-in page (NXSAT-722).

    if (!this.platformNavState.collapsed()) {
      this.platformNavState.toggleCollapsed();
    }

    this.router.events
      .pipe(
        filter(
          (e): e is NavigationEnd | NavigationStart =>
            e instanceof NavigationEnd || e instanceof NavigationStart,
        ),
        takeUntilDestroyed(),
      )
      .subscribe((e) => {
        if (e instanceof NavigationStart) {
          // Initial deep-link navigation started before this shell existed. Only future entries
          // have an origin to return to; keep Dashboard as the direct Search link's fallback.
          if (e.url.split('?')[0] === '/search' && !this.searchExpanded()) {
            this.searchReturnUrl = this.lastCompletedUrl;
          }
          return;
        }
        const nextPath = e.urlAfterRedirects.split('?')[0];
        const previousPath = this.currentUrl();
        if (previousPath !== nextPath) {
          this.selectionService.clear();
        }
        this.lastCompletedUrl = e.urlAfterRedirects;
        this.currentUrl.set(nextPath);
        this.refreshClipboardCount();
        if (nextPath !== '/search') {
          this.clearGlobalSearch();
        } else if (previousPath !== '/search' && !this.hasKeywordDraft) {
          this.globalSearchTerm.set(this.searchState.drawerFilters()['ecm_fulltext'] ?? '');
        }
        this.syncDrawerToRoute(nextPath);
      });

    // Administration's width bands. Listening to the band edges, not to every resize, keeps this to
    // a handful of events a session.
    const onBandChange = () => this.windowWidth.set(window.innerWidth);
    const bandQueries = ADMIN_WIDTH_QUERIES.map((query) => window.matchMedia(query));
    for (const query of bandQueries) query.addEventListener('change', onBandChange);
    this.destroyRef.onDestroy(() => {
      for (const query of bandQueries) query.removeEventListener('change', onBandChange);
    });

    // Between 901 and 1100px the main navigation drops to its rail while Administration is open,
    // and comes back when the user leaves or widens the window (guide, 16 Dec 2026).
    let wantedRail = false;
    effect(() => {
      const state = {
        inAdministration: this.inAdministration(),
        band: adminWidthBand(this.windowWidth()),
      };
      const action = adminRailAction({
        ...state,
        navCollapsed: untracked(this.platformNavCollapsed),
        autoCollapsed: this.autoCollapsedForAdmin,
        wantedRail,
      });
      wantedRail = adminWantsRail(state);
      untracked(() => {
        if (action === 'collapse') {
          this.autoCollapsedForAdmin = true;
          this.platformNavState.toggleCollapsed();
        } else if (action === 'restore') {
          this.autoCollapsedForAdmin = false;
          if (this.platformNavState.collapsed()) this.platformNavState.toggleCollapsed();
        }
      });
    });

    // The automatic collapse stops being the shell's as soon as the user expands the navigation
    // (the rail button, the menu button or Escape all go through the same state), so a later
    // collapse of theirs is never undone on widening or leaving.
    effect(() => {
      const navCollapsed = this.platformNavCollapsed();
      untracked(() => {
        this.autoCollapsedForAdmin = adminRailOwnership(this.autoCollapsedForAdmin, navCollapsed);
      });
    });

    window.addEventListener('storage', this.storageListener);
    window.addEventListener('clipboard-changed', this.clipboardChangedListener);
    window.addEventListener('favorites-changed', this.favoritesChangedListener);
    this.refreshFavoritesCount();

    // The subscription above only fires on subsequent navigations, so a deep link or a
    // reload needs the current route applied once here.
    this.syncDrawerToRoute(this.router.url.split('?')[0]);

    // The vendor navigation draws its title as a fixed literal ("Content Innovation Cloud"). The
    // product name is Layer 0 branding (`applicationTitle`, "Hyland Nuxeo" by default), so write it
    // into that heading after each render. The heading has no binding of its own to overwrite it.
    afterRenderEffect(() => {
      const title = this.appConfig.bootstrap().branding.applicationTitle;
      const heading = this.platformNavigation?.nativeElement.querySelector(
        'h2.sat-platform-nav-title',
      );
      if (heading && heading.textContent !== title) heading.textContent = title;
    });

    effect(() => {
      this.searchQueueDescriptor();
      untracked(() => {
        if (this.router.parseUrl(this.router.url).queryParams['searchQueue'] === 'true') {
          this.syncDrawerToRoute(this.currentUrl());
        }
      });
    });
  }

  ngOnDestroy(): void {
    this.sessionTimeout.stop();
    window.removeEventListener('storage', this.storageListener);
    window.removeEventListener('clipboard-changed', this.clipboardChangedListener);
    window.removeEventListener('favorites-changed', this.favoritesChangedListener);
  }

  private readClipboardCount(): number {
    return readClipboardDocs().length;
  }

  clipboardNavAriaLabel(item: AppNavItem): string | null {
    if (item.path !== '/clipboard' || this.clipboardCount() <= 0) {
      return null;
    }
    const count = this.clipboardCount();
    // The catalogue's established two-key pluralisation, as used by every `common.count.*` pair.
    //
    // This maps `1` to the singular and EVERY other count to the plural. That is not the same
    // thing as "these locales have two plural forms", which an earlier version of this comment
    // claimed. Measured with `Intl.PluralRules`:
    //
    //   en -> one, other          (0 -> other)
    //   de -> one, other          (0 -> other)
    //   fr -> one, many, other    (0 -> ONE, 1_000_000 -> many)
    //
    // So French has three categories and treats zero as singular. This call site is unaffected on
    // both counts: it returns `null` above when the count is not positive, so zero never reaches a
    // key, and a clipboard cannot hold a million items. The narrowing is what makes two keys
    // correct HERE, not a property of the languages.
    //
    // `docs/i18n-status.md` records the ICU decision and the same measurement, including the
    // `common.count.*` pairs where the zero case is NOT narrowed away and French is therefore
    // wrong today.
    const key = count === 1 ? 'nav.clipboard.aria-label-one' : 'nav.clipboard.aria-label-many';
    return this.translate.instant(key, { name: this.navText(item), count });
  }

  isActive(path: string): boolean {
    const activeDrawer = this.activeDrawerItem();
    if (activeDrawer && this.drawerOpen()) {
      return activeDrawer.path === path;
    }
    const url = this.router.url.split('?')[0];
    return url === path || url.startsWith(path + '/');
  }

  onNavClick(item: AppNavItem, event: Event): void {
    this.routeOpenedDrawerPath = null;
    this.refreshClipboardCount();
    this.clearGlobalSearch();
    // Choosing a destination collapses the navigation, as below; that collapse is the app's own
    // rule, so leaving Administration this way must not hand back an expanded navigation.
    this.autoCollapsedForAdmin = false;

    if (!this.platformNavState.collapsed()) {
      this.platformNavState.toggleCollapsed();
    }

    // Search owns its filters in the workspace. Its drawer is reserved for the optional queue.
    if (item.path === '/search') {
      event.preventDefault();
      this.globalSearchTerm.set(this.searchState.drawerFilters()['ecm_fulltext'] ?? '');
      this.drawerOpen.set(false);
      this.activeDrawerItem.set(null);
      void this.router.navigateByUrl(this.searchWorkspaceUrl());
      return;
    }

    // Administration has no drawer: its pages are in the column beside the page. It opens on the
    // first page this user may see, so a manifest that hides or reorders pages moves the landing
    // page with them. The route guards still decide what opens.
    // Only the packaged destination lands on the first page; a manifest that points the entry
    // elsewhere is honoured below like any other entry.
    if (item.id === 'app.navbar.administration' && item.path === ADMIN_PAGES_ROOT) {
      event.preventDefault();
      this.drawerOpen.set(false);
      this.activeDrawerItem.set(null);
      void this.router.navigateByUrl(this.adminPages()[0]?.path ?? item.path);
      return;
    }

    if (item.hasDrawer) {
      event.preventDefault();
      event.stopPropagation();

      if (this.activeDrawerItem()?.path === item.path && this.drawerOpen()) {
        this.drawerOpen.set(false);
        this.activeDrawerItem.set(null);
      } else {
        this.activeDrawerItem.set(item);
        this.drawerOpen.set(true);
        if (item.path === '/personal-space') {
          void this.router.navigateByUrl('/personal-space');
        } else if (item.path === '/browse') {
          this.navigateToBrowse();
        }
      }
    } else {
      this.drawerOpen.set(false);
      this.activeDrawerItem.set(null);
      void this.router.navigateByUrl(item.path);
    }
  }

  onDrawerItemSelected(path: string): void {
    // Selecting an item in the drawer makes it the person's (Tasks stays open for the task's page).
    this.routeOpenedDrawerPath = null;
    this.clearGlobalSearch();
    const base = path.split('?')[0];
    if (base === '/browse' || base.startsWith('/browse/')) {
      this.browseContext.setFromRouterUrl(path);
    }
    const keepTasksDrawer = /^\/tasks\/[^/]+$/.test(base);
    if (!keepTasksDrawer) {
      this.drawerOpen.set(false);
      this.activeDrawerItem.set(null);
    }
    void this.router.navigateByUrl(path);
  }

  /**
   * Open the drawer belonging to the route being shown, if it has one and none is open.
   *
   * Driven from the route rather than from the nav click, so a deep link and a browser
   * back both arrive with the tree already open — which is how the section is meant to
   * look, and previously only happened if the user clicked the nav item themselves.
   *
   * It never replaces a drawer that is already open (see `drawerToOpenForRoute`): following a
   * document's breadcrumb into Browse from Favorites, Clipboard or any other drawer used to swap
   * that drawer for the Browse tree.
   */
  private syncDrawerToRoute(currentPath: string): void {
    if (this.router.parseUrl(this.router.url).queryParams['searchQueue'] === 'true') {
      this.routeOpenedDrawerPath = null;
      const searchItem = this.searchQueueDescriptor();
      this.activeDrawerItem.set(searchItem ? toAppNavItem(searchItem) : null);
      this.drawerOpen.set(searchItem !== null);
      return;
    }
    // Administration has its own column instead of a drawer, so a drawer is closed however the user
    // arrives: the nav, Back or Forward, a deep link or a reload. Only closing it in the nav click
    // left Browse open beside the column after Back.
    if (currentPath === '/search' || isAdministrationUrl(currentPath)) {
      this.activeDrawerItem.set(null);
      this.drawerOpen.set(false);
      return;
    }
    if (
      this.drawerOpen() &&
      routeOpenedDrawerShouldClose(this.routeSections(), currentPath, this.routeOpenedDrawerPath)
    ) {
      this.drawerOpen.set(false);
      this.activeDrawerItem.set(null);
    }
    const drawer = drawerToOpenForRoute(
      this.navItems(),
      currentPath,
      this.activeDrawerItem(),
      this.drawerOpen(),
    );
    if (drawer) {
      this.activeDrawerItem.set(drawer);
      this.drawerOpen.set(true);
      this.routeOpenedDrawerPath = drawer.path;
    }

    // Navigating away deliberately does not close it: the drawer is the list or tree the user
    // is working in, and opening a document from it would otherwise dismiss it.
  }

  /**
   * Opens the settings drawer. It only opens: the profile flyout's Settings entry is an action
   * to go to settings, so choosing it while settings is already showing keeps it showing instead
   * of closing it, as the old sidebar button's toggle did.
   */
  openSettingsDrawer(): void {
    this.routeOpenedDrawerPath = null;
    if (!this.platformNavState.collapsed()) {
      this.platformNavState.toggleCollapsed();
    }

    this.activeDrawerItem.set(this.settingsDrawerItem);
    this.drawerOpen.set(true);
  }

  onNavigateKeepDrawer(path: string): void {
    // Choosing something in the drawer makes it the person's: it stays whatever the route does
    // next, as before NXSAT-920 (a favorite collection, a folder, a document).
    this.routeOpenedDrawerPath = null;
    this.clearGlobalSearch();
    const base = path.split('?')[0];
    if (base === '/browse' || base.startsWith('/browse/')) {
      this.browseContext.setFromRouterUrl(path);
    }
    void this.router.navigateByUrl(path, { onSameUrlNavigation: 'reload' });
  }

  onDrawerClose(): void {
    this.routeOpenedDrawerPath = null;
    this.drawerOpen.set(false);
    this.activeDrawerItem.set(null);
    this.refreshClipboardCount();
  }

  /**
   * Typing only records the draft. Searching is explicit, on Enter or the Search button: the
   * type-ahead that queried `Search.SuggestersLauncher` on every keystroke was removed, because a
   * request per keystroke is a cost the explicit search does not need.
   */
  onGlobalSearchInput(value: string): void {
    this.hasKeywordDraft = true;
    this.globalSearchTerm.set(value);
  }

  onGlobalSearchActivate(): void {
    this.openSearchWorkspace();
  }

  private openSearchWorkspace(): void {
    if (!this.searchExpanded()) {
      if (!this.hasKeywordDraft) this.globalSearchTerm.set(this.appliedKeyword());
      this.searchReturnUrl = this.lastCompletedUrl;
      this.drawerOpen.set(false);
      this.activeDrawerItem.set(null);
      void this.router.navigateByUrl(this.searchWorkspaceUrl());
    }
  }

  private searchWorkspaceUrl(): string {
    // Returning from the queue must carry the applied scope into the page's URL hydration.
    return this.searchState.drawerFilters()['filesOnly'] === 'true'
      ? '/search?quickFilters=noFolder'
      : '/search';
  }

  submitGlobalSearch(): void {
    this.openSearchWorkspace();
    this.searchState.keywordRequest.set({ term: this.globalSearchTerm().trim() });
  }

  onGlobalSearchKeydown(event: Event): void {
    if (!(event instanceof KeyboardEvent) || event.isComposing) return;
    if (event.key === 'Enter') this.submitGlobalSearch();
    else if (event.key === 'Escape') this.onSearchEscape(event);
  }

  /**
   * Clear, as in the prototype: the keywords and the results go, the filters stay, and the page
   * shows its "not searched yet" state until the user searches again.
   */
  clearSearchKeywords(): void {
    this.hasKeywordDraft = true;
    this.globalSearchTerm.set('');
    this.openSearchWorkspace();
    this.searchState.keywordRequest.set({ term: '', clear: true });
  }

  closeSearch(): void {
    this.searchState.keywordRequest.set(null);
    this.clearGlobalSearch();
    // As in the prototype (`closeSearch(true); searchInput.blur()`): closing leaves the field, so no
    // caret keeps blinking in an input that has just collapsed. The Close button itself disappears
    // with the expanded layout, so focus returns to the document rather than to a removed control.
    this.globalSearchContainer?.nativeElement
      .querySelector<HTMLInputElement>('#global-header-search-input')
      ?.blur();
    if (this.searchExpanded()) void this.router.navigateByUrl(this.searchReturnUrl);
  }

  private clearGlobalSearch(): void {
    this.hasKeywordDraft = false;
    this.globalSearchTerm.set('');
  }

  refreshClipboardCount(): void {
    this.clipboardCount.set(this.readClipboardCount());
  }

  refreshFavoritesCount(): void {
    const user = this.auth.username();
    if (!user) return;
    this.collectionService.getFavorites(user, 1).subscribe({
      next: (res) => this.favoritesCount.set(res.totalSize ?? res.entries?.length ?? 0),
      error: () => this.favoritesCount.set(0),
    });
  }

  togglePlatformNav(): void {
    this.platformNavState.toggleCollapsed();
  }

  protected readonly profileFlyoutId = NXS_PROFILE_FLYOUT_ID;

  /**
   * What a flyout registered under that ID is given. Handlers rather than output bindings, because
   * `lib-extension-outlet` sets inputs only.
   */
  protected readonly profileFlyoutInputs = computed(() => ({
    initials: this.profileInitials(),
    name: this.displayName(),
    company: this.profileCompany(),
    email: this.profileEmail(),
    timeZone: this.profileTimeZone(),
    darkTheme: this.profileDarkTheme(),
    hiddenItems: this.profileHiddenItems(),
    unavailableItems: this.profileUnavailableItems,
    selectHandler: (id: NxsProfileItemId): void => this.onProfileItem(id),
    darkThemeHandler: (dark: boolean): void => this.onProfileDarkTheme(dark),
  }));

  protected onProfileDarkTheme(dark: boolean | null): void {
    this.appTheme.setColorScheme(dark === null ? null : dark ? 'dark' : 'light');
  }

  protected onProfileItem(id: NxsProfileItemId): void {
    if (id === 'settings') this.openSettingsDrawer();
    else if (id === 'sign-out') this.signOut();
  }

  closePlatformNavigation(event: Event): void {
    if (event.defaultPrevented || this.platformNavCollapsed()) return;
    if (event instanceof KeyboardEvent && event.isComposing) return;
    event.preventDefault();
    this.platformNavState.toggleCollapsed();
    const trigger = window.matchMedia('(max-width: 675px)').matches
      ? this.mobileNavigationTrigger?.nativeElement
      : this.platformNavigation?.nativeElement.querySelector<HTMLButtonElement>(
          '#sat-platform-nav-title-icon',
        );
    trigger?.focus();
  }

  /**
   * Escape in the search field: an open navigation closes first; then, as in the prototype, typed
   * keywords are cleared, and only an empty field closes the search.
   */
  onSearchEscape(event: Event): void {
    if (!this.platformNavCollapsed()) {
      this.closePlatformNavigation(event);
      return;
    }
    if (this.searchExpanded() && this.globalSearchTerm() !== '') {
      event.preventDefault();
      this.clearSearchKeywords();
      return;
    }
    this.closeSearch();
  }

  signOut(): void {
    this.drawerOpen.set(false);
    this.activeDrawerItem.set(null);
    this.auth.logout();
    void this.router.navigateByUrl('/login');
  }

  toggleAiChat(): void {
    this.aiChat.togglePanel();
    const url = this.router.url;
    const docMatch = url.match(/\/doc\/([a-f0-9-]+)/i);
    this.aiChat.setContext({
      docId: docMatch?.[1],
      page: url,
    });
  }

  sendAiMessage(): void {
    const msg = this.aiChatInput().trim();
    if (!msg) return;
    this.aiChat.send(msg);
    this.aiChatInput.set('');
  }

  /**
   * Send one of the empty-state suggestions, in the user's language.
   *
   * The template used to set `aiChatInput` to the English sentence and call `sendAiMessage()`,
   * so the button's visible label was translated but the message sent — and echoed back as the
   * user's own turn — was always English. Resolving the key here keeps the two the same string.
   */
  sendAiSuggestion(key: string): void {
    this.aiChatInput.set(this.translate.instant(key));
    this.sendAiMessage();
  }

  clearAiChat(): void {
    this.aiChat.clear();
  }

  openAiSource(uid: string, type?: string, path?: string): void {
    this.aiChatOpen.set(false);
    // A collection, a folder, a file in the full-screen viewer, or the document's page.
    this.opener.open({ uid, type, path });
  }

  docTypeIcon(type: string): string {
    return docTypeIcon(type);
  }

  /** Open browse at the folder being viewed, or else the one browse last showed. */
  private navigateToBrowse(): void {
    const url = this.router.url;
    const nuxeoPath = isBrowseRouterUrl(url)
      ? parseBrowseNuxeoPathFromRouterUrl(url)
      : this.browseContext.contextPath();
    this.browseContext.setFromNuxeoPath(nuxeoPath);
    void this.router.navigateByUrl(toBrowseRouterUrl(nuxeoPath));
  }
}
