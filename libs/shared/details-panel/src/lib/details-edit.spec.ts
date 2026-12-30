import { type NuxeoDocument } from '@nuxeo/satori-platform/nuxeo-client';

import {
  type DetailsEditScope,
  draftChanges,
  draftOf,
  expiresDay,
  expiresInstant,
  hasChanges,
  isoDateTime,
  localDateTime,
  retryTags,
  writtenOnto,
} from './details-edit';

const ALL: DetailsEditScope = { dublinCore: true, tags: true, categories: true, image: true };

const picture = (properties: Record<string, unknown> = {}): NuxeoDocument => ({
  uid: 'pic-1',
  title: 'Site photo.jpg',
  type: 'Picture',
  properties: {
    'dc:title': 'Site photo.jpg',
    'dc:description': 'North wall',
    'dc:subjects': ['art/architecture'],
    'dc:language': 'en',
    'dc:rights': '',
    'nxtag:tags': [{ label: 'site', username: 'jo' }],
    'imd:pixel_xdimension': 640,
    'imd:pixel_ydimension': 480,
    'imd:date_time_original': '2026-12-01T10:30:00.000Z',
    ...properties,
  },
});

describe('draftOf', () => {
  it('starts from the document as Nuxeo holds it', () => {
    expect(draftOf(picture())).toEqual({
      title: 'Site photo.jpg',
      description: 'North wall',
      tags: ['site'],
      categories: ['art/architecture'],
      width: '640',
      height: '480',
      dateTime: localDateTime('2026-12-01T10:30:00.000Z'),
      language: 'en',
      rights: '',
      nature: '',
      coverage: '',
      expires: null,
    });
  });
});

// Dublin Core's other fields a person sets, edited in its section (NXSAT-939 F4).
describe('Nature, Coverage and Expires', () => {
  const stored = (): NuxeoDocument =>
    picture({
      'dc:nature': 'article',
      'dc:coverage': 'africa/Benin',
      'dc:expired': '2027-01-31T00:00:00.000Z',
    });

  it('starts from the ids and the day Nuxeo holds', () => {
    const draft = draftOf(stored());
    expect(draft).toMatchObject({ nature: 'article', coverage: 'africa/Benin' });
    expect([
      draft.expires?.getFullYear(),
      draft.expires?.getMonth(),
      draft.expires?.getDate(),
    ]).toEqual([2027, 0, 31]);
    expect(draftChanges(stored(), draft, ALL).properties).toEqual({});
  });

  it('sends a changed or cleared vocabulary value, and a new day at its UTC midnight', () => {
    const doc = stored();
    const changes = draftChanges(
      doc,
      { ...draftOf(doc), nature: 'report', coverage: '', expires: new Date(2027, 1, 14) },
      ALL,
    );
    expect(changes.properties).toEqual({
      'dc:nature': 'report',
      'dc:coverage': null,
      'dc:expired': '2027-02-14T00:00:00.000Z',
    });
    expect(draftChanges(doc, { ...draftOf(doc), expires: null }, ALL).properties).toEqual({
      'dc:expired': null,
    });
  });

  it('keeps an Expires stored with a time while its day is unchanged', () => {
    const doc = picture({ 'dc:expired': '2027-01-31T15:45:00.000Z' });
    const draft = { ...draftOf(doc), rights: '© Acme' };
    expect(draftChanges(doc, draft, ALL).properties).toEqual({ 'dc:rights': '© Acme' });
  });

  it('reads the day in UTC, so it is the same day in every zone', () => {
    const day = expiresDay('2027-01-31T00:00:00.000Z');
    expect(day && expiresInstant(day)).toBe('2027-01-31T00:00:00.000Z');
    expect(expiresDay('')).toBeNull();
    expect(expiresDay('not a date')).toBeNull();
  });

  it('leaves them alone when another form owns Dublin Core', () => {
    const doc = stored();
    const draft = { ...draftOf(doc), nature: 'report', expires: null };
    expect(draftChanges(doc, draft, { ...ALL, dublinCore: false }).properties).toEqual({});
  });
});

describe('draftOf, image size', () => {
  it('falls back to the size Nuxeo measured, as Image info shows it', () => {
    const doc = picture({
      'imd:pixel_xdimension': null,
      'imd:pixel_ydimension': null,
      'picture:info': { width: 1200, height: 1500 },
    });
    expect(draftOf(doc)).toMatchObject({ width: '1200', height: '1500' });
    expect(draftChanges(doc, draftOf(doc), ALL).properties).toEqual({});
  });
});

