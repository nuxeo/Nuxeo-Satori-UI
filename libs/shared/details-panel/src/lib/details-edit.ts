import { nxsPropertyText } from '@nuxeo/satori-platform/components';
import { type NuxeoDocument } from '@nuxeo/satori-platform/nuxeo-client';

import { imageInfo, tagsOf } from './details-view';

/**
 * What the Properties panel's Edit changes, and what a Save sends. Pure, so each rule is tested on
 * its own; the panel holds the values in a form and the writes in a service.
 */

const props = (doc: NuxeoDocument): Readonly<Record<string, unknown>> =>
  (doc.properties ?? {}) as Readonly<Record<string, unknown>>;

/** The properties the panel's own fields write, so the type's layout form leaves them out. */
export const PANEL_EDITED_FIELDS: readonly string[] = [
  'dc:title',
  'dc:description',
  'dc:subjects',
  'dc:language',
  'dc:rights',
  'dc:nature',
  'dc:coverage',
  'dc:expired',
  'imd:pixel_xdimension',
  'imd:pixel_ydimension',
  'imd:date_time_original',
];

/** The values the panel's own fields edit, as the fields hold them. */
export interface DetailsDraft {
  readonly title: string;
  readonly description: string;
  readonly tags: readonly string[];
  /** `dc:subjects` ids, as stored: `art/architecture`. */
  readonly categories: readonly string[];
  /** Whole numbers as typed; `''` for none. */
  readonly width: string;
  readonly height: string;
  /** `YYYY-MM-DDTHH:mm` in the browser's time zone, as a `datetime-local` field holds it; `''` for none. */
  readonly dateTime: string;
  readonly language: string;
  readonly rights: string;
  /** Vocabulary ids as stored (`application`, `africa/Benin`); `''` for none. */
  readonly nature: string;
  readonly coverage: string;
  /** The day Expires names, at local midnight as the date field holds a day; `null` for none. */
  readonly expires: Date | null;
}

/** Which of the panel's field groups are on screen: only those are compared and sent. */
export interface DetailsEditScope {
  /** Title and Description (General info) and Dublin Core's fields. Off when a contributed `documentEdit` form owns them (D3). */
  readonly dublinCore: boolean;
  readonly tags: boolean;
  readonly categories: boolean;
  readonly image: boolean;
}

const pad = (n: number): string => String(n).padStart(2, '0');

/** An ISO date as a `datetime-local` value in the browser's zone; `''` for none or an unreadable one. */
export function localDateTime(iso: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}

/**
 * The calendar day a stored `dc:expired` names, at local midnight, as the date field holds it.
 *
 * Read in UTC, as the row shows it: Expires is a day someone picked, stored at that day's UTC
 * midnight, so its UTC date is that day in every zone (NXSAT-727). `null` for none or unreadable.
 */
export function expiresDay(iso: string): Date | null {
  if (!iso) return null;
  const instant = new Date(iso);
  if (Number.isNaN(instant.getTime())) return null;
  const day = new Date(instant.getUTCFullYear(), instant.getUTCMonth(), instant.getUTCDate());
  // `new Date` reads a year below 100 as 19xx.
  day.setFullYear(instant.getUTCFullYear(), instant.getUTCMonth(), instant.getUTCDate());
  return day;
}

/** A picked day as Nuxeo stores Expires: that day's UTC midnight, as the Edit dialog writes it. */
export function expiresInstant(day: Date): string {
  const instant = new Date(Date.UTC(day.getFullYear(), day.getMonth(), day.getDate()));
  instant.setUTCFullYear(day.getFullYear(), day.getMonth(), day.getDate());
  return instant.toISOString();
}

const sameDay = (a: Date | null, b: Date | null): boolean =>
  a === null || b === null
    ? a === b
    : a.getFullYear() === b.getFullYear() &&
      a.getMonth() === b.getMonth() &&
      a.getDate() === b.getDate();

