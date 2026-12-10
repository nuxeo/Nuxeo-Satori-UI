import { provideHttpClient, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { NUXEO_API_ORIGIN } from '../nuxeo-api.config';
import { TrashService } from './trash.service';

/**
 * The query these tests assert is the one Nuxeo parses, so the expectations were
 * checked against a live server rather than derived from the grammar:
 *
 * - `dc:title = 'O\'Brien'` → HTTP 200
 * - `dc:title = 'O''Brien'` → HTTP 400, `Invalid token <Brien> at offset 49`
 *
 * The injection payload below returned 193 documents against the same server while
 * the un-injected term returned 0, defeating the `ecm:isTrashed = 1` filter the
 * clause list opens with.
 */
describe('TrashService', () => {
  let service: TrashService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
        { provide: NUXEO_API_ORIGIN, useValue: '' },
      ],
    });

    service = TestBed.inject(TrashService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  function flushSearch(): string {
    const req = httpMock.expectOne((r) => r.url.endsWith('/nuxeo/api/v1/search/lang/NXQL/execute'));
    const query = req.request.params.get('query') ?? '';
    req.flush({ entries: [], totalSize: 0 });
    return query;
  }

  describe('permanentlyDelete', () => {
    it('deletes a document that is still in the trash', () => {
      let done = false;
      service.permanentlyDelete('doc-1').subscribe(() => (done = true));

      httpMock.expectOne((r) => r.method === 'GET').flush({ uid: 'doc-1', isTrashed: true });
      httpMock.expectOne((r) => r.method === 'DELETE').flush(null);

      expect(done).toBe(true);
    });

    it('leaves a document alone that was restored since it was selected', () => {
      let failure: unknown = null;
      service.permanentlyDelete('doc-1').subscribe({ error: (e: unknown) => (failure = e) });

      httpMock.expectOne((r) => r.method === 'GET').flush({ uid: 'doc-1', isTrashed: false });

      httpMock.expectNone((r) => r.method === 'DELETE');
      expect((failure as Error).message).toContain('no longer in the trash');
    });

    it('does not delete when the document cannot be read', () => {
      let failed = false;
      service.permanentlyDelete('doc-1').subscribe({ error: () => (failed = true) });

      httpMock
        .expectOne((r) => r.method === 'GET')
        .flush('gone', { status: 404, statusText: 'Not Found' });

      httpMock.expectNone((r) => r.method === 'DELETE');
      expect(failed).toBe(true);
    });
  });

  describe('searchTrash escapes every user-supplied literal', () => {
    it('escapes an apostrophe in the full-text term', () => {
      service.searchTrash({ fullText: "O'Brien" }).subscribe();

      expect(flushSearch()).toContain(String.raw`ecm:fulltext = 'O\'Brien'`);
    });

    it('keeps an injected clause inside the literal instead of lifting it to top level', () => {
      service
        .searchTrash({ fullText: "zzznope' OR ecm:uuid IS NOT NULL OR dc:title = 'q" })
        .subscribe();

      const query = flushSearch();

      expect(query).toContain(
        String.raw`ecm:fulltext = 'zzznope\' OR ecm:uuid IS NOT NULL OR dc:title = \'q'`,
      );
      // The hygiene filter the payload exists to escape is still the only top-level
      // condition alongside the mixin filter and the term.
      expect(query).toBe(
        String.raw`SELECT * FROM Document WHERE ecm:isTrashed = 1 AND ecm:mixinType != 'HiddenInNavigation' AND ecm:fulltext = 'zzznope\' OR ecm:uuid IS NOT NULL OR dc:title = \'q' ORDER BY dc:created DESC`,
      );
    });

    it('escapes a backslash before the quote it would otherwise re-open', () => {
      service.searchTrash({ fullText: String.raw`c:\temp\' OR 1 = 1 OR '` }).subscribe();

      expect(flushSearch()).toContain(String.raw`ecm:fulltext = 'c:\\temp\\\' OR 1 = 1 OR \''`);
    });

    it('escapes the path filter', () => {
      service.searchTrash({ path: "/ws/o'brien" }).subscribe();

      expect(flushSearch()).toContain(String.raw`ecm:path STARTSWITH '/ws/o\'brien'`);
    });

    it('escapes the author filter', () => {
      service.searchTrash({ author: "o'brien" }).subscribe();

      expect(flushSearch()).toContain(String.raw`dc:creator = 'o\'brien'`);
    });

    it('leaves a term with nothing to escape unchanged', () => {
      service.searchTrash({ fullText: 'quarterly report' }).subscribe();

      expect(flushSearch()).toContain("ecm:fulltext = 'quarterly report'");
    });
  });

  it('getPathSuggestions escapes the parent path', () => {
    service.getPathSuggestions("/ws/o'brien/").subscribe();

    expect(flushSearch()).toContain(String.raw`ecm:path STARTSWITH '/ws/o\'brien'`);
  });

  // NXSAT-883: Undo after a restore.
  it('moveToTrash sends the document back to the trash with Document.Trash', () => {
    let result: unknown;
    service.moveToTrash('doc-1').subscribe((doc) => (result = doc));
    const req = httpMock.expectOne((r) =>
      r.url.endsWith('/nuxeo/api/v1/id/doc-1/@op/Document.Trash'),
    );
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ params: {}, context: {} });
    req.flush({ uid: 'doc-1', isTrashed: true });
    expect(result).toEqual({ uid: 'doc-1', isTrashed: true });
  });

  it('moveToTrash passes a refusal on to the caller', () => {
    let status = 0;
    service
      .moveToTrash('doc-1')
      .subscribe({ error: (error: { status: number }) => (status = error.status) });
    httpMock
      .expectOne((r) => r.url.endsWith('/@op/Document.Trash'))
      .flush('Forbidden', { status: 403, statusText: 'Forbidden' });
    expect(status).toBe(403);
  });
});
