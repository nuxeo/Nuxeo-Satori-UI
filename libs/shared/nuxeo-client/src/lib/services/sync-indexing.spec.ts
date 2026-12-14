import { provideHttpClient, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { type Observable, firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CURRENT_USERNAME } from '../current-user.token';
import { NUXEO_API_ORIGIN } from '../nuxeo-api.config';
import { BrowseService } from './browse.service';
import { DocumentDetailService } from './document-detail.service';

/**
 * NXSAT-867: after an action from the full-screen viewer, the lists behind it read themselves
 * again through NXQL, which OpenSearch answers. Each single-document write asks Nuxeo to index the
 * change before it answers (`nx-es-sync: true`), or that read gets the document as it was: its old
 * title, or still listed once in the trash. Observed against the local stack without it.
 */
describe('single-document writes wait for the search index', () => {
  let http: HttpTestingController;
  let detail: DocumentDetailService;
  let browse: BrowseService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
        { provide: NUXEO_API_ORIGIN, useValue: '' },
        { provide: CURRENT_USERNAME, useValue: () => 'satori-admin' },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    detail = TestBed.inject(DocumentDetailService);
    browse = TestBed.inject(BrowseService);
  });

  afterEach(() => http.verify());

  async function syncs(request: Observable<unknown>, url: string): Promise<string | null> {
    const answered = firstValueFrom(request);
    const req = http.expectOne((candidate) => candidate.url === url);
    const header = req.request.headers.get('nx-es-sync');
    req.flush({ uid: 'doc-1', 'entity-type': 'document' });
    await answered;
    return header;
  }

  it.each([
    ['trash', () => detail.trashDocument('doc-1'), '/nuxeo/api/v1/automation/Document.Trash'],
    ['lock', () => detail.lockDocument('doc-1'), '/nuxeo/api/v1/id/doc-1/@op/Document.Lock'],
    ['unlock', () => detail.unlockDocument('doc-1'), '/nuxeo/api/v1/id/doc-1/@op/Document.Unlock'],
    [
      'add to favourites',
      () => detail.addToFavorites('doc-1'),
      '/nuxeo/api/v1/automation/Document.AddToFavorites',
    ],
    [
      'remove from favourites',
      () => detail.removeFromFavorites('doc-1'),
      '/nuxeo/api/v1/automation/Document.RemoveFromFavorites',
    ],
    ['subscribe', () => detail.subscribe('doc-1'), '/nuxeo/api/v1/id/doc-1/@op/Document.Subscribe'],
    [
      'unsubscribe',
      () => detail.unsubscribe('doc-1'),
      '/nuxeo/api/v1/id/doc-1/@op/Document.Unsubscribe',
    ],
    [
      'rename and edit',
      () => browse.updateDocument('doc-1', { 'dc:title': 'x' }),
      '/nuxeo/api/v1/id/doc-1',
    ],
    [
      'move',
      () => browse.moveDocuments(['doc-1'], 'folder'),
      '/nuxeo/api/v1/automation/Document.Move',
    ],
    [
      'copy',
      () => browse.copyDocuments(['doc-1'], 'folder'),
      '/nuxeo/api/v1/automation/Document.Copy',
    ],
  ] as const)('%s', async (_name, request, url) => {
    expect(await syncs(request(), url)).toBe('true');
  });

  it('keeps the lock’s own header beside it', async () => {
    const answered = firstValueFrom(detail.lockDocument('doc-1'));
    const req = http.expectOne('/nuxeo/api/v1/id/doc-1/@op/Document.Lock');
    expect(req.request.headers.get('fetch-document')).toBe('lock');
    req.flush({});
    await answered;
  });

  it('leaves a bulk trash to the asynchronous index', async () => {
    const answered = firstValueFrom(detail.trashDocuments(['doc-1', 'doc-2']));
    const requests = http.match('/nuxeo/api/v1/automation/Document.Trash');
    expect(requests).toHaveLength(2);
    for (const req of requests) {
      expect(req.request.headers.has('nx-es-sync')).toBe(false);
      req.flush({ uid: 'doc-1', 'entity-type': 'document' });
    }
    await answered;
  });
});