/** A `datetime-local` value as the ISO date Nuxeo stores; `null` for none. */
export function isoDateTime(local: string): string | null {
  if (!local) return null;
  const date = new Date(local);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

const subjects = (doc: NuxeoDocument): string[] => {
  const value = props(doc)['dc:subjects'];
  return (Array.isArray(value) ? value : []).filter(
    (entry): entry is string => typeof entry === 'string',
  );
};

/** The draft an edit starts from: the document as Nuxeo holds it. */
export function draftOf(doc: NuxeoDocument): DetailsDraft {
  const p = props(doc);
  const image = imageInfo(doc);
  return {
    title: nxsPropertyText(p['dc:title']) || doc.title,
    description: nxsPropertyText(p['dc:description']),
    tags: tagsOf(doc),
    categories: subjects(doc),
    // What Image info shows: EXIF's size, else the one Nuxeo measured (`picture:info`).
    width: image.width,
    height: image.height,
    dateTime: localDateTime(nxsPropertyText(p['imd:date_time_original'])),
    language: nxsPropertyText(p['dc:language']),
    rights: nxsPropertyText(p['dc:rights']),
    nature: nxsPropertyText(p['dc:nature']),
    coverage: nxsPropertyText(p['dc:coverage']),
    expires: expiresDay(nxsPropertyText(p['dc:expired'])),
  };
}

/** What a Save sends: the properties that differ, and the tags to add and take off. */
export interface DetailsChanges {
  readonly properties: Readonly<Record<string, unknown>>;
  readonly tagsAdded: readonly string[];
  readonly tagsRemoved: readonly string[];
}

const sameText = (a: string, b: string): boolean => a.trim() === b.trim();
/** A tag as Nuxeo stores it: "Q3 Report" is kept as `q3report` (`TagService.addTag`). */
const key = (tag: string): string => tag.replace(/\s+/g, '').toLowerCase();
const wholeNumber = (text: string): number | null => (text.trim() === '' ? null : Number(text));

/**
 * The changes between the document and the draft, for the groups on screen only. A value the user
 * did not change is not sent, so a Save cannot overwrite a field someone else changed meanwhile
 * unless this user changed it too. Text is compared trimmed and sent trimmed; an emptied field is
 * sent as `null`, which clears it. Tags are compared as Nuxeo stores them: lower case, no spaces.
 */
export function draftChanges(
  doc: NuxeoDocument,
  draft: DetailsDraft,
  scope: DetailsEditScope,
): DetailsChanges {
  const before = draftOf(doc);
  const properties: Record<string, unknown> = {};
  const text = (xpath: string, now: string, was: string): void => {
    if (!sameText(now, was)) properties[xpath] = now.trim() === '' ? null : now.trim();
  };

  if (scope.dublinCore) {
    text('dc:title', draft.title, before.title);
    text('dc:description', draft.description, before.description);
    text('dc:language', draft.language, before.language);
    text('dc:rights', draft.rights, before.rights);
    text('dc:nature', draft.nature, before.nature);
    text('dc:coverage', draft.coverage, before.coverage);
    // Compared by day, not instant: an Expires stored with a time is kept unless its day changed.
    if (!sameDay(draft.expires, before.expires)) {
      properties['dc:expired'] = draft.expires ? expiresInstant(draft.expires) : null;
    }
  }
  if (scope.categories) {
    const was = before.categories;
    const now = draft.categories;
    if (now.length !== was.length || now.some((id, i) => id !== was[i])) {
      properties['dc:subjects'] = [...now];
    }
  }
  if (scope.image) {
    if (!sameText(draft.width, before.width)) {
      properties['imd:pixel_xdimension'] = wholeNumber(draft.width);
    }
    if (!sameText(draft.height, before.height)) {
      properties['imd:pixel_ydimension'] = wholeNumber(draft.height);
    }
    if (draft.dateTime !== before.dateTime) {
      properties['imd:date_time_original'] = isoDateTime(draft.dateTime);
    }
  }

  if (!scope.tags) return { properties, tagsAdded: [], tagsRemoved: [] };
  const had = new Set(before.tags.map(key));
  const has = new Set(draft.tags.map(key));
  const added = new Map<string, string>();
  for (const tag of draft.tags.map((label) => label.trim())) {
    if (tag && !had.has(key(tag)) && !added.has(key(tag))) added.set(key(tag), tag);
  }
  const tagsRemoved = before.tags.filter((tag) => !has.has(key(tag)));
  return { properties, tagsAdded: [...added.values()], tagsRemoved };
}

/**
 * The document as a Save left it, from what it wrote: for when the read after the Save fails. The
 * properties PUT went through, and so did every tag write not in `failedTags`. A retry diffs the
 * draft against this, so it sends only what failed, not again what is stored: a property resent
 * would overwrite a change someone made to it meanwhile.
 */
export function writtenOnto(
  doc: NuxeoDocument,
  properties: Readonly<Record<string, unknown>>,
  changes: DetailsChanges,
  failedTags: readonly string[],
): NuxeoDocument {
  const failed = new Set(failedTags.map(key));
  const removed = new Set(changes.tagsRemoved.filter((tag) => !failed.has(key(tag))).map(key));
  const tags = [
    ...draftOf(doc).tags.filter((tag) => !removed.has(key(tag))),
    ...changes.tagsAdded.filter((tag) => !failed.has(key(tag))),
  ];
  return {
    ...doc,
    properties: { ...doc.properties, ...properties, 'nxtag:tags': tags },
  };
}

/**
 * The tag list to retry after a partial Save, on the document as it now is: its tags, with the
 * failed additions put back and the failed removals taken off. Not the user's whole list from
 * before the Save: a tag someone else added meanwhile is in `saved` and not in that list, and a
 * retry from it would take their tag off.
 */
export function retryTags(
  saved: NuxeoDocument,
  changes: DetailsChanges,
  failedTags: readonly string[],
): string[] {
  const failed = new Set(failedTags.map(key));
  const removeAgain = new Set(changes.tagsRemoved.filter((tag) => failed.has(key(tag))).map(key));
  const tags = draftOf(saved).tags.filter((tag) => !removeAgain.has(key(tag)));
  const has = new Set(tags.map(key));
  for (const tag of changes.tagsAdded) {
    if (failed.has(key(tag)) && !has.has(key(tag))) tags.push(tag);
  }
  return tags;
}

/** Whether a Save would change anything. */
export function hasChanges(
  changes: DetailsChanges,
  layoutChanges: Readonly<Record<string, unknown>>,
): boolean {
  return (
    Object.keys(changes.properties).length > 0 ||
    Object.keys(layoutChanges).length > 0 ||
    changes.tagsAdded.length > 0 ||
    changes.tagsRemoved.length > 0
  );
}
