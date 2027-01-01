import { Injectable, type Signal, computed, signal } from '@angular/core';
import { type Observable, Subject } from 'rxjs';

/**
 * What happened to a document, as the code that changed it reports it.
 *
 * - `updated`: it still exists, and something about it changed — its title, its properties, its
 *   lock, or its favourite or subscription state.
 * - `moved`: it still exists, in another folder. A surface that shows it reads it again, as for
 *   `updated`; the full-screen viewer steps past it, as for `removed`, since it has left the list
 *   the viewer was opened on (NXSAT-941).
 * - `removed`: it is gone from where it was shown — moved to the trash or deleted.
 * - `created`: it is new — a copy, for one. The document the action ran on has not changed, so a
 *   surface showing that one keeps it as it is; a list that may now hold the new one reads again.
 */
export type DocumentChangeKind = 'updated' | 'moved' | 'removed' | 'created';

/** One change to one document. */
export interface DocumentChange {
  readonly uid: string;
  readonly kind: DocumentChangeKind;
}

/**
 * Says, across the application, that an action changed or removed a document, so a surface that
 * shows it and did not run the action can catch up.
 *
 * The full-screen viewer is the case it exists for (NXSAT-872): it lives at the shell and offers
 * the header's actions in its More actions menu. It runs them through the handlers Browse registers
 * while it is mounted, and through its own (`ViewerDocumentActions`) on any other page. Each reports
 * the change here once it has succeeded. The viewer reads the document again on `updated`, and
 * steps past it (or closes) on `moved` and `removed`, so it never keeps showing a name that changed or a file
 * that is gone. The list behind it listens too, and reads its page again.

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

  /** How many changes are under way for each document, so overlapping ones are each counted. */
  private readonly changing = signal<ReadonlyMap<string, number>>(new Map());

  /**
   * The documents a change is being made to now: each `begin` not yet matched by its `end`. See
   * {@link begin}.
   */
  readonly inFlight: Signal<ReadonlySet<string>> = computed(() => new Set(this.changing().keys()));

  /** Every change reported from now on. */
  readonly changes: Observable<DocumentChange> = this.events.asObservable();

  /** The document still exists and something about it changed. */
  updated(uid: string): void {
    this.events.next({ uid, kind: 'updated' });
  }

  /** The document was moved to another folder: it still exists, and its location changed. */
  moved(uid: string): void {
    this.events.next({ uid, kind: 'moved' });
  }

  /** The document is new: `uid` is the new document's, a copy's, not the one it was made from. */
  created(uid: string): void {
    this.events.next({ uid, kind: 'created' });
  }

  /** The document was moved to the trash or deleted. */
  removed(uid: string): void {
    this.events.next({ uid, kind: 'removed' });
  }

  /**
   * A change to the document has been asked of the server, and has not finished yet. Pair each
   * call with exactly one {@link end}, made in the request's `finalize` so that it runs whether
   * the request succeeds, fails or is cancelled: a missed `end` leaves the document in flight, and
   * the viewer's toggles disabled, for good.
   */
  begin(uid: string): void {
    this.changing.update((counts) => new Map(counts).set(uid, (counts.get(uid) ?? 0) + 1));
  }

  /**
   * One change {@link begin} announced has finished, whether it succeeded or failed. The document
   * stays in flight while another change to it is still under way.
   */
  end(uid: string): void {
    this.changing.update((counts) => {
      const count = counts.get(uid) ?? 0;
      if (count === 0) return counts;
      const next = new Map(counts);
      if (count === 1) next.delete(uid);
      else next.set(uid, count - 1);
      return next;
    });
  }
}
