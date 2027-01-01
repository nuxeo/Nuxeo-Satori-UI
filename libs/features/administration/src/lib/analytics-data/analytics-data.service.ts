import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of, switchMap } from 'rxjs';
import { NuxeoApiBase } from '@nuxeo/satori-platform/nuxeo-client';

import {
  type AnalyticsActorDuration,
  type AnalyticsActorTasks,
  type AnalyticsDownload,
  type AnalyticsGroups,
  type AnalyticsSeries,
  type AnalyticsWorkflowModel,
  joinDownloads,
  readActorDurations,
  readActorTasks,
  readDocumentCount,
  readGroups,
  readHoursOfDay,
  readRanges,
  readSeries,
  readWorkflowDuration,
  readWorkflowModels,
} from './analytics-answers';
import {
  type AnalyticsRange,
  type AnalyticsSearchRequest,
  type AnalyticsZone,
  analyticsInterval,
  analyticsQueries,
  browserAnalyticsZone,
  isDocumentId,
  isValidAnalyticsRange,
  topDownloadsLookupQuery,
} from './analytics-queries';

/**
 * What one widget's request gave. It never errors: a refusal and a failure are values, so a widget can show its
 * own state without a `catchError` of its own.
 *
 * - `ready`: the numbers (possibly all zero: emptiness is the widget's call, see `analytics-widget.ts`).
 * - `forbidden`: the server would not let this user read the history (D6).
 * - `error`: anything else: a 500, a network failure, a response not in the expected shape, an invalid range.
 */
export type AnalyticsAnswer<T> =
  | { readonly kind: 'ready'; readonly data: T }
  | { readonly kind: 'forbidden' }
  | { readonly kind: 'error' };

const FORBIDDEN: AnalyticsAnswer<never> = { kind: 'forbidden' };
const ERROR: AnalyticsAnswer<never> = { kind: 'error' };

/**
 * The passthrough refuses an index the caller may not read with **400**, not 403, and a Java exception message
 * (`java.lang.IllegalArgumentException: Invalid index submitted: audit`), as the beta server answers a non-admin.
 * That 400, and a plain 403, mean "not allowed"; any other 400 is a broken request and stays an error.
 */
export function isAnalyticsRefusal(error: unknown): boolean {
  if (!(error instanceof HttpErrorResponse)) return false;
  if (error.status === 403) return true;
  if (error.status !== 400) return false;
  const body: unknown = error.error;
  const message =
    typeof body === 'string'
      ? body
      : typeof body === 'object' &&
          body !== null &&
          typeof (body as { message?: unknown }).message === 'string'
        ? (body as { message: string }).message
        : '';
  return message.includes('Invalid index submitted');
}

function toAnswer<T>(read: (response: unknown) => T | null) {
  return (source: Observable<unknown>): Observable<AnalyticsAnswer<T>> =>
    source.pipe(
      map((response): AnalyticsAnswer<T> => {
        const data = read(response);
        return data === null ? ERROR : { kind: 'ready', data };
      }),
      catchError((error: unknown) => of(isAnalyticsRefusal(error) ? FORBIDDEN : ERROR)),
    );
}

/**
 * The Administration > Analytics numbers (NXSAT-946), one method per widget, each one request (top downloads: two)
 * with Web UI's query (`analytics-queries.ts`). Each answer is for the range it was asked with; dropping an answer
 * the range has moved past is `analyticsWidget`'s job (`switchMap`).
 *
 * The page is administrators only (route guard); the server's own refusal is the backstop, reported as `forbidden`.
 */
@Injectable({ providedIn: 'root' })
export class AnalyticsDataService {
  private readonly api = inject(NuxeoApiBase);
  /** The zone days and hours are read in: the browser's (user decision, 2026-12-30). */
  zone: AnalyticsZone = browserAnalyticsZone();

  private search<T>(
    range: AnalyticsRange,
    build: (r: AnalyticsRange, z: AnalyticsZone) => AnalyticsSearchRequest,
    read: (response: unknown) => T | null,
  ): Observable<AnalyticsAnswer<T>> {
    // An invalid range never reaches the server (the page validates first; this is the backstop).
    if (!isValidAnalyticsRange(range)) return of(ERROR);
    const { index, body } = build(range, this.zone);
    return this.api.post<unknown>(`/nuxeo/site/es/${index}/_search`, body).pipe(toAnswer(read));
  }

  /**
   * R0: every document in the repository, whatever the range. Not range-bound, so no range to check; not one of
   * Web UI's queries (see `analyticsQueries.documentTotal`).
   */
  documentTotal(): Observable<AnalyticsAnswer<number>> {
    const { index, body } = analyticsQueries.documentTotal();
    return this.api
      .post<unknown>(`/nuxeo/site/es/${index}/_search`, body)
      .pipe(toAnswer(readDocumentCount));
  }

  /** R1: documents created in the range. */
  documentCount(range: AnalyticsRange): Observable<AnalyticsAnswer<number>> {
    return this.search(range, analyticsQueries.documentCount, readDocumentCount);
  }

  /** R2: the 10 most common document types. */
  documentTypes(range: AnalyticsRange): Observable<AnalyticsAnswer<AnalyticsGroups>> {
    return this.search(range, analyticsQueries.documentTypes, readGroups);
  }

  /** R3: files by MIME type (raw MIME types; grouping them is the tab's). */
  mimeTypes(range: AnalyticsRange): Observable<AnalyticsAnswer<AnalyticsGroups>> {
    return this.search(range, analyticsQueries.mimeTypes, readGroups);
  }

