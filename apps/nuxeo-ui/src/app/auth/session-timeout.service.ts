import { Injectable, inject } from '@angular/core';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { Router } from '@angular/router';

import { ViewerOpenLink } from '@nuxeo/satori-platform/ui';

import { AuthService } from './auth.service';
import { PostLoginReturnService } from './post-login-return';
import {
  SessionExpiryWarningDialogComponent,
  type SessionExpiryWarningDialogData,
} from './session-expiry-warning-dialog.component';
import { SESSION_TIMEOUT_CONFIG } from './session-timeout.config';

const ACTIVITY_EVENTS = ['mousedown', 'keydown', 'touchstart', 'scroll'] as const;

@Injectable({ providedIn: 'root' })
export class SessionTimeoutService {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);
  private readonly config = inject(SESSION_TIMEOUT_CONFIG);
  private readonly returns = inject(PostLoginReturnService);
  private readonly openLink = inject(ViewerOpenLink);

  private running = false;
  private warningTimer: ReturnType<typeof setTimeout> | null = null;
  private logoutTimer: ReturnType<typeof setTimeout> | null = null;
  private dialogRef: MatDialogRef<SessionExpiryWarningDialogComponent> | null = null;
  private expiring = false;
  private readonly boundOnActivity = () => this.onUserActivity();

  start(): void {
    if (this.running || !this.auth.isAuthenticated()) {
      return;
    }
    this.expiring = false;
    this.running = true;
    for (const event of ACTIVITY_EVENTS) {
      document.addEventListener(event, this.boundOnActivity, { passive: true });
    }
    this.scheduleIdleTimers();
  }

  stop(): void {
    if (!this.running) {
      return;
    }
    this.running = false;
    for (const event of ACTIVITY_EVENTS) {
      document.removeEventListener(event, this.boundOnActivity);
    }
    this.clearTimers();
    this.closeDialog();
  }

  /** Resets the idle countdown after successful Nuxeo API activity. */
  recordActivity(): void {
    if (!this.running || this.dialogRef) {
      return;
    }
    this.scheduleIdleTimers();
  }

  /** Forces logout when the server rejects the session (HTTP 401). */
  expireDueToServer(): void {
    this.expireSession();
  }

  private onUserActivity(): void {
    if (!this.running || this.dialogRef) {
      return;
    }
    this.scheduleIdleTimers();
  }

  private scheduleIdleTimers(): void {
    this.clearTimers();
    const warningBefore = this.effectiveWarningBeforeMs();
    const warningDelay = Math.max(0, this.config.idleTimeoutMs - warningBefore);
    this.warningTimer = setTimeout(() => this.showWarning(), warningDelay);
  }

  private effectiveWarningBeforeMs(): number {
    return Math.min(this.config.warningBeforeMs, this.config.idleTimeoutMs);
  }

  private showWarning(): void {
    if (!this.running || this.dialogRef || !this.auth.isAuthenticated()) {
      return;
    }

    const warningBefore = this.effectiveWarningBeforeMs();
    const warningMinutes = Math.max(1, Math.round(warningBefore / 60_000));
    const data: SessionExpiryWarningDialogData = { warningMinutes };

    this.dialogRef = this.dialog.open(SessionExpiryWarningDialogComponent, {
      disableClose: true,
      width: '28rem',
      data,
    });

    this.logoutTimer = setTimeout(() => {
      this.closeDialog();
      this.expireSession();
    }, warningBefore);

    this.dialogRef.afterClosed().subscribe((staySignedIn: boolean | undefined) => {
      this.dialogRef = null;
      if (!this.running) {
        return;
      }
      if (staySignedIn === true) {
        if (this.logoutTimer) {
          clearTimeout(this.logoutTimer);
          this.logoutTimer = null;
        }
        this.scheduleIdleTimers();
        return;
      }
      if (staySignedIn === false) {
        if (this.logoutTimer) {
          clearTimeout(this.logoutTimer);
          this.logoutTimer = null;
        }
        this.signOut();
      }
    });
  }

  private expireSession(): void {
    if (this.expiring || !this.auth.isAuthenticated()) {
      return;
    }
    this.expiring = true;
    this.stop();
    // Read before logout, which clears the user; saved after it, because logout forgets any saved
    // address. Tied to this user, so somebody else signing in on the same tab lands on the default
    // page rather than on the document the previous user had open (NXSAT-932).
    //
    // While a navigation is in flight the address being opened is its target, not `router.url`:
    // reloading a deep link whose stored session has expired gets its 401 from hydration inside
    // `authGuard`, when `router.url` is still `/`, and the redirect below then cancels the guard
    // before it can save anything (review of PR 888).
    // `finalUrl` once redirects have been applied, which they have by the time guards run.
    //
    // Otherwise the file open in the full-screen viewer, at its page, when there is one: the page
    // behind it does not always say (Browse takes `?preview=` off its address once it has opened
    // the file), and stepping to another file or page changes nothing in it (review of PR 892).
    const navigation = this.router.currentNavigation();
    const inFlight = navigation?.finalUrl ?? navigation?.extractedUrl;
    const openAddress = inFlight
      ? this.router.serializeUrl(inFlight)
      : (this.openLink.address() ?? this.router.url);
    const user = this.auth.username();
    this.auth.logout();
    this.returns.remember(openAddress, user);
    // Every dialog still open, not only this service's warning: one the user had open when the
    // session ended (Add to collection, say) otherwise stays over the sign-in page and blocks Log in,
    // because navigating under hash routing does not close it (NXSAT-932). `closeAll` on this
    // instance reaches dialogs opened through component-level ones too, which share its list.
    this.dialog.closeAll();
    void this.router.navigate(['/login'], {
      queryParams: { reason: 'session-expired' },
    });
  }

  /**
   * The warning's Sign out: the user ends the session, as with the shell's Sign out, so nothing is
   * kept to reopen. Any saved address is forgotten here as well as by `logout`, and nothing is
   * saved after it, unlike an expiry, so the next sign-in as the same user lands on the default page, not the page left
   * (review of PR 888). No "session expired" message either: the session did not expire.
   */
  private signOut(): void {
    if (!this.auth.isAuthenticated()) return;
    this.stop();
    this.auth.logout();
    this.returns.forget();
    this.dialog.closeAll();
    void this.router.navigate(['/login']);
  }

  private clearTimers(): void {
    if (this.warningTimer) {
      clearTimeout(this.warningTimer);
      this.warningTimer = null;
    }
    if (this.logoutTimer) {
      clearTimeout(this.logoutTimer);
      this.logoutTimer = null;
    }
  }

  private closeDialog(): void {
    this.dialogRef?.close();
    this.dialogRef = null;
  }
}
