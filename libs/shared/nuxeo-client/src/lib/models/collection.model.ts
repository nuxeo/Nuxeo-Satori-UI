import type { NuxeoDocument } from './document.model';

/**
 * One collection as the Collections grid and the Add-to-collection picker show it.
 *
 * `itemCount` and `memberIds` come from the collection's own `collection:documentIds`, which lists
 * every member including ones the user may not read, so `itemCount` can be larger than the number
 * of members `CollectionService.getCollectionMembers` returns for that user. The difference is the
 * number of hidden items.
 */
export interface CollectionSummary {
  readonly uid: string;
  readonly title: string;
  readonly itemCount: number;
  readonly memberIds: readonly string[];
  /** ISO timestamp of the last change to the collection or its membership. */
  readonly modified: string;
  readonly creator: string;
  /** The underlying document, with the ACLs and permissions the summary was derived from. */
  readonly doc: NuxeoDocument;
}
