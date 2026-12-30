import type { NuxeoDocument } from '@nuxeo/satori-platform/nuxeo-client';

import { DETAILS_SECTION_IDS, detailsSections } from './details-sections';

const doc = (
  type: string,
  facets: string[],
  properties: Record<string, unknown> = {},
): Pick<NuxeoDocument, 'type' | 'facets' | 'properties'> => ({ type, facets, properties });

describe('detailsSections', () => {
  it('gives a file every file section, in the ticket order', () => {
    expect(detailsSections(doc('File', ['NXTag', 'Commentable'], { 'files:files': [] }))).toEqual([
      'general',
      'tags',
      'categories',
      'collections',
      'attachments',
      'processes',
      'dublinCore',
    ]);
  });

  it('adds Image info to a picture, before Dublin Core', () => {
    expect(detailsSections(doc('Picture', ['NXTag', 'Picture'], { 'files:files': [] }))).toEqual([
      'general',
      'tags',
      'categories',
      'collections',
      'attachments',
      'processes',
      'image',
      'dublinCore',
    ]);
  });

  it('gives a folder no file sections (P4)', () => {
    expect(detailsSections(doc('Folder', ['Folderish', 'NXTag']))).toEqual([
      'general',
      'tags',
      'categories',
    ]);
  });

  it('treats a folderish type without the facet as a folder', () => {
    expect(detailsSections(doc('Workspace', []))).toEqual(['general', 'categories']);
  });

  it('leaves Tags out without the NXTag facet', () => {
    expect(detailsSections(doc('Note', [], { 'files:files': [] }))).not.toContain('tags');
  });

  it('leaves Attachments out of a type without the files schema', () => {
    const note = detailsSections(doc('Note', ['NXTag']));
    expect(note).not.toContain('attachments');
    expect(note).toContain('collections');
  });

  it('shows nothing for no document', () => {
    expect(detailsSections(null)).toEqual([]);
  });

  it('never returns a section out of order', () => {
    const all = detailsSections(doc('Picture', ['NXTag', 'Picture'], { 'files:files': [] }));
    const order = all.map((id) => DETAILS_SECTION_IDS.indexOf(id));
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
});
