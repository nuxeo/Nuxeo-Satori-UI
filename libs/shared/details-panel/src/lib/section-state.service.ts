import { Injectable, signal } from '@angular/core';

import { DETAILS_SECTIONS_OPEN_BY_DEFAULT, type DetailsSectionId } from './details-sections';

/**
 * Which Properties sections are open, kept for the session and shared by every panel, so a section
 * the reader closed stays closed on the next document and in the viewer (as in the prototype).
 * Not kept across a reload.
 */
@Injectable({ providedIn: 'root' })
export class DetailsSectionState {
  private readonly open = signal<ReadonlySet<DetailsSectionId>>(
    new Set(DETAILS_SECTIONS_OPEN_BY_DEFAULT),
  );

  isOpen(id: DetailsSectionId): boolean {
    return this.open().has(id);
  }

  set(id: DetailsSectionId, open: boolean): void {
    this.open.update((current) => {
      const next = new Set(current);
      if (open) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  /** Opens them all, as Edit does so that every field being edited is in view. */
  openAll(ids: readonly DetailsSectionId[]): void {
    this.open.update((current) => new Set([...current, ...ids]));
  }
}
