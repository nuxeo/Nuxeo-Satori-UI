import { Injectable, signal } from '@angular/core';

/** How many items a list page holds until the user picks another size. */
export const DEFAULT_PAGE_SIZE = 50;

/** The sizes every list's "Items per page" select offers. */
export const PAGE_SIZE_OPTIONS: readonly number[] = [25, 50, 100];

/**
 * The page size every list shares (design prototype: "the page size is one setting shared by all
 * lists, so a size chosen on one list stays on the next").
 *
 * `size` is writable on purpose: a list binds it two-way (`[(pageSize)]`) or reads it and calls
 * `set` from its own handler. It lasts for the session; it is not stored.
 */
@Injectable({ providedIn: 'root' })
export class PageSizeService {
  readonly size = signal(DEFAULT_PAGE_SIZE);
  readonly options = PAGE_SIZE_OPTIONS;

  /** Takes a size a user chose. Anything that is not a whole number of at least 1 is ignored. */
  set(size: number): void {
    if (!Number.isFinite(size) || size < 1) return;
    this.size.set(Math.floor(size));
  }
}
