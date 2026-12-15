import { Injectable, inject, signal } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { finalize } from 'rxjs/operators';
import { DocumentDetailService } from './document-detail.service';
import type { NuxeoDocument } from '../models/document.model';

type SelectionPreview = string | null;

/** One document an action can apply to: a checked row, or the active row. */
export interface SelectionTarget {
  readonly id: string;
  /** Its title, else its id. */
  readonly name: string;
  readonly preview: SelectionPreview;
  readonly type?: string;
  /**
   * Nuxeo refuses it as a collection member: it carries the `NotCollectionMember` facet, as a
   * Domain, a root, a collection or Favorites do. Folders and workspaces do not, so they can be
   * added. Unknown reads as collectable, and the server still has the last word.
   */
  readonly notCollectable?: boolean;
}

@Injectable({ providedIn: 'root' })
export class SelectionService {
  private readonly documentDetailService = inject(DocumentDetailService);
  private readonly selectionCleared = new Subject<void>();
  /** Cancels pending selection work synchronously from every shared Clear entry point. */
  readonly cleared$ = this.selectionCleared.asObservable();

  readonly selectedIds = signal<Set<string>>(new Set());
  readonly selectedLabels = signal<Map<string, string>>(new Map());
  readonly selectedPreviews = signal<Map<string, SelectionPreview>>(new Map());
  readonly selectedTypes = signal<Map<string, string>>(new Map());
  /** The checked documents Nuxeo refuses in a collection, as their callers said when checking them. */
  readonly selectedNotCollectable = signal<Set<string>>(new Set());
  /** When true, the app shell topbar shows only count + Clear (e.g. note image picker). */
  readonly clearOnlyMode = signal(false);
  /**
   * The list's active row: the row clicked or focused while nothing is checked (UX guide,
   * Behaviours, "Active row"). Header actions apply to it when no row is checked. Checking a row
   * ends it, so it is never set alongside a selection.
   */
  readonly activeItem = signal<SelectionTarget | null>(null);
  /**
   * True while the page on screen offers the selection's actions in its own header, as Browse does
   * (NXSAT-882). The app shell then shows no selection bar of its own, so an action is never
   * offered in two places. Pages that do not set it keep the shell's bar.
   */
  readonly pageActions = signal(false);

  readonly selectedCount = () => this.selectedIds().size;
  readonly selectedItems = (): SelectionTarget[] =>
    [...this.selectedIds()].map((id) => ({
      id,
      name: this.selectedLabels().get(id) ?? id,
      preview: this.selectedPreviews().get(id) ?? null,
      type: this.selectedTypes().get(id),
      ...(this.selectedNotCollectable().has(id) ? { notCollectable: true } : {}),
    }));

  /**
   * What an action applies to: the checked documents, or the active row when none is checked
   * (UX guide, Behaviours, "Header actions apply to the checked rows, or to the active row when
   * none are checked").
   */
  readonly targets = (): SelectionTarget[] => {
    if (this.selectedIds().size > 0) return this.selectedItems();
    const active = this.activeItem();
    return active ? [active] : [];
  };

  /** Makes `item` the active row, or ends the active row with `null`. */
  setActive(item: SelectionTarget | null): void {
    this.activeItem.set(item);
  }

  /** Says whether the page on screen offers the selection's actions itself: see `pageActions`. */
  setPageActions(enabled: boolean): void {
    this.pageActions.set(enabled);
  }

