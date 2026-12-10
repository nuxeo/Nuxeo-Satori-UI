import {
  ChangeDetectionStrategy,
  Component,
  provideZonelessChangeDetection,
  signal,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  NxsProfileFlyoutComponent,
  type NxsProfileCopyResult,
  type NxsProfileItemId,
  type NxsProfileRowId,
} from './profile-flyout.component';

@Component({
  standalone: true,
  imports: [NxsProfileFlyoutComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <nxs-profile-flyout
      [initials]="initials()"
      [name]="name()"
      [title]="title()"
      [department]="department()"
      [company]="company()"
      [email]="email()"
      [timeZone]="timeZone()"
      [location]="location()"
      [(darkTheme)]="darkTheme"
      [(open)]="open"
      [hiddenItems]="hiddenItems()"
      [unavailableItems]="unavailableItems()"
      (itemSelected)="chosen.push($event)"
      (copyResult)="copied.push($event)"
      [selectHandler]="handleSelect"
      [darkThemeHandler]="handleDark"
    />
  `,
})
class HostComponent {
  readonly initials = signal('nu');
  readonly name = signal('Nora Updike');
  readonly title = signal('Records manager');
  readonly department = signal('Legal');
  readonly company = signal('');
  readonly email = signal('nora.updike@example.com');
  readonly timeZone = signal('UTC -8:00 Pacific Time');
  readonly location = signal('Phoenix, Arizona, USA');
  readonly darkTheme = signal<boolean | null>(null);
  readonly open = signal(false);
  readonly hiddenItems = signal<readonly NxsProfileRowId[]>([]);
  readonly unavailableItems = signal<readonly NxsProfileItemId[]>([]);
  readonly chosen: NxsProfileItemId[] = [];
  readonly copied: NxsProfileCopyResult[] = [];
  readonly handled: NxsProfileItemId[] = [];
  readonly darkChoices: boolean[] = [];
  readonly handleSelect = (id: NxsProfileItemId): void => {
    this.handled.push(id);
  };
  readonly handleDark = (dark: boolean): void => {
    this.darkChoices.push(dark);
  };
}

/** Arrow-key order: the copy button comes first in the document, then the menu. */
const ORDER = [
  'copy',
  'theme',
  'settings',
  'language',
  'about',
  'documentation',
  'help',
  'switch-account',
  'sign-out',
];

describe('NxsProfileFlyoutComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const trigger = (): HTMLButtonElement =>
    el().querySelector('.nxs-profile-flyout__trigger') as HTMLButtonElement;
  const panel = (): HTMLElement | null => el().querySelector('.nxs-profile-flyout__panel');
  const note = (): string =>
    el().querySelector('.nxs-profile-flyout__note')?.textContent?.trim() ?? '';
  const theme = (): HTMLButtonElement =>
    el().querySelector('.nxs-profile-flyout__theme') as HTMLButtonElement;
  const item = (id: string): HTMLButtonElement | null =>
    el().querySelector(`[data-item-id="${id}"]`);
  const copyButton = (): HTMLButtonElement | null =>
    el().querySelector('.nxs-profile-flyout__copy');
  const control = (name: string): HTMLElement =>
    name === 'copy'
      ? (copyButton() as HTMLElement)
      : name === 'theme'
        ? theme()
        : (item(name) as HTMLElement);

  async function render(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
  }

  async function create(): Promise<void> {
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    await render();
  }

  /** Lets the clipboard promise settle, then renders what it changed. */
  async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await render();
  }

  async function open(): Promise<void> {
    trigger().click();
    await render();
  }

  function press(target: HTMLElement, key: string, init: KeyboardEventInit = {}): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
  }

  function stubClipboard(writeText: ((text: string) => Promise<void>) | undefined): void {
    Object.defineProperty(navigator, 'clipboard', {
      value: writeText ? { writeText } : undefined,
      configurable: true,
    });
  }

  function stubSystemDark(dark: boolean): void {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: dark && query.includes('dark'),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  describe('the account button', () => {
    beforeEach(create);

    it('names the button with the initials it shows, so the visible text is in the name', () => {
      expect(trigger().textContent?.trim()).toBe('NU');
      expect(trigger().getAttribute('aria-label')).toBe('NU Your profile');
      expect(trigger().getAttribute('aria-haspopup')).toBe('dialog');
      expect(trigger().getAttribute('aria-expanded')).toBe('false');
      expect(panel()).toBeNull();
    });

    it('opens a dialog labelled "Your profile" and moves focus into it', async () => {
      await open();
      expect(trigger().getAttribute('aria-expanded')).toBe('true');
      expect(panel()?.getAttribute('role')).toBe('dialog');
      expect(panel()?.getAttribute('aria-label')).toBe('Your profile');
      expect(trigger().getAttribute('aria-controls')).toBe(panel()?.id);
      expect(document.activeElement).toBe(panel());
    });

    it('shows the avatar, name, title, department, email, time zone and location', async () => {
      await open();
      const text = panel()?.textContent ?? '';
      for (const expected of [
        'NU',
        'Nora Updike',
        'Records manager',
        'Legal',
        'nora.updike@example.com',
        'UTC -8:00 Pacific Time',
        'Phoenix, Arizona, USA',
      ]) {
        expect(text).toContain(expected);
      }
      expect(el().querySelector('.nxs-profile-flyout__email')?.getAttribute('href')).toBe(
        'mailto:nora.updike@example.com',
      );
    });

    it('leaves out every line the host gave no value for', async () => {
      for (const field of [host.title, host.department, host.timeZone, host.location]) {
        field.set('');
      }
      host.email.set('');
      await open();
      expect(el().querySelector('.nxs-profile-flyout__role')).toBeNull();
      expect(el().querySelector('.nxs-profile-flyout__details')).toBeNull();
      expect(copyButton()).toBeNull();
    });

    it('lists the menu in order, with dividers between the three groups', async () => {
      await open();
      const labels = [...el().querySelectorAll('.nxs-profile-flyout__menu [role^="menuitem"]')].map(
        (node) => node.textContent?.trim(),
      );
      expect(labels).toEqual([
        'Dark theme',
        'Settings',
        'Language',
        'About',
        'Documentation',
        'Help',
        'Switch account',
        'Sign out',
      ]);
      expect(el().querySelectorAll('.nxs-profile-flyout__divider')).toHaveLength(2);
      expect(item('switch-account')?.querySelector('.nxs-profile-flyout__chevron')).not.toBeNull();
    });
  });

  describe('closing', () => {
    beforeEach(async () => {
      await create();
      await open();
    });

    it('closes from the button, with focus back on it', async () => {
      trigger().click();
      await render();
      expect(panel()).toBeNull();
      expect(document.activeElement).toBe(trigger());
      expect(host.open()).toBe(false);
    });

    it('closes from the dimmed area behind it', async () => {
      (el().querySelector('.nxs-profile-flyout__scrim') as HTMLElement).click();
      await render();
      expect(panel()).toBeNull();
      expect(document.activeElement).toBe(trigger());
    });

    it('closes on Escape', async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await render();
      expect(panel()).toBeNull();
      expect(document.activeElement).toBe(trigger());
    });

    it('ignores Escape while closed, rather than stealing focus', async () => {
      trigger().click();
      await render();
      trigger().blur();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await render();
      expect(document.activeElement).not.toBe(trigger());
    });
  });

  describe('keyboard', () => {
    beforeEach(async () => {
      await create();
      await open();
    });

    it('moves down through every control in order and wraps from the last to the first', () => {
      const seen = ['copy'];
      control('copy').focus();
      for (let step = 1; step < ORDER.length; step += 1) {
        press(document.activeElement as HTMLElement, 'ArrowDown');
        seen.push(ORDER.find((name) => control(name) === document.activeElement) ?? 'unknown');
      }
      expect(seen).toEqual(ORDER);
      press(document.activeElement as HTMLElement, 'ArrowDown');
      expect(document.activeElement).toBe(control('copy'));
    });

    it('moves up, wrapping from the first to the last', () => {
      control('copy').focus();
      const event = press(control('copy'), 'ArrowUp');
      expect(event.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(control('sign-out'));
    });

    it('starts at the first control from the dialog itself going down, and the last going up', () => {
      panel()?.focus();
      press(panel() as HTMLElement, 'ArrowDown');
      expect(document.activeElement).toBe(control('copy'));
      panel()?.focus();
      press(panel() as HTMLElement, 'ArrowUp');
      expect(document.activeElement).toBe(control('sign-out'));
    });

    it('keeps Tab inside: forward from the last control goes to the first', () => {
      const close = el().querySelector('.nxs-profile-flyout__close') as HTMLButtonElement;
      close.focus();
      const event = press(close, 'Tab');
      expect(event.defaultPrevented).toBe(true);
      const first = el().querySelector(
        '.nxs-profile-flyout__panel a[href], .nxs-profile-flyout__panel button',
      );
      expect(document.activeElement).toBe(first);
    });

    it('keeps Shift+Tab inside: back from the dialog goes to the last control, the close button', () => {
      panel()?.focus();
      const event = press(panel() as HTMLElement, 'Tab', { shiftKey: true });
      expect(event.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(el().querySelector('.nxs-profile-flyout__close'));
    });

    it('lets Tab move on from Sign out to the close button', () => {
      control('sign-out').focus();
      expect(press(control('sign-out'), 'Tab').defaultPrevented).toBe(false);
    });

    it('lets Tab move normally between the first and last control', () => {
      control('settings').focus();
      const event = press(control('settings'), 'Tab');
      expect(event.defaultPrevented).toBe(false);
    });
  });

  describe('copying the email address', () => {
    beforeEach(async () => {
      await create();
      await open();
    });

    it('copies it and says so', async () => {
      const writeText = vi.fn().mockResolvedValue(undefined);
      stubClipboard(writeText);
      copyButton()?.click();
      await settle();
      expect(writeText).toHaveBeenCalledWith('nora.updike@example.com');
      expect(note()).toBe('Email address copied.');
      expect(host.copied).toEqual(['copied']);
      expect(panel()).not.toBeNull();
    });

    it('says copying is not available when the browser refuses', async () => {
      stubClipboard(vi.fn().mockRejectedValue(new Error('denied')));
      copyButton()?.click();
      await settle();
      expect(note()).toBe('Copy is not available in this browser.');
      expect(host.copied).toEqual(['unavailable']);
    });

    it('says copying is not available when there is no clipboard at all', async () => {
      stubClipboard(undefined);
      copyButton()?.click();
      await settle();
      expect(note()).toBe('Copy is not available in this browser.');
      expect(host.copied).toEqual(['unavailable']);
    });

    it('clears the message when the flyout is opened again', async () => {
      stubClipboard(vi.fn().mockResolvedValue(undefined));
      copyButton()?.click();
      await settle();
      expect(note()).not.toBe('');
      trigger().click();
      await render();
      await open();
      expect(note()).toBe('');
    });
  });

  describe('the dark theme switch', () => {
    it('follows the system setting before a choice is made', async () => {
      stubSystemDark(true);
      await create();
      await open();
      expect(theme().getAttribute('aria-checked')).toBe('true');
      expect(host.darkTheme()).toBeNull();
    });

    it('is off when the system is light', async () => {
      stubSystemDark(false);
      await create();
      await open();
      expect(theme().getAttribute('aria-checked')).toBe('false');
    });

    it('is off where the browser has no colour-scheme query', async () => {
      await create();
      await open();
      expect(theme().getAttribute('aria-checked')).toBe('false');
    });

    it('turns on, reports the choice and says so, with the flyout still open', async () => {
      await create();
      await open();
      theme().click();
      await render();
      expect(host.darkTheme()).toBe(true);
      expect(theme().getAttribute('aria-checked')).toBe('true');
      expect(note()).toBe('Dark theme on.');
      expect(panel()).not.toBeNull();
    });

    it('turns off again from a system dark default', async () => {
      stubSystemDark(true);
      await create();
      await open();
      theme().click();
      await render();
      expect(host.darkTheme()).toBe(false);
      expect(theme().getAttribute('aria-checked')).toBe('false');
      expect(note()).toBe('Light theme on.');
    });

    it('shows the host-supplied value', async () => {
      await create();
      host.darkTheme.set(true);
      await open();
      expect(theme().getAttribute('aria-checked')).toBe('true');
    });
  });

  describe('configurable rows', () => {
    beforeEach(async () => {
      await create();
      await open();
    });

    const text = (): string => panel()?.textContent ?? '';

    it.each([
      ['title', 'Records manager'],
      ['department', 'Legal'],
      ['time-zone', 'UTC -8:00 Pacific Time'],
      ['location', 'Phoenix, Arizona, USA'],
    ] as const)('leaves out %s', async (id, value) => {
      expect(text()).toContain(value);
      host.hiddenItems.set([id]);
      await render();
      expect(text()).not.toContain(value);
    });

    it('shows the company line only when there is one, and can hide it', async () => {
      expect(text()).not.toContain('Acme');
      host.company.set('Acme');
      await render();
      expect(text()).toContain('Acme');
      host.hiddenItems.set(['company']);
      await render();
      expect(text()).not.toContain('Acme');
    });

    it('leaves out the email row and its copy button together', async () => {
      host.hiddenItems.set(['email']);
      await render();
      expect(el().querySelector('a[href^="mailto:"]')).toBeNull();
      expect(copyButton()).toBeNull();
    });

    it('can keep the email and leave out only the copy button', async () => {
      host.hiddenItems.set(['copy-email']);
      await render();
      expect(el().querySelector('a[href^="mailto:"]')).not.toBeNull();
      expect(copyButton()).toBeNull();
    });

    it('leaves out the details section, with its border, when every detail row is hidden', async () => {
      host.hiddenItems.set(['email', 'time-zone', 'location']);
      await render();
      expect(el().querySelector('.nxs-profile-flyout__details')).toBeNull();
    });
  });

  describe('the menu entries', () => {
    beforeEach(async () => {
      await create();
      await open();
    });

    it('reports a handled entry and closes the flyout', async () => {
      item('sign-out')?.click();
      await render();
      expect(host.chosen).toEqual(['sign-out']);
      expect(panel()).toBeNull();
      expect(document.activeElement).toBe(trigger());
    });

    it('shows a message for an entry that is not available yet and stays open', async () => {
      host.unavailableItems.set(['language']);
      await render();
      item('language')?.click();
      await render();
      expect(note()).toBe('Language is not available yet.');
      expect(host.chosen).toEqual([]);
      expect(panel()).not.toBeNull();
    });

    it('leaves out the Dark theme switch and its divider', async () => {
      host.hiddenItems.set(['dark-theme']);
      await render();
      expect(theme()).toBeNull();
      expect(el().querySelectorAll('.nxs-profile-flyout__divider')).toHaveLength(1);
    });

    it('leaves out the menu altogether when every entry is hidden', async () => {
      host.hiddenItems.set([
        'dark-theme',
        'settings',
        'language',
        'about',
        'documentation',
        'help',
        'switch-account',
        'sign-out',
      ]);
      await render();
      expect(el().querySelector('[role="menu"]')).toBeNull();
      expect(el().querySelectorAll('.nxs-profile-flyout__divider')).toHaveLength(0);
    });

    it('leaves out hidden entries, and the divider when its whole group is gone', async () => {
      host.hiddenItems.set(['help', 'switch-account', 'sign-out']);
      await render();
      expect(item('help')).toBeNull();
      expect(item('sign-out')).toBeNull();
      expect(el().querySelectorAll('.nxs-profile-flyout__divider')).toHaveLength(1);
    });
  });

  describe('as a modal dialog and when the host drives it', () => {
    beforeEach(create);

    it('keeps at most two characters when upper-casing lengthens a letter', async () => {
      host.initials.set('ﬁl');
      await render();
      expect(trigger().textContent?.trim()).toBe('FI');
    });

    it('renders the empty status region on opening, so the first message reaches a live region that is already there', async () => {
      await open();
      const region = el().querySelector('[role="status"]');
      expect(region).not.toBeNull();
      expect(region?.textContent?.trim()).toBe('');
    });

    it('says it is modal, since the area behind it cannot be used', async () => {
      await open();
      expect(panel()?.getAttribute('aria-modal')).toBe('true');
    });

    it('moves focus into the flyout when the host opens it', async () => {
      host.open.set(true);
      await render();
      await render();
      expect(panel()).not.toBeNull();
      expect(document.activeElement).toBe(panel());
    });

    it('returns focus to the avatar when the host closes it', async () => {
      await open();
      (item('settings') as HTMLElement).focus();
      host.open.set(false);
      await render();
      expect(panel()).toBeNull();
      expect(document.activeElement).toBe(trigger());
    });

    it('starts with a clear status line each time the host opens it', async () => {
      host.unavailableItems.set(['language']);
      await open();
      (item('language') as HTMLElement).click();
      await render();
      expect(note()).not.toBe('');
      host.open.set(false);
      await render();
      host.open.set(true);
      await render();
      expect(note()).toBe('');
    });

    it('consumes Escape inside the flyout, so an ancestor that dismisses on it does not also act', async () => {
      await open();
      const ancestor = vi.fn();
      el().parentElement?.addEventListener('keydown', ancestor);
      press(theme(), 'Escape');
      await render();
      expect(panel()).toBeNull();
      expect(ancestor).not.toHaveBeenCalled();
      el().parentElement?.removeEventListener('keydown', ancestor);
    });

    it('leaves the flyout alone when another modal owns focus, so Escape cannot close it from underneath', async () => {
      await open();
      const dialog = document.createElement('button');
      document.body.appendChild(dialog);
      dialog.focus();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await render();
      expect(panel()).not.toBeNull();
      expect(document.activeElement).toBe(dialog);
      dialog.remove();
    });

    it('does not pull focus back to the avatar when a dialog holds it as the host closes the flyout', async () => {
      await open();
      const dialog = document.createElement('button');
      document.body.appendChild(dialog);
      dialog.focus();
      host.open.set(false);
      await render();
      expect(panel()).toBeNull();
      expect(document.activeElement).toBe(dialog);
      dialog.remove();
    });

    it('keeps Tab inside when the close button is the only control left', async () => {
      host.hiddenItems.set([
        'email',
        'dark-theme',
        'settings',
        'language',
        'about',
        'documentation',
        'help',
        'switch-account',
        'sign-out',
      ]);
      await open();
      const close = el().querySelector('.nxs-profile-flyout__close') as HTMLButtonElement;
      close.focus();
      expect(press(close, 'Tab').defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(close);
      expect(press(close, 'Tab', { shiftKey: true }).defaultPrevented).toBe(true);
    });

    it('has a labelled close button inside the dialog, for screen readers that cannot reach the avatar', async () => {
      await open();
      const close = el().querySelector('.nxs-profile-flyout__close') as HTMLButtonElement;
      expect(panel()?.contains(close)).toBe(true);
      expect(close.textContent?.trim()).not.toBe('');
      close.click();
      await render();
      expect(panel()).toBeNull();
      expect(document.activeElement).toBe(trigger());
    });

    it('opens below the avatar wherever the header is, such as under the selection bar', async () => {
      vi.spyOn(trigger(), 'getBoundingClientRect').mockReturnValue({
        bottom: 100,
        top: 60,
        left: 0,
        right: 40,
        width: 40,
        height: 40,
        x: 0,
        y: 60,
        toJSON: () => ({}),
      });
      await open();
      expect((panel() as HTMLElement).style.insetBlockStart).toBe('108px');
    });

    it('calls the handlers a host passes through lib-extension-outlet, which cannot bind outputs', async () => {
      await open();
      (item('settings') as HTMLElement).click();
      await render();
      expect(host.handled).toEqual(['settings']);
      await open();
      theme().click();
      await render();
      expect(host.darkChoices).toHaveLength(1);
    });
  });
});
