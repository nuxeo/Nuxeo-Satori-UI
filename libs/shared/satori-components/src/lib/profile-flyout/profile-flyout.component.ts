import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  model,
  output,
  effect,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { nxsInitials, nxsVisibleText } from '../visible-text';

/** The ID the host renders the profile flyout under, through `lib-extension-outlet`. */
export const NXS_PROFILE_FLYOUT_ID = 'nxs.components.profileFlyout';

/** The entries of the profile menu below the theme switch, in display order. */
export type NxsProfileItemId =
  'settings' | 'language' | 'about' | 'documentation' | 'help' | 'switch-account' | 'sign-out';

/**
 * Every row a host can leave out, by ID: the menu entries above, the identity lines, the detail rows,
 * the copy button and the Dark theme switch. A row that is not listed is shown when it has a value.
 */
export type NxsProfileRowId =
  | NxsProfileItemId
  | 'title'
  | 'department'
  | 'company'
  | 'email'
  | 'copy-email'
  | 'time-zone'
  | 'location'
  | 'dark-theme';

/** What copying the email address came to. */
export type NxsProfileCopyResult = 'copied' | 'unavailable';

/** The message under the menu: a catalogue key, and the key of the item it names, if any. */
interface ProfileStatus {
  readonly key: string;
  readonly nameKey?: string;
}

let nextPanelId = 0;

/**
 * The account button at the end of the header and the flyout it opens: the person's avatar, name,
 * email and time zone, a Dark theme switch and the account menu (Settings, Language, About,
 * Documentation, Help, Switch account, Sign out). Follows the Nuxeo design guide's profile flyover.
 *
 * Presentational and self-contained: settings come in as inputs and results go out as events, so it
 * does not know which page uses it. It changes nothing itself. The Dark theme switch reports
 * `darkThemeChange`; a menu entry the host handles reports `itemSelected` and closes the flyout; an
 * entry the host lists in `unavailableItems` shows a message in the flyout instead and leaves it open.
 *
 * Opening moves focus into the flyout. The avatar again, the dimmed area behind it or Escape closes
 * it and returns focus to the avatar. Up and Down move through the controls and wrap; Tab stays
 * inside while it is open.
 */
@Component({
  selector: 'nxs-profile-flyout',
  standalone: true,
  templateUrl: './profile-flyout.component.html',
  styleUrl: './profile-flyout.component.scss',
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'nxs-profile-flyout',
    '(keydown.escape)': 'onHostEscape($event)',
    '(document:keydown.escape)': 'onEscape()',
  },
})
export class NxsProfileFlyoutComponent {
  /** The person's initials, upper-cased and cut to two: shown on the avatar button and in the flyout. */
  readonly initials = input.required<string>();
  /** The person's display name, already translated or as stored. */
  readonly name = input.required<string>();
  /** Their job title. The line is left out when blank. */
  readonly title = input('');
  /** Their department. The line is left out when blank. */
  readonly department = input('');
  /** Their company or organisation. The line is left out when blank. */
  readonly company = input('');
  /** Their email address. With it the flyout offers a mailto link and the copy button; without, neither. */
  readonly email = input('');
  /** Their time zone, as it should read, for example "UTC -8:00 Pacific Time". Left out when blank. */
  readonly timeZone = input('');
  /** Where they are, as it should read. Left out when blank. */
  readonly location = input('');
  /**
   * Whether the dark theme is on. `null` (the default) means no choice has been made, so the switch
   * follows the system colour scheme. Two-way: choosing sets it, and `darkThemeChange` reports it.
   */
  readonly darkTheme = model<boolean | null>(null);
  /** Whether the flyout is open. Two-way. */
  readonly open = model(false);
  /**
   * Rows to leave out, by ID: identity lines (`title`, `department`, `company`), detail rows
   * (`email`, `copy-email`, `time-zone`, `location`), the `dark-theme` switch and any menu entry.
   * A section whose rows are all gone disappears with its divider.
   */
  readonly hiddenItems = input<readonly NxsProfileRowId[]>([]);
  /**
   * Entries that are not available yet. Choosing one shows "<name> is not available yet." in the
   * flyout, which stays open, and `itemSelected` does not fire.
   */
  readonly unavailableItems = input<readonly NxsProfileItemId[]>([]);