describe('draftChanges', () => {
  it('sends nothing for a draft nobody changed', () => {
    const doc = picture();
    const changes = draftChanges(doc, draftOf(doc), ALL);
    expect(changes).toEqual({ properties: {}, tagsAdded: [], tagsRemoved: [] });
    expect(hasChanges(changes, {})).toBe(false);
  });

  it('sends only the fields that differ, trimmed, and clears an emptied one with null', () => {
    const doc = picture();
    const changes = draftChanges(
      doc,
      { ...draftOf(doc), title: '  Site photo, north.jpg ', description: '  ', rights: 'CC BY' },
      ALL,
    );
    expect(changes.properties).toEqual({
      'dc:title': 'Site photo, north.jpg',
      'dc:description': null,
      'dc:rights': 'CC BY',
    });
  });

  it('treats surrounding spaces alone as no change', () => {
    const doc = picture();
    expect(draftChanges(doc, { ...draftOf(doc), language: ' en ' }, ALL).properties).toEqual({});
  });

  it('sends the whole category list when it changes, in the new order', () => {
    const doc = picture();
    const changes = draftChanges(
      doc,
      { ...draftOf(doc), categories: ['art/architecture', 'science/astronomy'] },
      ALL,
    );
    expect(changes.properties).toEqual({
      'dc:subjects': ['art/architecture', 'science/astronomy'],
    });
    expect(draftChanges(doc, { ...draftOf(doc), categories: [] }, ALL).properties).toEqual({
      'dc:subjects': [],
    });
  });

  it('sends image sizes as numbers and the date as ISO, empty as null', () => {
    const doc = picture();
    const changes = draftChanges(
      doc,
      { ...draftOf(doc), width: '1024', height: '', dateTime: '2026-12-02T08:15' },
      ALL,
    );
    expect(changes.properties).toEqual({
      'imd:pixel_xdimension': 1024,
      'imd:pixel_ydimension': null,
      'imd:date_time_original': new Date('2026-12-02T08:15').toISOString(),
    });
  });

  it('adds and takes off tags by name, ignoring case and repeats', () => {
    const doc = picture({
      'nxtag:tags': [
        { label: 'site', username: 'jo' },
        { label: 'draft', username: 'jo' },
      ],
    });
    const changes = draftChanges(
      doc,
      { ...draftOf(doc), tags: ['SITE', ' north ', 'North', 'no rth'] },
      ALL,
    );
    expect(changes.tagsAdded).toEqual(['north']);
    expect(changes.tagsRemoved).toEqual(['draft']);
    expect(changes.properties).toEqual({});
  });

  it('reads a typed tag as the label Nuxeo stored for it, so a retry does not re-send it', () => {
    const doc = picture({ 'nxtag:tags': [{ label: 'sitenorth', username: 'jo' }] });
    expect(draftChanges(doc, { ...draftOf(doc), tags: ['Site North'] }, ALL)).toEqual({
      properties: {},
      tagsAdded: [],
      tagsRemoved: [],
    });
  });

  it('leaves out the groups that are not on screen', () => {
    const doc = picture();
    const draft = {
      ...draftOf(doc),
      title: 'Other',
      tags: [],
      categories: [],
      width: '1',
    };
    expect(
      draftChanges(doc, draft, { dublinCore: false, tags: false, categories: false, image: false }),
    ).toEqual({ properties: {}, tagsAdded: [], tagsRemoved: [] });
  });

  it('counts a layout field change as a change', () => {
    expect(hasChanges({ properties: {}, tagsAdded: [], tagsRemoved: [] }, { 'my:field': 1 })).toBe(
      true,
    );
  });
});

describe('local and ISO date-times', () => {
  it('round-trips through the field', () => {
    const local = localDateTime('2026-12-01T10:30:00.000Z');
    expect(local).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    expect(isoDateTime(local)).toBe('2026-12-01T10:30:00.000Z');
  });

  it('reads nothing as nothing', () => {
    expect(localDateTime('')).toBe('');
    expect(localDateTime('not a date')).toBe('');
    expect(isoDateTime('')).toBeNull();
  });
});

describe('writtenOnto (review 5039320728)', () => {
  it('applies the properties and the tag writes that went in, and leaves the failed ones', () => {
    const doc = picture({ 'nxtag:tags': ['site', 'draft', 'old'] });
    const after = writtenOnto(
      doc,
      { 'dc:rights': 'CC BY' },
      {
        properties: { 'dc:rights': 'CC BY' },
        tagsAdded: ['North', 'urgent'],
        tagsRemoved: ['draft', 'old'],
      },
      ['urgent', 'old'],
    );
    expect(draftOf(after)).toMatchObject({ rights: 'CC BY', tags: ['site', 'old', 'North'] });
    // Load-bearing: a retry from the same draft sends only what failed.
    const draft = { ...draftOf(doc), rights: 'CC BY', tags: ['site', 'North', 'urgent'] };
    expect(draftChanges(after, draft, ALL)).toEqual({
      properties: {},
      tagsAdded: ['urgent'],
      tagsRemoved: ['old'],
    });
  });
});

describe('retryTags (review 5039696734)', () => {
  it('is the tags as they are now, with only the failed changes put on them', () => {
    const now = picture({ 'nxtag:tags': ['site', 'old', 'legal'] });
    expect(
      retryTags(
        now,
        { properties: {}, tagsAdded: ['North', 'urgent'], tagsRemoved: ['draft', 'old'] },
        ['urgent', 'old'],
      ),
    ).toEqual(['site', 'legal', 'urgent']);
  });
});
