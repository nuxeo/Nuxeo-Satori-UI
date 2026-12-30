import { Injectable, inject } from '@angular/core';
import {
  Observable,
  catchError,
  concatMap,
  forkJoin,
  from,
  map,
  of,
  shareReplay,
  switchMap,
  toArray,
} from 'rxjs';

import type { NxsProcess, NxsProcessStatus } from '@nuxeo/satori-platform/components';
import {
  BrowseService,
  DirectoryService,
  DocumentDetailService,
  NuxeoApiBase,
  TagService,
  WorkflowService,
  escapeNxqlLiteral,
  type DirectoryEntry,
  type L10nDirectoryEntry,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';

import type { AttachmentMatch } from './details-view';

/** A process linked to a document, before its name is translated. */
export interface DetailsProcess {
  readonly id: string;
  /** Nuxeo's title for it: usually an i18n key such as `wf.serialDocumentReview.SerialDocumentReview`. */
  readonly title: string;
  readonly status: NxsProcess['status'];
}

/** What an upload of several files did: those attached, in order, and the one that failed, if any. */
export interface AttachResult {
  readonly attached: readonly File[];
  readonly failed: File | null;
}

/** What a Save did after its properties were stored: the tags Nuxeo would not add or take off. */
export interface DetailsSaveResult {
  readonly failedTags: readonly string[];
}

/** How many finished processes the section lists: the newest first. */
export const FINISHED_PROCESS_LIMIT = 20;

const FINISHED_STATES: ReadonlySet<string> = new Set(['done', 'canceled']);

/**
 * The reads the Properties panel needs beyond the document itself: a folder's item count, the
 * processes a document takes part in, and the category vocabulary.
 */
@Injectable({ providedIn: 'root' })
export class DetailsPanelData {
  private readonly api = inject(NuxeoApiBase);
  private readonly workflows = inject(WorkflowService);
  private readonly directories = inject(DirectoryService);
  private readonly detail = inject(DocumentDetailService);
  private readonly browse = inject(BrowseService);
  private readonly tags = inject(TagService);

  private subjectEntries: Observable<readonly L10nDirectoryEntry[]> | null = null;
  private coverageEntries: Observable<readonly L10nDirectoryEntry[]> | null = null;
  private natureEntries = new Map<string, Observable<readonly DirectoryEntry[]>>();

  /**
   * How many items a folder holds, counted the way Browse lists them: not trashed, not hidden in
   * navigation (so a Domain's system containers do not count), and not a version. In the search
   * index a version carries its live document's `ecm:parentId`, so without that a folder holding one
   * Note (Nuxeo versions a Note when it is created) counted 2 (NXSAT-912 ST8, measured against Docker
   * Nuxeo). Proxies stay: a section lists them. One row is asked for; the NXQL endpoint's
   * `resultsCount` is the exact total (measured: 35 at page size 1 and 35 rows listed).
   */
  contentsCount(folderUid: string): Observable<number> {
    const query =
      `SELECT * FROM Document WHERE ecm:parentId = '${escapeNxqlLiteral(folderUid)}' ` +
      `AND ecm:isTrashed = 0 AND ecm:isVersion = 0 AND ecm:mixinType != 'HiddenInNavigation'`;
    return this.api
      .nxqlSearch(query, 1, { properties: 'dublincore' })
      .pipe(map((list) => list.resultsCount ?? list.totalSize ?? list.entries.length));
  }

  /**
   * The processes a document takes part in: running first (Nuxeo's `@workflow` on the document),
   * then finished ones (an NXQL read of `DocumentRoute` instances naming it in
   * `docri:participatingDocuments`), newest first. A failed half leaves the other, so a reader
   * who may not read finished route instances still sees the running ones.
   */
  processes(documentUid: string): Observable<readonly DetailsProcess[]> {
    const running = this.workflows.getDocumentWorkflows(documentUid).pipe(
      map((entries) =>
        entries.map((wf): DetailsProcess => ({ id: wf.id, title: wf.title, status: 'running' })),
      ),
      catchError(() => of<DetailsProcess[]>([])),
    );
    const query =
      `SELECT * FROM DocumentRoute WHERE docri:participatingDocuments = '${escapeNxqlLiteral(documentUid)}' ` +
      `AND ecm:currentLifeCycleState IN ('done', 'canceled') ORDER BY dc:modified DESC`;
    const finished = this.api
      .nxqlSearch(query, FINISHED_PROCESS_LIMIT, { properties: 'dublincore' })
      .pipe(
        map((list) =>
          list.entries
            .filter((route) => FINISHED_STATES.has(route.state ?? ''))
            .map((route): DetailsProcess => ({
              id: route.uid,
              title: route.title,
              status: route.state as NxsProcessStatus,
            })),
        ),
        catchError(() => of<DetailsProcess[]>([])),
      );
    return forkJoin([running, finished]).pipe(
      map(([now, before]) => {
        const seen = new Set(now.map((process) => process.id));
        return [...now, ...before.filter((process) => !seen.has(process.id))];
      }),
    );
  }

  /** The category (`l10nsubjects`) entries, both levels, read once and shared. */
  subjects(): Observable<readonly L10nDirectoryEntry[]> {
    this.subjectEntries ??= this.directories.getAllL10nEntries('l10nsubjects').pipe(
      catchError(() => {
        // Not kept: a later panel tries again rather than showing raw IDs for the session.
        this.subjectEntries = null;
        return of<L10nDirectoryEntry[]>([]);
      }),
      shareReplay({ bufferSize: 1, refCount: false }),
    );
    return this.subjectEntries;
  }

  /** The Coverage (`l10ncoverage`) entries, both levels, read once and shared, as `subjects`. */
  coverages(): Observable<readonly L10nDirectoryEntry[]> {
    this.coverageEntries ??= this.directories.getAllL10nEntries('l10ncoverage').pipe(
      catchError(() => {
        this.coverageEntries = null;
        return of<L10nDirectoryEntry[]>([]);
      }),
      shareReplay({ bufferSize: 1, refCount: false }),
    );
    return this.coverageEntries;
  }

  /**
   * The Nature vocabulary's entries with their labels in `lang`, read once per language and shared.
   * Its stored labels are message keys (`label.directories.nature.article`); the server's
   * suggestion answer carries them translated, as the Edit dialog's Nature field shows them.
   */
  natures(lang: string): Observable<readonly DirectoryEntry[]> {
    let entries = this.natureEntries.get(lang);
    if (!entries) {
      entries = this.directories.getEntries('nature', lang).pipe(
        catchError(() => {
          this.natureEntries.delete(lang);
          return of<DirectoryEntry[]>([]);
        }),
        shareReplay({ bufferSize: 1, refCount: false }),
      );
      this.natureEntries.set(lang, entries);
    }
    return entries;
  }

  /**
   * Takes files out of `files:files`, found by name and digest in a fresh read rather than by the
   * position the panel saw: `DocumentDetailService.removeAttachment` takes an index, and a file
   * attached or removed meanwhile (another tab, another user) would make it remove the wrong one.
   * Each match takes out one file, the first that fits. When none fits (another tab or user took it
   * off already) nothing is written and the answer is `null`, so the panel does not say it removed
   * it. Checked on Docker Nuxeo: sending back the kept entries as read keeps their content and digest.
   */
  removeAttachments(
    uid: string,
    matches: readonly AttachmentMatch[],
  ): Observable<NuxeoDocument | null> {
    return this.api
      .get<NuxeoDocument>(`/nuxeo/api/v1/id/${uid}`, undefined, { properties: 'files' })
      .pipe(
        switchMap((doc) => {
          const files = [...((doc.properties?.['files:files'] as unknown[] | undefined) ?? [])];
          const before = files.length;
          for (const match of matches) {
            const at = files.findIndex((entry) => {
              const blob = (entry as { file?: { name?: unknown; digest?: unknown } | null } | null)
                ?.file;
              return blob?.name === match.name && (blob?.digest ?? '') === match.digest;
            });
            if (at >= 0) files.splice(at, 1);
          }
          // Already gone (another tab or user took it off): nothing to write, and no PUT that would
          // move the document's modification date for no change.
          if (files.length === before) return of(null);
          return this.api.put<NuxeoDocument>(
            `/nuxeo/api/v1/id/${uid}`,
            { 'entity-type': 'document', uid, properties: { 'files:files': files } },
            { 'Content-Type': 'application/json' },
          );
        }),
      );
  }

  /**
   * Attaches files one after another, so `files:files` keeps the order they were given in. Stops at
   * the first that fails and says which, so the panel knows what did go in (and what Undo removes).
   */
  attach(uid: string, files: readonly File[]): Observable<AttachResult> {
    return files.reduce<Observable<AttachResult>>(
      (chain, file) =>
        chain.pipe(
          switchMap((result) =>
            result.failed
              ? of(result)
              : this.detail.uploadAttachment(uid, file).pipe(
                  map((): AttachResult => ({ attached: [...result.attached, file], failed: null })),
                  catchError(() => of<AttachResult>({ attached: result.attached, failed: file })),
                ),
          ),
        ),
      of<AttachResult>({ attached: [], failed: null }),
    );
  }

  /**
   * A Save from the panel's Edit: the changed properties in one PUT, then each tag added or taken
   * off. The PUT failing fails the whole Save and nothing else is sent, so the draft can be kept
   * and tried again. A tag failing does not undo the properties stored before it: the result names
   * it, and the others still go.
   */
  save(
    uid: string,
    properties: Readonly<Record<string, unknown>>,
    tagsAdded: readonly string[],
    tagsRemoved: readonly string[],
  ): Observable<DetailsSaveResult> {
    const stored = Object.keys(properties).length
      ? this.browse.updateDocument(uid, { ...properties }).pipe(map(() => undefined))
      : of(undefined);
    const tagWrites = [
      ...tagsRemoved.map((label) => ({ label, write: () => this.tags.removeTag(uid, label) })),
      ...tagsAdded.map((label) => ({ label, write: () => this.tags.addTag(uid, label) })),
    ];
    return stored.pipe(
      switchMap(() =>
        tagWrites.length
          ? from(tagWrites).pipe(
              concatMap(({ label, write }) =>
                write().pipe(
                  map(() => null),
                  catchError(() => of(label)),
                ),
              ),
              toArray(),
              map((labels) => ({
                failedTags: labels.filter((label): label is string => label !== null),
              })),
            )
          : of({ failedTags: [] }),
      ),
    );
  }
}
