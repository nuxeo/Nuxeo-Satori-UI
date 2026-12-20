import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, ReplaySubject } from 'rxjs';

/** What to say when a write ends after the panel that started it has gone. */
export interface DetailsOrphanedWrite<T> {
  readonly next?: (value: T) => void;
  readonly error?: (failure: unknown) => void;
}

/**
 * Owns the Properties panel's writes, so a write the user started runs to its end. Closing the
 * panel destroys it, and a write subscribed only from the panel was cut off with it: a Save could
 * store its properties and never send its tags, and a multi-file upload stopped part way, with no
 * word of either. Here the write belongs to the application, the panel only listens to it, and
 * what happens after the panel has gone is reported by the panel's `orphaned` callbacks.
 */
@Injectable({ providedIn: 'root' })
export class DetailsPanelWrites {
  private readonly destroyRef = inject(DestroyRef);

  /**
   * Starts `work` now and returns what it answers, replayed to a late or repeated listener.
   * `owner` is the panel's `DestroyRef`: once it is destroyed, `orphaned` hears the outcome.
   */
  run<T>(
    work: Observable<T>,
    owner: DestroyRef,
    orphaned: DetailsOrphanedWrite<T> = {},
  ): Observable<T> {
    const result = new ReplaySubject<T>();
    work.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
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
