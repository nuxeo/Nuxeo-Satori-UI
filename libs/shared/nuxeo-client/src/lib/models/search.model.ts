import type { AggregateResult } from './asset.model';

export interface SearchAggregations {
  dc_modified_agg?: AggregateResult;
  dc_creator_agg?: AggregateResult;
  collection_agg?: AggregateResult;
  dc_nature_agg?: AggregateResult;
  dc_coverage_agg?: AggregateResult;
  dc_subjects_agg?: AggregateResult;
  common_size_agg?: AggregateResult;
}

export interface SearchResponse {
  items: SearchResultItem[];
  aggregations: SearchAggregations;
  /** Every match across every page; negative when the server did not count them. */
  totalSize: number;
  /** Whether the server has a page after this one. */
  hasNextPage: boolean;
}

export interface SearchResultItem {
  id: string;
  title: string;
  /** Document description returned in the existing dublincore search response. */
  description?: string;
  type: string;
  path?: string;
  isFavorite?: boolean;
  modifiedDate: string;
  sizeInBytes?: number;
  lastContributor: string;
  createdDate?: string;
  author: string;
  authorKey: string;
  state?: string;
  version?: string;
  nature?: string;
  coverage?: string;
  subjects?: string;
  flags?: string;
  collection: string;
  collectionKey: string;
  tags: string[];
  icon: string;
  /**
   * A short excerpt of the document's content around the keyword, split into the parts the server
   * matched and the rest — the search results' italic snippet line. Only for a keyword search on a
   * backend that highlights (OpenSearch or Elasticsearch); absent otherwise, and absent when the
   * keyword matched only the title or description.
   */
  snippet?: SearchResultSnippet;
}

/** See {@link SearchResultItem.snippet}. An excerpt: it starts and ends inside the content. */
export type SearchResultSnippet = ReadonlyArray<{
  readonly text: string;
  readonly matched: boolean;
}>;
