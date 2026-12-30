import { provideHttpClient, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';

import { CURRENT_USERNAME } from '../current-user.token';
import type { NuxeoDocument } from '../models/document.model';
import { NUXEO_API_ORIGIN } from '../nuxeo-api.config';
import { publishedSourceUid } from '../utils/published-source';
import { DocumentDetailService } from './document-detail.service';

/** A published copy as `GET /api/v1/id/<proxy>` answers it on Nuxeo 2025 (checked by REST). */
const PROXY: NuxeoDocument = {
  uid: 'proxy-1',
  type: 'File',
  title: 'Quarterly report',
  path: '/default-domain/sections/board/report',
  lastModified: '2026-12-01T00:00:00.000Z',
  properties: {},
  isProxy: true,
  isVersion: false,
  proxyTargetId: 'version-1',
  versionableId: 'live-1',
};

describe('publishedSourceUid', () => {
  it('names the live document a published copy was published from', () => {
    expect(publishedSourceUid(PROXY)).toBe('live-1');
  });

  it('names nothing for a document that is not a proxy', () => {
    // A version names its live document as `versionableId` too; it is not a published copy.
    expect(publishedSourceUid({ ...PROXY, isProxy: false, isVersion: true })).toBeNull();
    expect(publishedSourceUid({ ...PROXY, isProxy: undefined })).toBeNull();
    expect(publishedSourceUid(null)).toBeNull();
  });

  it('names nothing for a proxy that does not say where it came from, or names itself', () => {
    expect(publishedSourceUid({ ...PROXY, versionableId: undefined })).toBeNull();
    expect(publishedSourceUid({ ...PROXY, versionableId: '' })).toBeNull();
    expect(publishedSourceUid({ ...PROXY, versionableId: 'proxy-1' })).toBeNull();
  });
});

describe('DocumentDetailService.getPublishedSource', () => {
  let service: DocumentDetailService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
        { provide: NUXEO_API_ORIGIN, useValue: '' },
        { provide: CURRENT_USERNAME, useValue: () => 'reader' },
      ],
    });
    service = TestBed.inject(DocumentDetailService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  const source: NuxeoDocument = {
    uid: 'live-1',
    type: 'File',
    title: 'Quarterly report (draft)',
    path: '/default-domain/workspaces/finance/report',
    lastModified: '2026-12-02T00:00:00.000Z',
    properties: {},
  };

  it('reads the source as the current user, with Dublin Core only', async () => {
    const read = firstValueFrom(service.getPublishedSource('live-1'));
    const req = httpMock.expectOne((r) => r.url === '/nuxeo/api/v1/id/live-1');
    expect(req.request.method).toBe('GET');
    expect(req.request.headers.get('properties')).toBe('dublincore');
    req.flush(source);
    expect(await read).toEqual(source);
  });

  it('answers null when the user cannot read the source (Nuxeo answers 403)', async () => {
    const read = firstValueFrom(service.getPublishedSource('live-1'));
    httpMock
      .expectOne('/nuxeo/api/v1/id/live-1')
      .flush(
        { status: 403, message: "Privilege 'Read' is not granted" },
        { status: 403, statusText: 'Forbidden' },
      );
    expect(await read).toBeNull();
  });

  it('answers null when the source no longer exists', async () => {
    const read = firstValueFrom(service.getPublishedSource('live-1'));
    httpMock
      .expectOne('/nuxeo/api/v1/id/live-1')
      .flush({ status: 404 }, { status: 404, statusText: 'Not Found' });
    expect(await read).toBeNull();
  });

  it('answers null when the source is in the trash', async () => {
    const read = firstValueFrom(service.getPublishedSource('live-1'));
    httpMock.expectOne('/nuxeo/api/v1/id/live-1').flush({ ...source, isTrashed: true });
    expect(await read).toBeNull();
  });
});
