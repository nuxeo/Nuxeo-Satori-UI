import { provideHttpClient, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

  describe('getFavorites', () => {
    const FAVORITES_URL = '/nuxeo/api/v1/search/lang/NXQL/execute';
    const MEMBERS_URL = '/nuxeo/api/v1/search/pp/default_content_collection/execute';

    it('is empty when the user has no favourites collection', async () => {
      const pending = firstValueFrom(service.getFavorites('jdoe'));
      httpMock.expectOne((req) => req.url === FAVORITES_URL).flush({ entries: [] });

      expect(await pending).toMatchObject({ entries: [], totalSize: 0 });
    });

    it('reads the first page of the collection, without each file’s size, by default', async () => {
      const pending = firstValueFrom(service.getFavorites('jdoe', 20));
      httpMock.expectOne((req) => req.url === FAVORITES_URL).flush({ entries: [{ uid: 'fav-1' }] });

      const members = httpMock.expectOne((req) => req.url === MEMBERS_URL);
      expect(members.request.params.get('queryParams')).toBe('fav-1');
      expect(members.request.params.get('pageSize')).toBe('20');
      expect(members.request.params.get('currentPageIndex')).toBe('0');
      expect(members.request.headers.get('properties')).toBe('dublincore');
      members.flush({ entries: [{ uid: 'a' }], totalSize: 1 });

      expect(await pending).toMatchObject({ totalSize: 1 });
    });

    it('reads another page, with each file’s size, when told to', async () => {
      const pending = firstValueFrom(
        service.getFavorites('jdoe', 50, { pageIndex: 2, withFile: true }),
      );
      httpMock.expectOne((req) => req.url === FAVORITES_URL).flush({ entries: [{ uid: 'fav-1' }] });

      const members = httpMock.expectOne((req) => req.url === MEMBERS_URL);
      expect(members.request.params.get('currentPageIndex')).toBe('2');
      expect(members.request.headers.get('properties')).toBe('dublincore,file');
      members.flush({ entries: [], totalSize: 120 });

      expect(await pending).toMatchObject({ totalSize: 120 });
    });
  });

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

  describe('getCollectionMembers', () => {
    const URL = '/nuxeo/api/v1/search/pp/default_content_collection/execute';

    it('reads the members with their dublincore properties by default', async () => {
      const pending = firstValueFrom(service.getCollectionMembers('col-1', 25));
      const req = httpMock.expectOne((r) => r.url === URL);
      expect(req.request.params.get('queryParams')).toBe('col-1');
      expect(req.request.params.get('pageSize')).toBe('25');
      expect(req.request.headers.get('properties')).toBe('dublincore');
      expect(req.request.headers.has('enrichers.document')).toBe(false);
      req.flush({ entries: [], totalSize: 0 });
      await pending;
    });

    it('also asks for each member’s size and folder trail when the page shows its location', async () => {
      const pending = firstValueFrom(
        service.getCollectionMembers('col-1', 50, undefined, { withLocation: true }),
      );
      const req = httpMock.expectOne((r) => r.url === URL);
      expect(req.request.headers.get('properties')).toBe('dublincore,file');
      expect(req.request.headers.get('enrichers.document')).toBe('breadcrumb');
      req.flush({ entries: [], totalSize: 0 });
      await pending;
    });
  });

  describe('findFiles', () => {
    const URL = '/nuxeo/api/v1/search/lang/NXQL/execute';
    const queryOf = (r: { params: { get(name: string): string | null } }): string =>
      r.params.get('query') ?? '';

    /**
     * A search with text first asks which folders have that name; this answers it (with `folders`)
     * and returns the request for the files, which is made once the folders are known.
     */
    function fileRequest(folders: { path: string }[] = []) {
      for (const asked of httpMock.match(
        (r) => r.url === URL && queryOf(r).includes("ecm:mixinType = 'Folderish'"),
      )) {
        asked.flush({ entries: folders, totalSize: folders.length });
      }
      return httpMock.expectOne(
        (r) => r.url === URL && !queryOf(r).includes("ecm:mixinType = 'Folderish'"),
      );
    }

    it('asks for files by title, with each one’s folder trail, in title order', async () => {
      const pending = firstValueFrom(service.findFiles('logo'));
      const req = fileRequest();
      const query = req.request.params.get('query') ?? '';
      expect(query).toContain("ecm:mixinType != 'Folderish'");
      expect(query).toContain('ecm:isTrashed = 0');
      expect(query).toContain("ecm:mixinType != 'NotCollectionMember'");
      expect(query).toContain("dc:title LIKE '%logo%'");
      expect(query).toContain("dc:title LIKE '%LOGO%'");
      expect(query).toContain("dc:title LIKE '%Logo%'");
      expect(query).toContain('ORDER BY dc:title');
      expect(req.request.headers.get('enrichers.document')).toBe('breadcrumb');
      req.flush({ entries: [{ uid: 'a' }], totalSize: 1 });
      expect(await pending).toEqual([{ uid: 'a' }]);
    });

    it('leaves out the excluded files and reads on until a page of others is found', async () => {
      const pending = firstValueFrom(service.findFiles('x', new Set(['m1', 'm2']), 2));
      fileRequest().flush({
        entries: [{ uid: 'm1' }, { uid: 'm2' }],
        isNextPageAvailable: true,
      });
      httpMock
        .expectOne((r) => r.url === URL && r.params.get('currentPageIndex') === '1')
        .flush({ entries: [{ uid: 'a' }, { uid: 'b' }], isNextPageAvailable: true });

      // Two others were found, so it stops without asking for a third page.
      expect(await pending).toEqual([{ uid: 'a' }, { uid: 'b' }]);
      httpMock.expectNone((r) => r.params.get('currentPageIndex') === '2');
    });

    it('also finds files inside a folder whose name matches, by asking for the folders first', async () => {
      const pending = firstValueFrom(service.findFiles('Legal'));
      const folderRequest = httpMock.expectOne(
        (r) => r.url === URL && queryOf(r).includes("ecm:mixinType = 'Folderish'"),
      );
      expect(queryOf(folderRequest.request)).toContain("dc:title LIKE '%Legal%'");
      expect(folderRequest.request.params.get('pageSize')).toBe('10');
      folderRequest.flush({
        entries: [{ path: '/default-domain/workspaces/Legal' }, { path: "/default-domain/O'Neil" }],
        totalSize: 2,
      });

      const req = httpMock.expectOne((r) => r.url === URL);
      expect(queryOf(req.request)).toContain(
        "OR ecm:path STARTSWITH '/default-domain/workspaces/Legal' OR ecm:path STARTSWITH '/default-domain/O\\'Neil')",
      );
      req.flush({ entries: [{ uid: 'contract' }], totalSize: 1 });
      expect(await pending).toEqual([{ uid: 'contract' }]);
    });

    it('searches by name alone when the folder search fails', async () => {
      const pending = firstValueFrom(service.findFiles('Legal'));
      httpMock
        .expectOne((r) => r.url === URL && queryOf(r).includes("ecm:mixinType = 'Folderish'"))
        .flush('down', { status: 500, statusText: 'Server Error' });

      const req = httpMock.expectOne((r) => r.url === URL);
      expect(queryOf(req.request)).not.toContain('STARTSWITH');
      req.flush({ entries: [{ uid: 'a' }], totalSize: 1 });
      expect(await pending).toEqual([{ uid: 'a' }]);
    });

    it('asks for no folders when nothing is typed', async () => {
      const pending = firstValueFrom(service.findFiles('  '));
      const req = httpMock.expectOne((r) => r.url === URL);
      expect(queryOf(req.request)).not.toContain("ecm:mixinType = 'Folderish'");
      req.flush({ entries: [], totalSize: 0 });
      await pending;
    });

    it('lists every file when nothing is typed', async () => {
      const pending = firstValueFrom(service.findFiles('   '));
      const req = fileRequest();
      expect(req.request.params.get('query')).not.toContain('LIKE');
      req.flush({ entries: [], totalSize: 0 });
      await pending;
    });

    it('escapes quotes and backslashes, so a name cannot break out of the query', async () => {
      const pending = firstValueFrom(service.findFiles("O'Brien \\ 'x"));
      const req = fileRequest();
      expect(req.request.params.get('query')).toContain("LIKE '%O\\'Brien \\\\ \\'x%'");
      req.flush({ entries: [], totalSize: 0 });
      await pending;
    });

    it('matches % and _ as themselves, not as wildcards', async () => {
      const pending = firstValueFrom(service.findFiles('100%_a'));
      const req = fileRequest();
      expect(req.request.params.get('query')).toContain("LIKE '%100\\%\\_a%'");
      req.flush({ entries: [], totalSize: 0 });
      await pending;
    });

    it('also asks the title’s full-text index for every typed word, which ignores case', async () => {
      const pending = firstValueFrom(service.findFiles('INVOICE contract-2026'));
      const req = fileRequest();
      // The words as typed, and the same with the last one as a prefix, for a word still being typed.
      expect(req.request.params.get('query')).toContain(
        "OR ecm:fulltext.dc:title = 'INVOICE contract 2026' OR ecm:fulltext.dc:title = 'INVOICE contract 2026*')",
      );
      req.flush({ entries: [], totalSize: 0 });
      await pending;
    });

    it('asks the full-text index for nothing when only symbols are typed', async () => {
      const pending = firstValueFrom(service.findFiles('%'));
      const req = fileRequest();
      expect(req.request.params.get('query')).not.toContain('ecm:fulltext');
      req.flush({ entries: [], totalSize: 0 });
      await pending;
    });
  });

  describe('getSummaries', () => {
    it('reads every page, so collections beyond the first page are not dropped', async () => {
      const pending = firstValueFrom(service.getSummaries(2));
      const first = httpMock.expectOne(
        (r) => r.url.endsWith('/search/lang/NXQL/execute') && !r.params.has('currentPageIndex'),
      );
      first.flush({
        entries: [
          { uid: 'c1', title: 'One', properties: {} },
          { uid: 'c2', title: 'Two', properties: {} },
        ],
        isNextPageAvailable: true,
      });
      const second = httpMock.expectOne(
        (r) =>
          r.url.endsWith('/search/lang/NXQL/execute') && r.params.get('currentPageIndex') === '1',
      );
      second.flush({
        entries: [{ uid: 'c3', title: 'Three', properties: {} }],
        isNextPageAvailable: false,
      });

      expect((await pending).map((summary) => summary.uid)).toEqual(['c1', 'c2', 'c3']);
    });

    it('reads every collection in one request, with member ids and ACLs', async () => {
      const pending = firstValueFrom(service.getSummaries());
      const req = httpMock.expectOne((r) => r.url.endsWith('/search/lang/NXQL/execute'));
      expect(req.request.params.get('query')).toContain('FROM Collection');
      expect(req.request.params.get('query')).toContain('ORDER BY dc:modified DESC');
      expect(req.request.headers.get('properties')).toBe('dublincore,collection');
      expect(req.request.headers.get('enrichers.document')).toBe('acls,permissions');
      req.flush({
        entries: [
          {
            uid: 'c1',
            title: 'Brand assets',
            lastModified: '2026-12-01T10:00:00Z',
            properties: {
              'collection:documentIds': ['a', 'b', 'c'],
              'dc:modified': '2026-12-02T10:00:00Z',
              'dc:creator': 'jane',
            },
          },
          { uid: 'c2', title: 'Empty', lastModified: '2026-11-01T00:00:00Z', properties: {} },
        ],
      });

      const summaries = await pending;
      expect(summaries[0]).toMatchObject({
        uid: 'c1',
        title: 'Brand assets',
        itemCount: 3,
        memberIds: ['a', 'b', 'c'],
        modified: '2026-12-02T10:00:00Z',
        creator: 'jane',
      });
      // A collection with no members has no `collection:documentIds` at all.
      expect(summaries[1]).toMatchObject({ itemCount: 0, memberIds: [] });
      expect(summaries[1].modified).toBe('2026-11-01T00:00:00Z');
    });
  });

  describe('removeMembers', () => {
    it('removes each document with Collection.RemoveFromCollection', async () => {
      const pending = firstValueFrom(service.removeMembers('col', ['a', 'b']));
      for (const uid of ['a', 'b']) {
        const req = httpMock.expectOne(
          `/nuxeo/api/v1/id/${uid}/@op/Collection.RemoveFromCollection`,
        );
        expect(req.request.body.params).toEqual({ collection: 'col' });
        req.flush({});
      }
      await pending;
    });

    it('makes no request for an empty list', async () => {
      await firstValueFrom(service.removeMembers('col', []));
      httpMock.expectNone(() => true);
      expect(service.changes().size).toBe(0);
    });

    it('fails as a whole when one removal fails, and records no change, so no Undo is offered for half a change', async () => {
      const pending = firstValueFrom(service.removeMembers('col', ['a', 'b']));
      httpMock
        .expectOne('/nuxeo/api/v1/id/a/@op/Collection.RemoveFromCollection')
        .flush('no', { status: 403, statusText: 'Forbidden' });
      httpMock.match('/nuxeo/api/v1/id/b/@op/Collection.RemoveFromCollection');
      await expect(pending).rejects.toMatchObject({ status: 403 });
      expect(service.changes().size).toBe(0);
    });
  });

  describe('a removal that stops part way', () => {
    it('fails, and still records the change, because the first document is out of the collection', async () => {
      const pending = firstValueFrom(service.removeMembers('col', ['a', 'b']));
      httpMock.expectOne('/nuxeo/api/v1/id/a/@op/Collection.RemoveFromCollection').flush({});
      await Promise.resolve();
      httpMock
        .expectOne('/nuxeo/api/v1/id/b/@op/Collection.RemoveFromCollection')
        .flush('no', { status: 403, statusText: 'Forbidden' });

      await expect(pending).rejects.toMatchObject({ status: 403 });
      expect(service.changes().get('col')).toBe(1);
    });
  });

  describe('removed', () => {
    it('remembers each collection deleted, so a listing still showing it can leave it out', () => {
      expect(service.removed().size).toBe(0);

      service.recordRemoval('col-a');
      service.recordRemoval('col-b');
      service.recordRemoval('col-a');

      expect([...service.removed()].sort()).toEqual(['col-a', 'col-b']);
    });
  });

  describe('removed, once the index has caught up', () => {
    afterEach(() => vi.useRealTimers());

    it('forgets a deleted collection after a while, so one restored from the trash is not hidden', () => {
      vi.useFakeTimers();
      service.recordRemoval('col-a');
      expect(service.removed().has('col-a')).toBe(true);

      vi.advanceTimersByTime(61_000);

      expect(service.removed().has('col-a')).toBe(false);
    });
  });

  describe('changes', () => {
    it('counts each recorded change, so the latest sorts first', () => {
      expect(service.changes().size).toBe(0);

      service.recordChange('col-a');
      service.recordChange('col-b');
      service.recordChange('col-a');

      expect(service.changes().get('col-b')).toBe(2);
      expect(service.changes().get('col-a')).toBe(3);
    });

    it('records a removal and a property update once they have succeeded', async () => {
      const removed = firstValueFrom(service.removeMembers('col-a', ['x']));
      httpMock.expectOne('/nuxeo/api/v1/id/x/@op/Collection.RemoveFromCollection').flush({});
      await removed;

      const renamed = firstValueFrom(service.updateProperties('col-b', { 'dc:title': 'New' }));
      httpMock.expectOne('/nuxeo/api/v1/id/col-b').flush({ uid: 'col-b' });
      await renamed;

      expect(service.changes().get('col-a')).toBe(1);
      expect(service.changes().get('col-b')).toBe(2);
    });
  });
});
