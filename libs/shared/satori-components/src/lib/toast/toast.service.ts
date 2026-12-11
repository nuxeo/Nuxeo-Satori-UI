import { DestroyRef, Injectable, inject, type Provider } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatSnackBar } from '@angular/material/snack-bar';
import { TranslateService } from '@ngx-translate/core';

import { NxsToastComponent, type NxsToastData } from './toast.component';

/** How long a toast stays, in milliseconds, unless the caller asks for longer. Web UI's default. */
export const NXS_TOAST_DURATION = 4000;

/**
 * How long a toast with `dismissible: false` stays, in milliseconds, unless the caller asks for
 * another time: the UX guide's Undo snackbar, which the prototype closes after 8 seconds, action or
 * not, without pausing on hover or focus.
 */
export const NXS_UNDO_TOAST_DURATION = 8000;

/** A button on a toast besides Dismiss — "Undo", "View". */
export interface NxsToastAction {
  /** What the button says, already translated. */
  readonly label: string;
  /** Runs when the button is pressed, just before the toast closes. */
  readonly run: () => void;
}

export interface NxsToastOptions {
  /**
   * How long the toast stays, in milliseconds. Anything shorter than `NXS_TOAST_DURATION` is raised
   * to it, and `0` keeps the toast until it is dismissed. Defaults to `NXS_TOAST_DURATION`, or to `0`
   * when the toast carries an action, so a keyboard user has time to reach the button.
   */
  readonly duration?: number;
  /** One button besides Dismiss. */
  readonly action?: NxsToastAction;
  /**
   * `false` draws no Dismiss (X) button, and the toast closes itself after `duration` even when it
   * carries an action — `NXS_UNDO_TOAST_DURATION` unless another is given, and never "until
   * dismissed", since there is nothing to dismiss it with but Escape. This is the UX guide's
   * snackbar (Components, "Snackbar": a message and an Undo text button). Defaults to `true`.
   */
  readonly dismissible?: boolean;
}

export interface NxsToastErrorOptions extends NxsToastOptions {
  /** Offers a translated "Retry" button that runs this. Takes the place of `action`. */
  readonly retry?: () => void;
}

/**
 * The one way the core slice tells a user that something happened.
 *
 * Every toast closes on Escape, and has a Dismiss button unless the caller opts out with
 * `dismissible: false`. `show` is announced politely; `error` is
 * announced assertively, because the user is waiting on the action that failed. Messages arrive
 * already translated; only the toast's own buttons are translated here.
 *
 * Not a singleton: it holds no state, so each component lists `provideNxsToast()` in its own
 * `providers`, and Material's `MatSnackBar` underneath keeps one toast on screen at a time.
 */
@Injectable()
export class NxsToastService {
  private readonly snackBar = inject(MatSnackBar);
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);

  /** Something happened: saved, copied, moved to trash. */
  show(message: string, options: NxsToastOptions = {}): void {
    const dismissible = options.dismissible !== false;
    this.open(
      { message, kind: 'info', action: options.action ?? null, dismissible },
      toastDuration(options.duration, !!options.action, dismissible),
    );
  }

  /** Something the user asked for did not happen. */
  error(message: string, options: NxsToastErrorOptions = {}): void {
    const retry = options.retry;
    const action: NxsToastAction | null = retry
      ? { label: this.translate.instant('satori-components.toast.retry'), run: retry }
      : (options.action ?? null);
    const dismissible = options.dismissible !== false;
    this.open(
      { message, kind: 'error', action, dismissible },
      toastDuration(options.duration, action !== null, dismissible),
    );
  }

  private open(data: NxsToastData, duration: number): void {
    // A blank toast is a caller's bug, and an empty live region announces nothing. Web UI's
    // notifier opens nothing for an empty message either.
    if (!data.message.trim()) return;
    const panelClass = ['nxs-toast-panel'];
    if (data.kind === 'error') panelClass.push('nxs-toast-panel--error');
    // The UX guide's snackbar: `toast.component.scss` sets its offset, padding, width and shadow on
    // the Material container this class marks, so a default toast keeps Material's.
    if (data.dismissible === false) panelClass.push('nxs-toast-panel--plain');
    const ref = this.snackBar.openFromComponent(NxsToastComponent, {
      data,
      duration,
      politeness: data.kind === 'error' ? 'assertive' : 'polite',
      panelClass,
    });
    const action = data.action;
    if (!action) return;
    // A toast with an action stays until dismissed, so it can outlive the component that opened
    // it. It is dismissed with that component rather than left showing a button that would run
    // against a destroyed one.
    const dismissWithOwner = this.destroyRef.onDestroy(() => ref.dismiss());
    ref
      .afterDismissed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => dismissWithOwner());
    ref
      .onAction()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => action.run());
  }
}

/**
 * Exactly `0` means "until dismissed", which is how `MatSnackBar` reads it too. A toast with no
 * Dismiss button always times out.
 */
function toastDuration(
  requested: number | undefined,
  hasAction: boolean,
  dismissible: boolean,
): number {
  if (!dismissible) {
    return requested === undefined || requested === 0
      ? NXS_UNDO_TOAST_DURATION
      : Math.max(requested, NXS_TOAST_DURATION);
  }
  if (requested === undefined) return hasAction ? 0 : NXS_TOAST_DURATION;
  if (requested === 0) return 0;
  return Math.max(requested, NXS_TOAST_DURATION);
}

/** Lists `NxsToastService` in a component's `providers`. */
export function provideNxsToast(): Provider {
  return NxsToastService;
}