  /**
   * Called with the entry chosen, as well as `itemSelected` firing. `lib-extension-outlet` sets inputs only
   * and cannot bind an output, so a host that renders the flyout through its ID passes this instead.
   */
  readonly selectHandler = input<((id: NxsProfileItemId) => void) | null>(null);
  /** Called with the choice when the Dark theme switch is used, for the same reason as `selectHandler`. */
  readonly darkThemeHandler = input<((dark: boolean) => void) | null>(null);

  /** A menu entry the host handles was chosen. The flyout closes after it. */
  readonly itemSelected = output<NxsProfileItemId>();
  /** The email address was copied, or the browser would not allow it. */
  readonly copyResult = output<NxsProfileCopyResult>();

  protected readonly panelId = `nxs-profile-flyout-panel-${(nextPanelId += 1)}`;
  protected readonly status = signal<ProfileStatus | null>(null);

  private readonly injector = inject(Injector);
  private readonly hostElement = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly trigger = viewChild<ElementRef<HTMLButtonElement>>('trigger');
  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');
  private readonly systemDark = signal(false);
  /**
   * Where the panel starts, from the avatar's own bottom edge, because the header can sit lower than
   * its usual place (the selection bar moves it down 48px). `null` falls back to the stylesheet.
   */
  protected readonly panelTop = signal<number | null>(null);
  protected readonly panelMaxHeight = computed(() => {
    const top = this.panelTop();
    return top === null ? null : `calc(100vh - ${top}px - 12px)`;
  });

  protected readonly shownInitials = computed(() =>
    // Cut again after upper-casing, which can lengthen a letter ("ﬁ" becomes "FI"): two characters at most.
    nxsInitials(nxsInitials(this.initials(), 2), 2),
  );

  /** The theme the switch shows: the choice, or the system's until one is made. */
  protected readonly isDark = computed(() => this.darkTheme() ?? this.systemDark());

  /** What the `open` model was last seen as, so a host-driven change gets the same focus handling. */
  private wasOpen = false;

