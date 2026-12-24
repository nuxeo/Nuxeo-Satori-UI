import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, ReplaySubject, finalize, of, switchMap, take } from 'rxjs';

/** What to do when a write ends after the panel that started it has gone. */
export interface DetailsOrphanedWrite<T> {
  readonly next?: (value: T) => void;
  readonly error?: (failure: unknown) => void;
}

/**
 * Owns the Properties panel's writes, so a write the user started runs to its end. Closing the
 * panel destroys it, and a write subscribed only from the panel was cut off with it: a Save could
 * store its properties and never send its tags, and a multi-file upload stopped part way, with no
 * word of either. Here the write belongs to the application, the panel only listens to it, and
 * what happens after the panel has gone is the panel's `orphaned` callbacks' to do.
 *
 * Writes to one document run one after another, in the order they were asked for, whether or not
 * the panel that asked is still open. A removal reads `files:files` and writes back what is left,
 * so one that overlapped an upload could read the list before the upload's file went in and write
 * it out again: Undo of file A, pressed while file B was uploading, erased B as well.
 */
@Injectable({ providedIn: 'root' })
export class DetailsPanelWrites {
  private readonly destroyRef = inject(DestroyRef);
  /** Per document, what the last write asked for signals when it has ended. */
  private readonly tails = new Map<string, ReplaySubject<void>>();

  /**
   * Starts `work` once every earlier write to `documentUid` has ended, and returns what it answers,
   * replayed to a late or repeated listener. `owner` is the panel's `DestroyRef`: once it is
   * destroyed, `orphaned` hears the outcome instead of the panel.
   */
  run<T>(
    documentUid: string,
    work: Observable<T>,
    owner: DestroyRef,
    orphaned: DetailsOrphanedWrite<T> = {},
  ): Observable<T> {
    const result = new ReplaySubject<T>();
    const ended = new ReplaySubject<void>(1);
    const before = this.tails.get(documentUid);
    this.tails.set(documentUid, ended);
    const end = () => {
      ended.next();
      ended.complete();
      if (this.tails.get(documentUid) === ended) this.tails.delete(documentUid);
    };
    const turn: Observable<void> = before ?? of(undefined);
    turn
      .pipe(
        take(1),
        switchMap(() => work.pipe(finalize(end))),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (value) => {
          result.next(value);
          if (owner.destroyed) orphaned.next?.(value);
        },
        error: (failure: unknown) => {
          result.error(failure);
          if (owner.destroyed) orphaned.error?.(failure);
        },
        complete: () => result.complete(),
      });
    return result.asObservable();
  }
}
