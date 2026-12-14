import { provideHttpClient, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { firstValueFrom } from 'rxjs';

import { NUXEO_API_ORIGIN } from '../nuxeo-api.config';
import type { NuxeoDocument } from '../models/document.model';
import { CollectionService } from './collection.service';

describe('CollectionService', () => {
  let service: CollectionService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
        { provide: NUXEO_API_ORIGIN, useValue: '' },
      ],
    });
    service = TestBed.inject(CollectionService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  describe('getById', () => {
    it('asks for the lock and the permissions, so the collection-detail fallback still knows a locked collection and who may unlock it', async () => {
      const pending = firstValueFrom(service.getById('col-1'));
      const req = httpMock.expectOne('/nuxeo/api/v1/id/col-1');
      expect(req.request.headers.get('properties')).toBe('dublincore');
      expect(req.request.headers.get('fetch-document')).toBe('lock');
      // Without the enricher `canShowWriteDocumentAction()` treats the user as a writer.
      expect(req.request.headers.get('enrichers.document')).toBe('permissions');
      req.flush({
        uid: 'col-1',
        type: 'Collection',
        lockOwner: 'alice',
        lockCreated: '2026-10-09T06:34:27.610Z',
      } as NuxeoDocument);
      expect(await pending).toMatchObject({ lockOwner: 'alice' });
    });

    it('propagates a 404 rather than emitting an empty collection', async () => {
      const pending = firstValueFrom(service.getById('ghost'));
      httpMock
        .expectOne('/nuxeo/api/v1/id/ghost')
        .flush('No such document', { status: 404, statusText: 'Not Found' });
      await expect(pending).rejects.toMatchObject({ status: 404 });
    });
  });

  describe('getFavorites', () => {
    const NXQL = '/nuxeo/api/v1/search/lang/NXQL/execute';
    const MEMBERS = '/nuxeo/api/v1/search/pp/default_content_collection/execute';

    /**
     * Answers the lookup the way Nuxeo does when the search index still holds a hit for a deleted
     * Favorites document: the stale hit is counted and takes its slot in the page, then fails to
     * load and is left out of `entries`. Seen on a local Nuxeo for Administrator.
     */
    function answerFromStaleIndex(): void {
      const req = httpMock.expectOne((r) => r.url === NXQL);
      const pageSize = Number(req.request.params.get('pageSize'));
      const hits = [
        { uid: 'stale-favorites', loads: false },
        { uid: 'fav-1', loads: true },
      ];
      const entries = hits
        .slice(0, pageSize)
        .filter((h) => h.loads)
        .map(
          (h) =>
            ({
              uid: h.uid,
              type: 'Favorites',
              path: '/default-domain/UserWorkspaces/Administrator/Favorites',
            }) as NuxeoDocument,
        );
      req.flush({
        entries,
        totalSize: hits.length,
        currentPageSize: entries.length,
        currentPageIndex: 0,
        numberOfPages: Math.ceil(hits.length / pageSize),
      });
    }

    it("still finds the user's Favorites collection when a stale index hit comes before it", async () => {
      const pending = firstValueFrom(service.getFavorites('Administrator', 50));
      answerFromStaleIndex();

      const members = httpMock.expectOne((r) => r.url === MEMBERS);
      expect(members.request.params.get('queryParams')).toBe('fav-1');
      members.flush({
        entries: [{ uid: 'doc-1', type: 'File' } as NuxeoDocument],
        totalSize: 1,
        currentPageSize: 1,
        currentPageIndex: 0,
        numberOfPages: 1,
      });

      expect((await pending).entries.map((d) => d.uid)).toEqual(['doc-1']);
    });
  });
});