  constructor() {
    // Opening and closing go through the `open` model, so a host that binds `[open]` or sets it gets
    // the same behaviour as the avatar: focus moves into the flyout, and returns to the avatar after.
    effect(() => {
      const isOpen = this.open();
      if (isOpen === this.wasOpen) return;
      this.wasOpen = isOpen;
      untracked(() => {
        if (isOpen) {
          this.status.set(null);
          const bottom = this.trigger()?.nativeElement.getBoundingClientRect().bottom ?? 0;
          this.panelTop.set(bottom > 0 ? bottom + 8 : null);
          afterNextRender(() => this.panel()?.nativeElement.focus(), { injector: this.injector });
        } else if (this.ownsFocus()) {
          // Only when focus is still ours (or nowhere): a dialog that opened over the flyout, such as the
          // idle-session warning, keeps the focus it took.
          this.trigger()?.nativeElement.focus();
        }
      });
    });
    const query =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: dark)')
        : null;
    if (query) {
      this.systemDark.set(query.matches);
      const onChange = (event: MediaQueryListEvent): void => this.systemDark.set(event.matches);
      query.addEventListener('change', onChange);
      inject(DestroyRef).onDestroy(() => query.removeEventListener('change', onChange));
    }
  }

  protected toggle(): void {
    if (this.open()) {
      this.close();
    } else {
      this.openFlyout();
    }
  }

  protected close(): void {
    this.open.set(false);
  }

  /**
   * Escape from inside the flyout is consumed here, before it reaches an ancestor that dismisses on
   * Escape (the shell's expanded navigation would otherwise collapse as well).
   */
  protected onHostEscape(event: Event): void {
    if (!this.open()) return;
    event.preventDefault();
    event.stopPropagation();
    this.close();
  }

  /**
   * Escape with focus on the page itself rather than inside the flyout. It does nothing while another
   * modal owns focus: closing the flyout beneath it would leave the dialog open and move focus behind it.
   */
  protected onEscape(): void {
    if (this.ownsFocus()) this.close();
  }

  /** Focus is inside the flyout, or on no control at all (the page body). */
  private ownsFocus(): boolean {
    const active = document.activeElement;
    return !active || active === document.body || this.hostElement.nativeElement.contains(active);
  }

  protected visible(id: NxsProfileRowId): boolean {
    return !this.hiddenItems().includes(id);
  }

  /** The detail rows that have a value and are not hidden. */
  protected readonly hasDetails = computed(
    () =>
      (!!this.email() && this.visible('email')) ||
      (!!this.timeZone() && this.visible('time-zone')) ||
      (!!this.location() && this.visible('location')),
  );

  /** Settings through Help: the first group of entries under the theme switch. */
  protected readonly hasMainEntries = computed(() =>
    (['settings', 'language', 'about', 'documentation', 'help'] as const).some((id) =>
      this.visible(id),
    ),
  );

  /** Switch account and Sign out: the last group. */
  protected readonly hasAccountEntries = computed(
    () => this.visible('switch-account') || this.visible('sign-out'),
  );

  protected readonly hasMenu = computed(
    () => this.visible('dark-theme') || this.hasMainEntries() || this.hasAccountEntries(),
  );

  protected toggleTheme(): void {
    const dark = !this.isDark();
    this.darkTheme.set(dark);
    this.darkThemeHandler()?.(dark);
    this.status.set({
      key: dark
        ? 'satori-components.profile-flyout.dark-theme-on'
        : 'satori-components.profile-flyout.light-theme-on',
    });
  }

  protected async copyEmail(): Promise<void> {
    const email = nxsVisibleText(this.email());
    if (!email) return;
    try {
      await navigator.clipboard.writeText(email);
      this.status.set({ key: 'satori-components.profile-flyout.email-copied' });
      this.copyResult.emit('copied');
    } catch {
      // Clipboard access can be blocked (insecure context, some embedded views); the flyout still works.
      this.status.set({ key: 'satori-components.profile-flyout.copy-unavailable' });
      this.copyResult.emit('unavailable');
    }
  }

  protected chooseItem(id: NxsProfileItemId): void {
    if (this.unavailableItems().includes(id)) {
      this.status.set({
        key: 'satori-components.profile-flyout.item-unavailable',
        nameKey: `satori-components.profile-flyout.item.${id}`,
      });
      return;
    }
    this.itemSelected.emit(id);
    this.selectHandler()?.(id);
    this.close();
  }

  protected onPanelKeydown(event: KeyboardEvent): void {
    const panel = this.panel()?.nativeElement;
    if (!panel) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const controls = Array.from(
        panel.querySelectorAll<HTMLElement>('.nxs-profile-flyout__item, .nxs-profile-flyout__copy'),
      );
      if (controls.length === 0) return;
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const at = controls.indexOf(document.activeElement as HTMLElement);
      const next = at === -1 ? (step === 1 ? 0 : controls.length - 1) : at + step;
      controls[(next + controls.length) % controls.length].focus();
    } else if (event.key === 'Tab') {
      const focusable = Array.from(panel.querySelectorAll<HTMLElement>('a[href], button'));
      if (focusable.length === 0) {
        // Nothing to move to, so Tab stays on the panel rather than reaching the page behind the scrim.
        event.preventDefault();
        panel.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === panel)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    }
  }

  private openFlyout(): void {
    this.open.set(true);
  }
}