  /**
   * R4: the most downloaded documents that still resolve, in rank order, with their titles (Q23). The ranking asks
   * for 20 ids; the title lookup returns only documents this user can read, so deleted and unreadable ones drop
   * out. The tab shows the first 5.
   */
  topDownloads(range: AnalyticsRange): Observable<AnalyticsAnswer<readonly AnalyticsDownload[]>> {
    return this.search(range, analyticsQueries.topDownloads, readGroups).pipe(
      switchMap((ranking) => {
        if (ranking.kind !== 'ready') return of(ranking);
        const ranked = ranking.data.groups.filter((g) => isDocumentId(g.key));
        if (ranked.length === 0)
          return of<AnalyticsAnswer<readonly AnalyticsDownload[]>>({ kind: 'ready', data: [] });
        const query = topDownloadsLookupQuery(ranked.map((g) => g.key));
        return this.api
          .nxqlSearch(query, ranked.length)
          .pipe(toAnswer((lookup) => joinDownloads(ranked, lookup)));
      }),
    );
  }

  /** R5: the 10 users who created the most documents. */
  topCreators(range: AnalyticsRange): Observable<AnalyticsAnswer<AnalyticsGroups>> {
    return this.search(range, analyticsQueries.topCreators, readGroups);
  }

  /** R6: documents created per day, week or month, by the range's length (Q18a). */
  createdOverTime(range: AnalyticsRange): Observable<AnalyticsAnswer<AnalyticsSeries>> {
    const interval = isValidAnalyticsRange(range) ? analyticsInterval(range) : 'day';
    return this.search(
      range,
      (r, z) => analyticsQueries.createdOverTime(r, z, interval),
      (res) => readSeries(res, range, interval),
    );
  }

  /** R7: documents modified per day, week or month, by the range's length (Q18a). */
  modifiedOverTime(range: AnalyticsRange): Observable<AnalyticsAnswer<AnalyticsSeries>> {
    const interval = isValidAnalyticsRange(range) ? analyticsInterval(range) : 'day';
    return this.search(
      range,
      (r, z) => analyticsQueries.modifiedOverTime(r, z, interval),
      (res) => readSeries(res, range, interval),
    );
  }

  /** S1: searches per page provider. The empty key is a real group (searches with no provider name). */
  searchesByProvider(range: AnalyticsRange): Observable<AnalyticsAnswer<AnalyticsGroups>> {
    return this.search(range, analyticsQueries.searchesByProvider, readGroups);
  }

  /** S2: searches per hour of the day, 24 totals in the browser's zone. */
  searchesPerHour(
    range: AnalyticsRange,
  ): Observable<AnalyticsAnswer<{ counts: readonly number[]; total: number }>> {
    return this.search(range, analyticsQueries.searchesPerHour, readHoursOfDay);
  }

  /** S3: the most searched full-text terms (raw, as Web UI; the page is admins only). */
  topSearchTerms(range: AnalyticsRange): Observable<AnalyticsAnswer<AnalyticsGroups>> {
    return this.search(range, analyticsQueries.topSearchTerms, readGroups);
  }

  /** S4: searches by number of results, in Web UI's ranges. */
  searchesByResultCount(range: AnalyticsRange): Observable<AnalyticsAnswer<AnalyticsGroups>> {
    return this.search(range, analyticsQueries.searchesByResultCount, readRanges);
  }

  /** S5: searches by the page of results viewed, in Web UI's ranges. */
  searchesByPage(range: AnalyticsRange): Observable<AnalyticsAnswer<AnalyticsGroups>> {
    return this.search(range, analyticsQueries.searchesByPage, readRanges);
  }

  /**
   * S6: the most used search filters, as raw field ids (labels and hiding are the Search tab's, Q25). One search can
   * use several filters, so the total counts filter uses, not searches.
   */
  topFilters(range: AnalyticsRange): Observable<AnalyticsAnswer<AnalyticsGroups>> {
    return this.search(range, analyticsQueries.topFilters, readGroups);
  }

  /** W1: the workflow models, for the Workflow tab's select. Not range-bound. */
  workflowModels(): Observable<AnalyticsAnswer<readonly AnalyticsWorkflowModel[]>> {
    return this.api.get<unknown>('/nuxeo/api/v1/workflowModel').pipe(toAnswer(readWorkflowModels));
  }

  /** W2: average duration of one model's finished workflows, in milliseconds (`null`: none finished). */
  workflowDuration(
    range: AnalyticsRange,
    model: string,
  ): Observable<AnalyticsAnswer<{ averageMs: number | null }>> {
    if (!model) return of(ERROR);
    return this.search(
      range,
      (r, z) => analyticsQueries.workflowDuration(r, z, model),
      readWorkflowDuration,
    );
  }

  /** W3: who started workflows of one model. */
  workflowInitiators(
    range: AnalyticsRange,
    model: string,
  ): Observable<AnalyticsAnswer<AnalyticsGroups>> {
    if (!model) return of(ERROR);
    return this.search(
      range,
      (r, z) => analyticsQueries.workflowInitiators(r, z, model),
      readGroups,
    );
  }

  /** W4: tasks ended per user, then per task (task names are message keys). */
  workflowActions(
    range: AnalyticsRange,
    model: string,
  ): Observable<AnalyticsAnswer<{ actors: readonly AnalyticsActorTasks[]; total: number }>> {
    if (!model) return of(ERROR);
    return this.search(
      range,
      (r, z) => analyticsQueries.workflowActions(r, z, model),
      readActorTasks,
    );
  }

  /** W5: average task duration per user, in milliseconds. */
  workflowTaskDuration(
    range: AnalyticsRange,
    model: string,
  ): Observable<AnalyticsAnswer<{ actors: readonly AnalyticsActorDuration[] }>> {
    if (!model) return of(ERROR);
    return this.search(
      range,
      (r, z) => analyticsQueries.workflowTaskDuration(r, z, model),
      readActorDurations,
    );
  }
}