  toggle(
    id: string,
    label?: string,
    preview?: SelectionPreview,
    type?: string,
    notCollectable?: boolean,
  ): void {
    // Checking a row replaces the active row.
    if (!this.selectedIds().has(id)) this.activeItem.set(null);
    this.selectedIds.update((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

    this.selectedLabels.update((current) => {
      const next = new Map(current);
      if (this.selectedIds().has(id)) {
        next.set(id, label?.trim() || next.get(id) || id);
      } else {
        next.delete(id);
      }
      return next;
    });

    this.selectedPreviews.update((current) => {
      const next = new Map(current);
      if (this.selectedIds().has(id)) {
        next.set(id, preview ?? next.get(id) ?? null);
      } else {
        next.delete(id);
      }
      return next;
    });

    this.selectedTypes.update((current) => {
      const next = new Map(current);
      if (this.selectedIds().has(id)) {
        if (type) next.set(id, type);
        else next.delete(id);
      } else {
        next.delete(id);
      }
      return next;
    });

    this.selectedNotCollectable.update((current) => {
      const next = new Set(current);
      if (this.selectedIds().has(id) && notCollectable) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  selectAll(
    ids: string[],
    labels?: Record<string, string>,
    previews?: Record<string, SelectionPreview>,
    types?: Record<string, string>,
    notCollectable?: ReadonlySet<string>,
  ): void {
    if (ids.length > 0) this.activeItem.set(null);
    // Ids already selected keep their flag; `notCollectable` flags the ids this write adds.
    this.selectedNotCollectable.update(
      (current) => new Set(ids.filter((id) => current.has(id) || notCollectable?.has(id))),
    );
    this.selectedIds.set(new Set(ids));
    this.selectedLabels.update((current) => {
      const next = new Map<string, string>();
      ids.forEach((id) => {
        next.set(id, labels?.[id]?.trim() || current.get(id) || id);
      });
      return next;
    });

    this.selectedPreviews.update((current) => {
      const next = new Map<string, SelectionPreview>();
      ids.forEach((id) => {
        next.set(id, previews?.[id] ?? current.get(id) ?? null);
      });
      return next;
    });

    this.selectedTypes.update((current) => {
      const next = new Map<string, string>();
      ids.forEach((id) => {
        const docType = types?.[id] ?? current.get(id);
        if (docType) next.set(id, docType);
      });
      return next;
    });
  }

  /**
   * Forgets the retained preview URLs, keeping the selection itself intact.
   *
   * Callers hand `toggle`/`selectAll` an object URL they own, and this service keeps the string —
   * so when the owner revokes that URL, this copy becomes a dangling reference and the selection
   * topbar renders `<img [src]>` against a revoked `blob:`, i.e. a broken image beside a still-selected
   * item. Selection is global and survives a new search, so the two lifetimes genuinely differ.
   *
   * Fixing the object-URL leak is what exposed this: before, nothing was ever revoked, so the stale
   * copy stayed loadable by accident. Owners now call this immediately before revoking a batch, which
   * degrades the popup to its placeholder rather than showing a broken image.
   *
   * This is the conservative half of the fix. The complete one is for this service to own preview
   * lifetime — hold the blobs, or refetch on demand — so a selection keeps its thumbnails across a
   * search. That is a design change to a shared service and is deliberately not bundled here.
   */
  forgetPreviews(): void {
    this.selectedPreviews.update((current) => {
      const next = new Map<string, SelectionPreview>();
      for (const id of current.keys()) next.set(id, null);
      return next;
    });
  }

  /**
   * A selected document's new name, after a rename or an edit of its title elsewhere (the
   * full-screen viewer). Only that id's label changes: the selection, and every other label, stay.
   * Nothing happens for an id not selected, or without a title.
   */
  relabel(id: string, label: string | undefined): void {
    const name = label?.trim();
    if (!name || !this.selectedIds().has(id) || this.selectedLabels().get(id) === name) return;
    this.selectedLabels.update((current) => new Map(current).set(id, name));
  }

  isSelected(id: string): boolean {
    return this.selectedIds().has(id);
  }

  isAllSelected(ids: string[]): boolean {
    return ids.length > 0 && ids.every((id) => this.selectedIds().has(id));
  }

  isIndeterminate(ids: string[]): boolean {
    return ids.some((id) => this.selectedIds().has(id)) && !this.isAllSelected(ids);
  }

  clear(): void {
    this.selectionCleared.next();
    this.selectedIds.set(new Set());
    this.selectedLabels.set(new Map());
    this.selectedPreviews.set(new Map());
    this.selectedTypes.set(new Map());
    this.selectedNotCollectable.set(new Set());
  }

  /** Clears selection and the active row, and exits clear-only topbar mode (logout, session reset). */
  resetUiState(): void {
    this.clear();
    this.activeItem.set(null);
    this.clearOnlyMode.set(false);
  }

  setClearOnlyMode(enabled: boolean): void {
    this.clearOnlyMode.set(enabled);
  }

  deleteSelected(): Observable<NuxeoDocument[]> {
    const ids = [...this.selectedIds()];
    return this.documentDetailService.trashDocuments(ids).pipe(finalize(() => this.clear()));
  }
}
