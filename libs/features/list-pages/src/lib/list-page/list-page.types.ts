import type { Observable } from 'rxjs';

import type { NuxeoDocument, NuxeoDocumentList } from '@nuxeo/satori-platform/nuxeo-client';

/** One page of a list, as the shared list takes it. */
export interface ListPageResult {
  readonly entries: readonly NuxeoDocument[];
  readonly totalSize: number;
  readonly hasNextPage: boolean;
}

/** Where a list page gets its rows. The page knows how; the host draws and acts on them. */
export interface ListPageSource {
  /** One page of the list. */
  readonly load: (pageSize: number, pageIndex: number) => Observable<ListPageResult>;
  /**
   * Every document across every page, which "Select all items" selects. The host remembers them,
   * so an action acts on all of them, not only on the ones on screen. Without it the Selection
   * scope menu offers this page only.
   */
  readonly allDocuments?: () => Observable<readonly NuxeoDocument[]>;
}

/** What an action that changes the list itself tells the host to say, with the way back. */
export interface ListPageOutcome {
  readonly message: string;
  readonly undo?: () => void;
}

/**
 * An action of the page's own, shown first among the row's icon actions where the shared "Copy link"
 * would be (the design's Clipboard puts "Remove from clipboard" there).
 */
export interface ListPageLeadingAction {
  readonly id: string;
  /** The translation key of its name. */
  readonly labelKey: string;
  readonly icon: string;
  /** Runs on the selected documents. It may return what to say, with an Undo. */
  readonly run: (documents: readonly NuxeoDocument[]) => ListPageOutcome | void;
}

/** Everything that makes one list page different from another. */
export interface ListPageConfig {
  /** The line under the title. */
  readonly subtitleKey: string;
  /** The list's accessible name. */
  readonly labelKey: string;
  /** What an empty list says. */
  readonly emptyKey: string;
  readonly source: ListPageSource;
  readonly leadingAction?: ListPageLeadingAction;
  /** Shared header actions this list does not offer (Add to Clipboard, on the Clipboard). */
  readonly hiddenActionIds?: readonly string[];
}

/** A server page of documents as the host takes it. */
export function toListPageResult(list: NuxeoDocumentList): ListPageResult {
  return {
    entries: list.entries,
    totalSize: list.totalSize ?? list.resultsCount ?? list.entries.length,
    hasNextPage: list.isNextPageAvailable === true,
  };
}
