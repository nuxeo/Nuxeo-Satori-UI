import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of, throwError } from 'rxjs';

import {
  BrowseService,
  DirectoryService,
  DocumentDetailService,
  NuxeoApiBase,
  TagService,
  WorkflowService,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';

import { DetailsPanelData, FINISHED_PROCESS_LIMIT } from './details-data.service';

const route = (uid: string, title: string, state: string): NuxeoDocument => ({
  uid,
  title,
  state,
  type: 'DocumentRoute',
  path: `/document-route-instances-root/${uid}`,
  lastModified: '2026-12-01T00:00:00.000Z',
  properties: {},
});

describe('DetailsPanelData', () => {
  let nxqlSearch: ReturnType<typeof vi.fn>;
  let getDocumentWorkflows: ReturnType<typeof vi.fn>;
  let getAllL10nEntries: ReturnType<typeof vi.fn>;
  let get: ReturnType<typeof vi.fn>;
  let put: ReturnType<typeof vi.fn>;
  let uploadAttachment: ReturnType<typeof vi.fn>;
  let updateDocument: ReturnType<typeof vi.fn>;
  let addTag: ReturnType<typeof vi.fn>;
  let removeTag: ReturnType<typeof vi.fn>;
  let data: DetailsPanelData;

  beforeEach(() => {
    nxqlSearch = vi.fn(() => of({ entries: [], resultsCount: 0 }));
    getDocumentWorkflows = vi.fn(() => of([]));
    getAllL10nEntries = vi.fn(() => of([{ id: 'art' }]));
    get = vi.fn();
    put = vi.fn(() => of({ uid: 'doc-1' }));
    uploadAttachment = vi.fn(() => of(new Blob()));
    updateDocument = vi.fn(() => of({ uid: 'doc-1' }));
    addTag = vi.fn(() => of([]));
    removeTag = vi.fn(() => of([]));
    TestBed.configureTestingModule({
      providers: [
        { provide: NuxeoApiBase, useValue: { nxqlSearch, get, put } },
        { provide: DocumentDetailService, useValue: { uploadAttachment } },
        { provide: WorkflowService, useValue: { getDocumentWorkflows } },
        { provide: DirectoryService, useValue: { getAllL10nEntries } },
        { provide: BrowseService, useValue: { updateDocument } },
        { provide: TagService, useValue: { addTag, removeTag } },
      ],
    });
    data = TestBed.inject(DetailsPanelData);
  });

  it('counts a folder’s items as Browse lists them, asking for one row', async () => {
    nxqlSearch.mockReturnValue(of({ entries: [{}], resultsCount: 35 }));
    expect(await firstValueFrom(data.contentsCount('f-1'))).toBe(35);
    const [query, pageSize] = nxqlSearch.mock.calls[0];
    expect(query).toBe(
      // Not a version: the index gives a version its live document's parent (ST8).
      "SELECT * FROM Document WHERE ecm:parentId = 'f-1' AND ecm:isTrashed = 0 " +
        "AND ecm:isVersion = 0 AND ecm:mixinType != 'HiddenInNavigation'",
    );
    expect(pageSize).toBe(1);
  });

  it('escapes the uid it puts in a query', async () => {
    await firstValueFrom(data.contentsCount("x' OR '1'='1"));
    expect(nxqlSearch.mock.calls[0][0]).toContain("ecm:parentId = 'x\\' OR \\'1\\'=\\'1'");
  });

  it('lists running processes first, then finished ones, each once', async () => {
    getDocumentWorkflows.mockReturnValue(
      of([{ id: 'r1', title: 'wf.serialDocumentReview.SerialDocumentReview', state: 'running' }]),
    );
    nxqlSearch.mockReturnValue(
      of({
        entries: [
          route('d1', 'wf.parallelDocumentReview.ParallelDocumentReview', 'done'),
          route('c1', 'Claim review', 'canceled'),
          route('r1', 'wf.serialDocumentReview.SerialDocumentReview', 'done'),
          route('v1', 'A model', 'validated'),
        ],
      }),
    );
    expect(await firstValueFrom(data.processes('doc-1'))).toEqual([
      { id: 'r1', title: 'wf.serialDocumentReview.SerialDocumentReview', status: 'running' },
      { id: 'd1', title: 'wf.parallelDocumentReview.ParallelDocumentReview', status: 'done' },
      { id: 'c1', title: 'Claim review', status: 'canceled' },
    ]);
    expect(getDocumentWorkflows).toHaveBeenCalledWith('doc-1');
    const [query, pageSize] = nxqlSearch.mock.calls[0];
    expect(query).toBe(
      "SELECT * FROM DocumentRoute WHERE docri:participatingDocuments = 'doc-1' " +
        "AND ecm:currentLifeCycleState IN ('done', 'canceled') ORDER BY dc:modified DESC",
    );
    expect(pageSize).toBe(FINISHED_PROCESS_LIMIT);
  });

  it('keeps the running processes when finished ones cannot be read, and the reverse', async () => {
    getDocumentWorkflows.mockReturnValue(of([{ id: 'r1', title: 'Review', state: 'running' }]));
    nxqlSearch.mockReturnValue(throwError(() => new Error('403')));
    expect(await firstValueFrom(data.processes('doc-1'))).toEqual([
      { id: 'r1', title: 'Review', status: 'running' },
    ]);

    getDocumentWorkflows.mockReturnValue(throwError(() => new Error('500')));
    nxqlSearch.mockReturnValue(of({ entries: [route('d1', 'Review', 'done')] }));
    expect(await firstValueFrom(data.processes('doc-1'))).toEqual([
      { id: 'd1', title: 'Review', status: 'done' },
    ]);
  });

  it('reads the category vocabulary once for every panel', async () => {
    await firstValueFrom(data.subjects());
    await firstValueFrom(data.subjects());
    expect(getAllL10nEntries).toHaveBeenCalledTimes(1);
    expect(getAllL10nEntries).toHaveBeenCalledWith('l10nsubjects');
  });

  it('tries the vocabulary again after a failure rather than keeping it', async () => {
    getAllL10nEntries.mockReturnValueOnce(throwError(() => new Error('500')));
    expect(await firstValueFrom(data.subjects())).toEqual([]);
    expect(await firstValueFrom(data.subjects())).toEqual([{ id: 'art' }]);
    expect(getAllL10nEntries).toHaveBeenCalledTimes(2);
  });

  describe('attachments', () => {
    const entry = (name: string, digest: string) => ({ file: { name, digest, length: '1' } });

    it('removes the file that matches by name and digest in a fresh read, not by position', async () => {
      // Since the panel read it, another file was attached in front: by position the wrong one would go.
      get.mockReturnValue(
        of({
          properties: {
            'files:files': [entry('new.txt', 'n'), entry('a.txt', 'd1'), entry('b.txt', 'd2')],
          },
        }),
      );
      await firstValueFrom(data.removeAttachments('doc-1', [{ name: 'a.txt', digest: 'd1' }]));
      expect(get).toHaveBeenCalledWith('/nuxeo/api/v1/id/doc-1', undefined, {
        properties: 'files',
      });
      const [path, body] = put.mock.calls[0];
      expect(path).toBe('/nuxeo/api/v1/id/doc-1');
      expect(body).toEqual({
        'entity-type': 'document',
        uid: 'doc-1',
        properties: { 'files:files': [entry('new.txt', 'n'), entry('b.txt', 'd2')] },
      });
    });

    it('takes out one file per match, and leaves the list alone for a file already gone', async () => {
      get.mockReturnValue(
        of({ properties: { 'files:files': [entry('a.txt', 'd1'), entry('a.txt', 'd1')] } }),
      );
      await firstValueFrom(
        data.removeAttachments('doc-1', [
          { name: 'a.txt', digest: 'd1' },
          { name: 'gone.txt', digest: 'x' },
        ]),
      );
      expect(put.mock.calls[0][1].properties['files:files']).toEqual([entry('a.txt', 'd1')]);
    });

    it('writes nothing when no file matches: it was taken off elsewhere already', async () => {
      const fresh = { properties: { 'files:files': [entry('b.txt', 'd2')] } };
      get.mockReturnValue(of(fresh));
      const answer = await firstValueFrom(
        data.removeAttachments('doc-1', [{ name: 'a.txt', digest: 'd1' }]),
      );
      expect(put).not.toHaveBeenCalled();
      // `null`: nothing was removed, so the panel does not say it was.
      expect(answer).toBeNull();
    });

    it('keeps a file of the same name whose content changed since the panel read it', async () => {
      get.mockReturnValue(
        of({ properties: { 'files:files': [entry('a.txt', 'changed'), entry('b.txt', 'd2')] } }),
      );
      await firstValueFrom(data.removeAttachments('doc-1', [{ name: 'a.txt', digest: 'd1' }]));
      // Nothing matched, so nothing is written: the changed file stays as it is.
      expect(put).not.toHaveBeenCalled();
    });

    it('attaches files one after another, in order', async () => {
      const a = new File(['a'], 'a.txt');
      const b = new File(['b'], 'b.txt');
      expect(await firstValueFrom(data.attach('doc-1', [a, b]))).toEqual({
        attached: [a, b],
        failed: null,
      });
      expect(uploadAttachment.mock.calls.map(([uid, file]) => [uid, (file as File).name])).toEqual([
        ['doc-1', 'a.txt'],
        ['doc-1', 'b.txt'],
      ]);
    });

    it('stops at the first upload that fails and says what went in', async () => {
      const [a, b, c] = ['a.txt', 'b.txt', 'c.txt'].map((name) => new File(['x'], name));
      uploadAttachment
        .mockReturnValueOnce(of(new Blob()))
        .mockReturnValueOnce(throwError(() => new Error('413')));
      expect(await firstValueFrom(data.attach('doc-1', [a, b, c]))).toEqual({
        attached: [a],
        failed: b,
      });
      expect(uploadAttachment).toHaveBeenCalledTimes(2);
    });
  });

  describe('save (ST5)', () => {
    it('stores the properties in one PUT, then takes tags off and adds them, in order', async () => {
      const order: string[] = [];
      updateDocument.mockImplementation(() => (order.push('put'), of({})));
      removeTag.mockImplementation((_: string, label: string) => (order.push(`-${label}`), of([])));
      addTag.mockImplementation((_: string, label: string) => (order.push(`+${label}`), of([])));
      expect(
        await firstValueFrom(data.save('doc-1', { 'dc:title': 'New' }, ['north'], ['draft'])),
      ).toEqual({ failedTags: [] });
      expect(updateDocument).toHaveBeenCalledWith('doc-1', { 'dc:title': 'New' });
      expect(order).toEqual(['put', '-draft', '+north']);
    });

    it('sends no PUT when only tags changed', async () => {
      await firstValueFrom(data.save('doc-1', {}, ['north'], []));
      expect(updateDocument).not.toHaveBeenCalled();
      expect(addTag).toHaveBeenCalledWith('doc-1', 'north');
    });

    it('fails the whole save and sends no tag when the PUT fails', async () => {
      updateDocument.mockReturnValueOnce(throwError(() => new Error('422')));
      await expect(
        firstValueFrom(data.save('doc-1', { 'dc:title': '' }, ['north'], [])),
      ).rejects.toThrow('422');
      expect(addTag).not.toHaveBeenCalled();
    });

    it('names the tags that failed and still sends the others', async () => {
      addTag.mockReturnValueOnce(throwError(() => new Error('500')));
      expect(
        await firstValueFrom(data.save('doc-1', { 'dc:title': 'New' }, ['bad', 'good'], [])),
      ).toEqual({ failedTags: ['bad'] });
      expect(addTag).toHaveBeenCalledTimes(2);
    });
  });
});
