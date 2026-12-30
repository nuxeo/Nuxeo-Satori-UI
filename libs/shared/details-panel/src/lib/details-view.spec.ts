import type { L10nDirectoryEntry, NuxeoDocument } from '@nuxeo/satori-platform/nuxeo-client';

import {
  attachmentsOf,
  categoriesOf,
  collectionsOf,
  coverageLabel,
  dublinCore,
  generalInfo,
  imageInfo,
  processName,
  sortFilesToAttach,
  tagsOf,
} from './details-view';

const doc = (
  over: Partial<NuxeoDocument> = {},
  properties: Record<string, unknown> = {},
): NuxeoDocument => ({
  uid: 'doc-1',
  title: 'Claim 42.pdf',
  type: 'File',
  path: '/default-domain/workspaces/Claims/Claim 42.pdf',
  lastModified: '2026-12-01T10:00:00.000Z',
  facets: [],
  properties,
  ...over,
});

const subject = (id: string, label: string, parent = ''): L10nDirectoryEntry =>
  ({
    id,
    properties: { id, label_en: label, parent, obsolete: 0, ordering: 0 },
  }) as unknown as L10nDirectoryEntry;

describe('generalInfo', () => {
  it('reads a file’s rows from Dublin Core, its main file and its path', () => {
    const info = generalInfo(
      doc(
        {},
        {
          'dc:title': 'Claim 42',
          'dc:description': 'Water damage',
          'dc:modified': '2026-12-02T09:00:00.000Z',
          'dc:creator': 'jsmith',
          'dc:contributors': ['jsmith', 'akim'],
          'file:content': { name: 'claim.pdf', length: 20480 },
        },
      ),
    );
    expect(info).toEqual({
      title: 'Claim 42',
      description: 'Water damage',
      type: 'File',
      folder: false,
      size: 20480,
      modified: '2026-12-02T09:00:00.000Z',
      createdBy: 'jsmith',
      location: 'default-domain / workspaces / Claims',
      contributors: ['jsmith', 'akim'],
      state: '',
      version: '',
      created: '',
    });
  });

  // "If there are more metadata properties show them as well" (NXSAT-939 F4).
  it('adds the state, the version of a versionable type and the creation date', () => {
    const live = doc(
      { state: 'project', facets: ['Versionable'], isCheckedOut: true },
      { 'uid:major_version': 1, 'uid:minor_version': 2, 'dc:created': '2026-12-29T08:00:00.000Z' },
    );
    expect(generalInfo(live)).toMatchObject({
      state: 'project',
      version: '1.2+',
      created: '2026-12-29T08:00:00.000Z',
    });
    // A folder is not versionable: no "0.0" for something that has no versions.
    expect(generalInfo(doc({ type: 'Folder', facets: ['Folderish'] })).version).toBe('');
  });

  it('marks a folder, has no size without a main file, and falls back to the listed date', () => {
    const info = generalInfo(doc({ type: 'Folder', facets: ['Folderish'] }));
    expect(info.folder).toBe(true);
    expect(info.size).toBeNull();
    expect(info.modified).toBe('2026-12-01T10:00:00.000Z');
    expect(info.title).toBe('Claim 42.pdf');
  });

  it('counts an empty file as 0 bytes rather than no size', () => {
    expect(generalInfo(doc({}, { 'file:content': { length: 0 } })).size).toBe(0);
  });
});

describe('tagsOf', () => {
  it('reads string and record tags, dropping blanks', () => {
    expect(tagsOf(doc({}, { 'nxtag:tags': ['urgent', { label: 'water' }, ''] }))).toEqual([
      'urgent',
      'water',
    ]);
    expect(tagsOf(doc())).toEqual([]);
  });
});

describe('categoriesOf', () => {
  const entries = [subject('art', 'Art'), subject('architecture', 'Architecture', 'art')];

  it('labels a category, with its parent for a second-level one', () => {
    expect(categoriesOf(doc({}, { 'dc:subjects': ['art', 'art/architecture'] }), entries)).toEqual([
      'Art',
      'Art / Architecture',
    ]);
  });

  it('shows an ID the vocabulary does not hold, so nothing is lost before it loads', () => {
    expect(categoriesOf(doc({}, { 'dc:subjects': ['art/architecture'] }), [])).toEqual([
      'art/architecture',
    ]);
  });
});

describe('collectionsOf', () => {
  it('lists the collections from the enricher and leaves Favorites out', () => {
    const listed = doc({
      contextParameters: {
        collections: [
          { uid: 'c1', title: 'Spring campaign', type: 'Collection' },
          { uid: 'f1', title: 'Favorites', type: 'Favorites' },
          { uid: '', title: 'No id' },
        ],
      },
    });
    expect(collectionsOf(listed)).toEqual([{ uid: 'c1', title: 'Spring campaign' }]);
    expect(collectionsOf(doc())).toEqual([]);
  });
});

describe('imageInfo', () => {
  it('prefers the EXIF fields a person can edit', () => {
    expect(
      imageInfo(
        doc(
          {},
          {
            'imd:pixel_xdimension': 4000,
            'imd:pixel_ydimension': 3000,
            'imd:date_time_original': '2026-10-12T14:20:00.000Z',
            'picture:info': { width: 1200, height: 900 },
          },
        ),
      ),
    ).toEqual({ width: '4000', height: '3000', dateTime: '2026-10-12T14:20:00.000Z' });
  });

  it('falls back to the size Nuxeo measured, which every local Picture has', () => {
    expect(imageInfo(doc({}, { 'picture:info': { width: 1200, height: 1500 } }))).toEqual({
      width: '1200',
      height: '1500',
      dateTime: '',
    });
  });
});

