import {
  Component,
  inject,
  provideZonelessChangeDetection,
  ChangeDetectionStrategy,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatSnackBar, type MatSnackBarConfig } from '@angular/material/snack-bar';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

import { NxsToastComponent } from './toast.component';
import {
  NXS_TOAST_DURATION,
  NXS_UNDO_TOAST_DURATION,
  NxsToastService,
  provideNxsToast,
} from './toast.service';

/** A consumer, so the service is reached the way the core slice reaches it: from `providers`. */
@Component({
  standalone: true,
  template: '',
  changeDetection: ChangeDetectionStrategy.Eager,
  providers: [provideNxsToast()],
})
class ConsumerComponent {
  readonly toast = inject(NxsToastService);
}

describe('NxsToastService', () => {
  let consumer: ComponentFixture<ConsumerComponent>;
  let toast: NxsToastService;
  let snackBar: MatSnackBar;
  let open: MockInstance<MatSnackBar['openFromComponent']>;

  function container(): HTMLElement | null {
    return document.querySelector('mat-snack-bar-container');
  }

  function toastElement(): HTMLElement | null {
    return document.querySelector('nxs-toast');
  }

  function lastConfig(): MatSnackBarConfig | undefined {
    return open.mock.calls.at(-1)?.[1];
  }

  /** Lets `MatSnackBar` attach, then move the content into its live region (150 ms later). */
  async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 200));
    TestBed.tick();
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ConsumerComponent],
      providers: [provideZonelessChangeDetection(), provideNoopAnimations()],
    });
    consumer = TestBed.createComponent(ConsumerComponent);
    toast = consumer.componentInstance.toast;
    snackBar = TestBed.inject(MatSnackBar);
    open = vi.spyOn(snackBar, 'openFromComponent');
  });

  afterEach(() => {
    snackBar.dismiss();
  });

  it('is not a root singleton: a component that does not list it cannot inject it', () => {
    expect(() => TestBed.inject(NxsToastService)).toThrow(/No provider/);
  });

  describe('show', () => {
    it('opens the library toast with the message, politely, for the default duration', async () => {
      toast.show('Moved to trash');
      await settle();

      expect(open).toHaveBeenCalledWith(NxsToastComponent, expect.anything());
      expect(lastConfig()).toMatchObject({
        duration: NXS_TOAST_DURATION,
        politeness: 'polite',
        panelClass: ['nxs-toast-panel'],
      });
      expect(toastElement()?.querySelector('.nxs-toast__message')?.textContent?.trim()).toBe(
        'Moved to trash',
      );
      expect(container()?.querySelector('[aria-live]')?.getAttribute('aria-live')).toBe('polite');
    });

    it('waits for Web UI’s four seconds even when the caller asks for less', () => {
      toast.show('Tag added', { duration: 2000 });
      expect(lastConfig()?.duration).toBe(4000);
    });

    it('keeps a longer duration the caller asks for', () => {
      toast.show('Remove all collections from this folder first', { duration: 6000 });
      expect(lastConfig()?.duration).toBe(6000);
    });

    it('stays until dismissed when the caller passes 0', () => {
      toast.show('Preparing the download', { duration: 0 });
      expect(lastConfig()?.duration).toBe(0);
    });

    it('takes the floor for a negative duration rather than staying forever', () => {
      toast.show('Saved', { duration: -1 });
      expect(lastConfig()?.duration).toBe(NXS_TOAST_DURATION);
    });

    it('opens nothing for a blank message, as Web UI does', () => {
      toast.show('');
      toast.show('   ');
      expect(open).not.toHaveBeenCalled();
      expect(container()).toBeNull();
    });

    it('renders no action button without an action, only Dismiss', async () => {
      toast.show('Saved');
      await settle();
      expect(toastElement()?.querySelector('.nxs-toast__action')).toBeNull();
      expect(toastElement()?.querySelectorAll('button')).toHaveLength(1);
    });
  });

  describe('error', () => {
    it('is announced assertively and marked as an error for theming', async () => {
      toast.error('Failed to delete');
      await settle();

      expect(lastConfig()).toMatchObject({
        duration: NXS_TOAST_DURATION,
        politeness: 'assertive',
        panelClass: ['nxs-toast-panel', 'nxs-toast-panel--error'],
      });
      expect(container()?.querySelector('[aria-live]')?.getAttribute('aria-live')).toBe(
        'assertive',
      );
      expect(toastElement()?.classList.contains('nxs-toast--error')).toBe(true);
    });

    it('offers a translated Retry that runs the callback and closes the toast', async () => {
      const retry = vi.fn();
      toast.error('Failed to save the search', { retry });
      await settle();

      const button = toastElement()?.querySelector<HTMLButtonElement>('.nxs-toast__action');
      expect(button?.textContent?.trim()).toBe('Retry');
      button?.click();
      await settle();

      expect(retry).toHaveBeenCalledTimes(1);
      expect(toastElement()).toBeNull();
    });

    it('stays until dismissed when it offers Retry, so the button can be reached', () => {
      toast.error('Failed to save the search', { retry: vi.fn() });
      expect(lastConfig()?.duration).toBe(0);
    });

    it('lets Retry take the place of a caller’s own action', async () => {
      const run = vi.fn();
      const retry = vi.fn();
      toast.error('Upload failed', { retry, action: { label: 'Details', run } });
      await settle();

      const buttons = toastElement()?.querySelectorAll<HTMLButtonElement>('.nxs-toast__action');
      expect(buttons).toHaveLength(1);
      expect(buttons?.[0].textContent?.trim()).toBe('Retry');
      buttons?.[0].click();
      await settle();
      expect(retry).toHaveBeenCalledTimes(1);
      expect(run).not.toHaveBeenCalled();
    });

    it('opens nothing for a blank message', () => {
      toast.error('');
      expect(open).not.toHaveBeenCalled();
    });
  });

  describe('action', () => {
    it('renders the caller’s label and runs it once when pressed', async () => {
      const run = vi.fn();
      toast.show('Moved to trash', { action: { label: 'Undo', run } });
      await settle();

      expect(lastConfig()?.duration).toBe(0);
      const button = toastElement()?.querySelector<HTMLButtonElement>('.nxs-toast__action');
      expect(button?.textContent?.trim()).toBe('Undo');
      button?.click();
      await settle();
      expect(run).toHaveBeenCalledTimes(1);
      expect(toastElement()).toBeNull();
    });

    it('runs the action just before the toast closes', async () => {
      let openWhenRun: boolean | null = null;
      toast.show('Moved to trash', {
        action: { label: 'Undo', run: () => (openWhenRun = toastElement() !== null) },
      });
      await settle();
      toastElement()?.querySelector<HTMLButtonElement>('.nxs-toast__action')?.click();
      await settle();

      expect(openWhenRun).toBe(true);
      expect(toastElement()).toBeNull();
    });

    it('keeps the caller’s duration for a toast with an action', () => {
      toast.show('Moved to trash', { action: { label: 'Undo', run: vi.fn() }, duration: 8000 });
      expect(lastConfig()?.duration).toBe(8000);
    });

    it('closes a toast with an action when the component that opened it is destroyed', async () => {
      const run = vi.fn();
      toast.show('Moved to trash', { action: { label: 'Undo', run } });
      await settle();
      expect(toastElement()).not.toBeNull();

      consumer.destroy();
      await settle();

      // No button is left on screen that would run against the destroyed component.
      expect(toastElement()).toBeNull();
      expect(run).not.toHaveBeenCalled();
    });

    it('leaves a toast without an action to its own timer when its component is destroyed', async () => {
      toast.show('Saved');
      await settle();

      consumer.destroy();
      await settle();

      expect(toastElement()).not.toBeNull();
    });

    it('does not run the action when the toast is dismissed instead', async () => {
      const run = vi.fn();
      toast.show('Moved to trash', { action: { label: 'Undo', run } });
      await settle();
      toastElement()?.querySelector<HTMLButtonElement>('.nxs-toast__dismiss')?.click();
      await settle();
      expect(run).not.toHaveBeenCalled();
      expect(toastElement()).toBeNull();
    });
  });

  /** NXSAT-883: the UX guide's Undo snackbar, opted into with `dismissible: false`. */
  describe('not dismissible', () => {
    it('is eight seconds, the prototype’s measured 8001 ms, even with an action', () => {
      expect(NXS_UNDO_TOAST_DURATION).toBe(8000);
      toast.show('Restored “a.pdf” to its original location.', {
        action: { label: 'Undo', run: vi.fn() },
        dismissible: false,
      });
      expect(lastConfig()).toMatchObject({ duration: 8000, politeness: 'polite' });
    });

    it('draws no Dismiss button, only the action', async () => {
      toast.show('Restored', { action: { label: 'Undo', run: vi.fn() }, dismissible: false });
      await settle();
      expect(toastElement()?.querySelector('.nxs-toast__dismiss')).toBeNull();
      expect(toastElement()?.querySelector('.nxs-toast__action')?.textContent?.trim()).toBe('Undo');
      expect(toastElement()?.classList.contains('nxs-toast--plain')).toBe(true);
    });

    it('never stays until dismissed: 0 and no duration both become eight seconds', () => {
      toast.show('Restored', { dismissible: false, duration: 0 });
      expect(lastConfig()?.duration).toBe(NXS_UNDO_TOAST_DURATION);
      toast.show('Restored', { dismissible: false });
      expect(lastConfig()?.duration).toBe(NXS_UNDO_TOAST_DURATION);
    });

    it('keeps another duration the caller asks for, with the usual floor', () => {
      toast.show('Restored', { dismissible: false, duration: 10_000 });
      expect(lastConfig()?.duration).toBe(10_000);
      toast.show('Restored', { dismissible: false, duration: 1000 });
      expect(lastConfig()?.duration).toBe(NXS_TOAST_DURATION);
    });

    it('closes by itself when its time is up', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        toast.show('Restored', { action: { label: 'Undo', run: vi.fn() }, dismissible: false });
        await vi.advanceTimersByTimeAsync(200);
        TestBed.tick();
        expect(toastElement()).not.toBeNull();
        await vi.advanceTimersByTimeAsync(NXS_UNDO_TOAST_DURATION + 500);
        TestBed.tick();
        expect(toastElement()).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it('still closes on Escape, and an error can opt out too', async () => {
      toast.error('Could not restore', { dismissible: false });
      await settle();
      expect(lastConfig()?.duration).toBe(NXS_UNDO_TOAST_DURATION);
      expect(toastElement()?.querySelector('.nxs-toast__dismiss')).toBeNull();
      toastElement()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await settle();
      expect(toastElement()).toBeNull();
    });

    it('leaves every other toast as it was: a Dismiss button, and an action toast that stays', async () => {
      toast.show('Moved to trash', { action: { label: 'Undo', run: vi.fn() } });
      await settle();
      expect(lastConfig()?.duration).toBe(0);
      expect(toastElement()?.querySelector('.nxs-toast__dismiss')).not.toBeNull();
      expect(toastElement()?.classList.contains('nxs-toast--plain')).toBe(false);
      // Material's metrics and live region stay: no plain panel class, and no role on Chromium.
      expect(lastConfig()?.panelClass).toEqual(['nxs-toast-panel']);
      expect(container()?.classList.contains('nxs-toast-panel--plain')).toBe(false);
      expect(container()?.querySelector('[aria-live]')?.hasAttribute('role')).toBe(false);
    });

    it('draws the message alone with no action: no empty actions box to take the bar’s gap', async () => {
      toast.show('Permanently deleted “a.pdf”.', { dismissible: false });
      await settle();
      expect(toastElement()?.querySelector('.nxs-toast__actions')).toBeNull();
      expect(toastElement()?.querySelector('button')).toBeNull();
      expect(toastElement()?.querySelector('.nxs-toast__message')?.textContent?.trim()).toBe(
        'Permanently deleted “a.pdf”.',
      );
    });

    it('marks Material’s container, so the guide’s offset, padding, width and shadow reach only it', async () => {
      toast.show('Permanently deleted “a.pdf”.', { dismissible: false });
      await settle();
      expect(lastConfig()?.panelClass).toEqual(['nxs-toast-panel', 'nxs-toast-panel--plain']);
      expect(container()?.classList.contains('nxs-toast-panel--plain')).toBe(true);
      toast.error('Could not restore', { dismissible: false });
      expect(lastConfig()?.panelClass).toEqual([
        'nxs-toast-panel',
        'nxs-toast-panel--error',
        'nxs-toast-panel--plain',
      ]);
    });

    it('is a role="status" live region, the prototype’s, on Material’s own polite region', async () => {
      toast.show('Restored', { action: { label: 'Undo', run: vi.fn() }, dismissible: false });
      await settle();
      const live = container()?.querySelectorAll('[aria-live]');
      // One live region, not a second of ours inside Material's: the message is announced once.
      expect(live).toHaveLength(1);
      expect(live?.[0].getAttribute('aria-live')).toBe('polite');
      expect(live?.[0].getAttribute('role')).toBe('status');
      expect(live?.[0].contains(toastElement())).toBe(true);
    });

    it('is role="alert" when it is an error, as Material does on Firefox', async () => {
      toast.error('Could not restore', { dismissible: false });
      await settle();
      expect(container()?.querySelector('[aria-live]')?.getAttribute('role')).toBe('alert');
    });
  });

  describe('dismissing', () => {
    it('has a Dismiss icon button named for assistive technology', async () => {
      toast.show('Saved');
      await settle();
      const dismiss = toastElement()?.querySelector<HTMLButtonElement>('.nxs-toast__dismiss');
      expect(dismiss?.getAttribute('aria-label')).toBe('Dismiss');
      expect(dismiss?.getAttribute('type')).toBe('button');
      expect(dismiss?.querySelector('mat-icon')?.getAttribute('aria-hidden')).toBe('true');
    });

    it('closes when Dismiss is pressed', async () => {
      toast.show('Saved');
      await settle();
      toastElement()?.querySelector<HTMLButtonElement>('.nxs-toast__dismiss')?.click();
      await settle();
      expect(toastElement()).toBeNull();
    });

    it('closes on Escape from inside the toast', async () => {
      toast.show('Saved');
      await settle();
      const dismiss = toastElement()?.querySelector<HTMLButtonElement>('.nxs-toast__dismiss');
      dismiss?.focus();
      dismiss?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await settle();
      expect(toastElement()).toBeNull();
    });

    it('keeps Escape from reaching a dialog underneath, which would close it too', async () => {
      // The CDK's overlay keyboard dispatcher listens on the body; a dialog closes from there.
      const bodyKeydown = vi.fn();
      document.body.addEventListener('keydown', bodyKeydown);
      toast.error('Failed to update document');
      await settle();

      toastElement()
        ?.querySelector<HTMLButtonElement>('.nxs-toast__dismiss')
        ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await settle();
      document.body.removeEventListener('keydown', bodyKeydown);

      expect(bodyKeydown).not.toHaveBeenCalled();
      expect(toastElement()).toBeNull();
    });

    it('replaces the toast on screen rather than stacking a second one', async () => {
      toast.show('First');
      await settle();
      toast.error('Second');
      await settle();
      expect(document.querySelectorAll('nxs-toast')).toHaveLength(1);
      expect(toastElement()?.textContent).toContain('Second');
    });
  });
});
