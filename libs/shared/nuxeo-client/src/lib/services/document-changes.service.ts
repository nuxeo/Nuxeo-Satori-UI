import { Injectable, type Signal, signal } from '@angular/core';
import { type Observable, Subject } from 'rxjs';

/**
 * What happened to a document, as the code that changed it reports it.
 *
 * - `updated`: it still exists, and something about it changed — its title, its properties, its
 *   lock, its favourite or subscription state, or its folder after a move.
 * - `removed`: it is gone from where it was shown — moved to the trash or deleted.
 */
export type DocumentChangeKind = 'updated' | 'removed';

/** One change to one document. */
export interface DocumentChange {
  readonly uid: string;
  readonly kind: DocumentChangeKind;
}

/**
 * Says, across the application, that an action changed or removed a document, so a surface that
 * shows it and did not run the action can catch up.
 *
 * The full-screen viewer is the case it exists for (NXSAT-872): it lives at the shell, offers the
 * header's actions in its More actions menu and runs them through the handlers Browse registers,
 * so the rename, lock or trash happens in Browse's code. Browse reports each one here once it has
 * succeeded; the viewer reads the document again on `updated`, and steps past it (or closes) on
 * `removed`, so it never keeps showing a name that changed or a file that is gone.
 *
 * A customer's handler for a header action should report what it did the same way, or the viewer
 * goes on showing the document as it was until the user steps away from it.
 *
 * The changes are an event stream, not state: nothing is held, and a change reported while no one
 * listens is not replayed. Report a change only once the server has accepted it.
 *
 * {@link inFlight} is state: the documents a change is being made to now, between {@link begin}
 * and {@link end}. Browse refuses a second favourite, lock or subscription change while one is in
 * flight, so the viewer disables those entries meanwhile rather than offer one that does nothing.
 */
@Injectable({ providedIn: 'root' })
export class DocumentChanges {
  private readonly events = new Subject<DocumentChange>();

  private readonly changing = signal<ReadonlySet<string>>(new Set());

  /** The documents a change is being made to now: see {@link begin}. */
  readonly inFlight: Signal<ReadonlySet<string>> = this.changing.asReadonly();

  /** Every change reported from now on. */
  readonly changes: Observable<DocumentChange> = this.events.asObservable();

  /** The document still exists and something about it changed. */
  updated(uid: string): void {
    this.events.next({ uid, kind: 'updated' });
  }

  /** The document was moved to the trash or deleted. */
  removed(uid: string): void {
    this.events.next({ uid, kind: 'removed' });
  }

  /** A change to the document has been asked of the server, and has not finished yet. */
  begin(uid: string): void {
    this.changing.update((uids) => new Set([...uids, uid]));
  }

  /** The change {@link begin} announced has finished, whether it succeeded or failed. */
  end(uid: string): void {
    this.changing.update((uids) => {
      const next = new Set(uids);
      next.delete(uid);
      return next;
    });
  }
}