describe('dublinCore', () => {
  it('shows the same dc:title as General info, with language and rights', () => {
    const d = doc({}, { 'dc:title': 'Claim 42', 'dc:language': 'English', 'dc:rights': '© Acme' });
    expect(dublinCore(d)).toEqual({
      title: 'Claim 42',
      language: 'English',
      rights: '© Acme',
      nature: '',
      coverage: '',
      expires: '',
    });
    expect(dublinCore(d).title).toBe(generalInfo(d).title);
  });

  it('reads Nature, Coverage and Expires as Nuxeo stores them (NXSAT-939 F4)', () => {
    const d = doc(
      {},
      {
        'dc:nature': 'application',
        'dc:coverage': 'africa/Benin',
        'dc:expired': '2026-12-31T00:00:00.000Z',
      },
    );
    expect(dublinCore(d)).toMatchObject({
      nature: 'application',
      coverage: 'africa/Benin',
      expires: '2026-12-31T00:00:00.000Z',
    });
  });

  it('names a Coverage as Categories names a category, the id while the vocabulary is missing', () => {
    const entries = [subject('africa', 'Africa'), subject('Benin', 'Benin', 'africa')];
    expect(coverageLabel('africa/Benin', entries)).toBe('Africa / Benin');
    expect(coverageLabel('africa/Benin', [])).toBe('africa/Benin');
  });
});

describe('processName', () => {
  const none = (key: string) => key;

  it('spells out a workflow key the catalogue has no message for', () => {
    expect(processName('wf.serialDocumentReview.SerialDocumentReview', none)).toBe(
      'Serial Document Review',
    );
  });

  it('uses the catalogue’s message when it has one', () => {
    expect(processName('wf.serialDocumentReview.SerialDocumentReview', () => 'Serial review')).toBe(
      'Serial review',
    );
  });

  it('shows a title that is not a key as it is', () => {
    expect(processName('Claim review', none)).toBe('Claim review');
  });
});

const blob = (name: string, digest: string, length: string | null = '10') => ({
  file: { name, digest, length, 'mime-type': 'text/plain' },
});

describe('attachmentsOf', () => {
  it('lists files:files with name, size (sent as a string) and position', () => {
    const list = attachmentsOf(
      doc({}, { 'files:files': [blob('a.txt', 'd1', '5'), blob('b.pdf', 'd2', '2048')] }),
    );
    expect(list.map(({ name, size, index }) => ({ name, size, index }))).toEqual([
      { name: 'a.txt', size: 5, index: 0 },
      { name: 'b.pdf', size: 2048, index: 1 },
    ]);
    expect(list[1].match).toEqual({ name: 'b.pdf', digest: 'd2' });
  });

  it('keys each by what it is, so removing another does not change its id', () => {
    const before = attachmentsOf(
      doc({}, { 'files:files': [blob('a.txt', 'd1'), blob('b.pdf', 'd2')] }),
    );
    const after = attachmentsOf(doc({}, { 'files:files': [blob('b.pdf', 'd2')] }));
    expect(after[0].id).toBe(before[1].id);
    expect(after[0].index).toBe(0);
  });

  it('tells exact repeats apart, skips empty entries and has no size without a length', () => {
    const list = attachmentsOf(
      doc({}, { 'files:files': [blob('a.txt', 'd1'), { file: null }, blob('a.txt', 'd1', null)] }),
    );
    expect(list.map((item) => item.id)).toEqual(['["d1","a.txt",0]', '["d1","a.txt",1]']);
    expect(list[1]).toMatchObject({ index: 2, size: null });
    expect(attachmentsOf(doc())).toEqual([]);
  });

  it('gives a repeat and a file named like one different ids (review 5039088204)', () => {
    const list = attachmentsOf(
      doc({}, { 'files:files': [blob('a.txt', 'd1'), blob('a.txt', 'd1'), blob('a.txt#1', 'd1')] }),
    );
    expect(new Set(list.map((item) => item.id)).size).toBe(3);
    expect(list[2].match).toEqual({ name: 'a.txt#1', digest: 'd1' });
  });
});

describe('sortFilesToAttach', () => {
  const file = (name: string, content = 'x') => new File([content], name);
  const attached = attachmentsOf(doc({}, { 'files:files': [blob('Signed copy.pdf', 'd1')] }));

  it('refuses a name already attached, or twice in one drop, and an empty file', () => {
    const fresh = file('photo.jpg');
    const { accepted, refused } = sortFilesToAttach(
      [file('Signed copy.pdf'), fresh, file('photo.jpg'), file('empty.txt', '')],
      attached,
    );
    expect(accepted).toEqual([fresh]);
    expect(refused.map(({ file: f, problem }) => [f.name, problem])).toEqual([
      ['Signed copy.pdf', 'details-panel.attachments.duplicate'],
      ['photo.jpg', 'details-panel.attachments.duplicate'],
      ['empty.txt', 'details-panel.attachments.empty-file'],
    ]);
  });

  it('accepts everything new and not empty', () => {
    const a = file('a.txt');
    const b = file('b.txt');
    expect(sortFilesToAttach([a, b], [])).toEqual({ accepted: [a, b], refused: [] });
  });
});
