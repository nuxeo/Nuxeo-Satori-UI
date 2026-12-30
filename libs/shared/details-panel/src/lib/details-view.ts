import {
  type NxsPanelCollection,
  nxsPropertyText,
  nxsVersionLabel,
} from '@nuxeo/satori-platform/components';
import {
  documentLocation,
  formatHierarchicalL10nLabel,
  isFolderishDocument,
  type L10nDirectoryEntry,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';

/**
 * What the Properties panel's sections show, read from the full document. Pure, so each rule is
 * tested on its own; the template only translates labels and formats dates.
 */

const props = (doc: NuxeoDocument): Readonly<Record<string, unknown>> =>
  (doc.properties ?? {}) as Readonly<Record<string, unknown>>;

const texts = (value: unknown): string[] =>
  (Array.isArray(value) ? value : []).map(nxsPropertyText).filter((text) => text !== '');

/** General info, apart from the rows the type's own `metadata` layout adds below it. */
export interface DetailsGeneralInfo {
  readonly title: string;
  readonly description: string;
  readonly type: string;
  readonly folder: boolean;
  /** The main file's size in bytes, or `null` without one. Folders show Contents instead. */
  readonly size: number | null;
  /** An ISO date, or `''`. */
  readonly modified: string;
  readonly createdBy: string;
  /** The folders the item is in, outermost first, joined for the row. */
  readonly location: string;
  readonly contributors: readonly string[];
  /**
   * The rows past the ticket's list ("if there are more metadata properties show them as well",
   * NXSAT-939 F4), which the panel this one replaced showed: the lifecycle state as Nuxeo names it
   * (`project`), the version (`1.2+`, `''` for a type that is not versionable) and the creation
   * date (ISO, or `''`). Not schema rows: state and version are fields of the document itself.
   */
  readonly state: string;
  readonly version: string;
  readonly created: string;
}

export function generalInfo(doc: NuxeoDocument): DetailsGeneralInfo {
  const p = props(doc);
  const content = p['file:content'] as { length?: unknown } | null | undefined;
  const length = Number(content?.length);
  return {
    title: nxsPropertyText(p['dc:title']) || doc.title,
    description: nxsPropertyText(p['dc:description']),
    type: doc.type,
    folder: isFolderishDocument(doc),
    size: content && Number.isFinite(length) && length >= 0 ? length : null,
    modified: nxsPropertyText(p['dc:modified']) || doc.lastModified || '',
    createdBy: nxsPropertyText(p['dc:creator']),
    location: documentLocation(doc).join(' / '),
    contributors: texts(p['dc:contributors']),
    state: doc.state ?? '',
    version: doc.facets?.includes('Versionable') ? nxsVersionLabel(doc) : '',
    created: nxsPropertyText(p['dc:created']),
  };
}

/** The document's tags, as Nuxeo holds them in `nxtag:tags` (strings or `{ label }` records). */
export function tagsOf(doc: NuxeoDocument): readonly string[] {
  return texts(props(doc)['nxtag:tags']);
}

/**
 * The document's categories (`dc:subjects`, the `l10nsubjects` vocabulary) as their labels,
 * `Parent/Child` for a second-level entry, as Web UI shows them. An ID the vocabulary does not hold
 * shows as itself, so nothing is lost while the vocabulary loads or if it fails.
 */
/** What joins a category's parent and child, as the UX prototype writes them: `Finance / Reports`. */
export const CATEGORY_SEPARATOR = ' / ';

export function categoriesOf(
  doc: NuxeoDocument,
  entries: readonly L10nDirectoryEntry[],
): readonly string[] {
  const all = [...entries];
  return (Array.isArray(props(doc)['dc:subjects']) ? (props(doc)['dc:subjects'] as unknown[]) : [])
    .map((value) =>
      typeof value === 'string'
        ? formatHierarchicalL10nLabel(value, all, CATEGORY_SEPARATOR)
        : nxsPropertyText(value),
    )
    .filter((label) => label !== '');
}

/** The collections the document is in (the `collections` enricher), Favorites left out: that is the star. */
export function collectionsOf(doc: NuxeoDocument): readonly NxsPanelCollection[] {
  const raw = doc.contextParameters?.['collections'];
  return (Array.isArray(raw) ? raw : [])
    .filter((entry) => (entry as { type?: string } | null)?.type !== 'Favorites')
    .map((entry) => ({
      uid: nxsPropertyText((entry as { uid?: unknown }).uid),
      title: nxsPropertyText(entry),
    }))
    .filter((entry) => entry.uid !== '' && entry.title !== '');
}

/** Image info: width and height in pixels as text, and when it was taken (an ISO date or `''`). */
export interface DetailsImageInfo {
  readonly width: string;
  readonly height: string;
  readonly dateTime: string;
}

/**
 * Image info. The EXIF fields (`imd:*`) a person can edit come first; without them, the size Nuxeo
 * measured (`picture:info`). On the local Nuxeo every Picture had `picture:info` and no `imd:*`
 * value, so without the fallback the section would read "—" on all of them.
 */
export function imageInfo(doc: NuxeoDocument): DetailsImageInfo {
  const p = props(doc);
  const info = (p['picture:info'] ?? {}) as Record<string, unknown>;
  return {
    width: nxsPropertyText(p['imd:pixel_xdimension']) || nxsPropertyText(info['width']),
    height: nxsPropertyText(p['imd:pixel_ydimension']) || nxsPropertyText(info['height']),
    dateTime: nxsPropertyText(p['imd:date_time_original']),
  };
}

/** Dublin Core. Title is `dc:title`, the same value General info shows (ticket; flagged on Jira). */
export interface DetailsDublinCore {
  readonly title: string;
  readonly language: string;
  readonly rights: string;
  /**
   * The other Dublin Core properties a person sets (NXSAT-939 F4). The panel shows them itself, so
   * the type's generated layout leaves the `dublincore` schema out (`docs/extension-reference.md`,
   * 9b). Nature and Coverage are vocabulary ids (`application`, `africa/Benin`); Expires is ISO.
   * Subjects are the Categories section.
   */
  readonly nature: string;
  readonly coverage: string;
  readonly expires: string;
}

export function dublinCore(doc: NuxeoDocument): DetailsDublinCore {
  const p = props(doc);
  return {
    title: nxsPropertyText(p['dc:title']) || doc.title,
    language: nxsPropertyText(p['dc:language']),
    rights: nxsPropertyText(p['dc:rights']),
    nature: nxsPropertyText(p['dc:nature']),
    coverage: nxsPropertyText(p['dc:coverage']),
    expires: nxsPropertyText(p['dc:expired']),
  };
}

/** A Coverage id as its label, `Africa / Benin`, as Categories writes a two-level entry. */
export function coverageLabel(id: string, entries: readonly L10nDirectoryEntry[]): string {
  return formatHierarchicalL10nLabel(id, [...entries], CATEGORY_SEPARATOR);
}

/**
 * A process's name for a person. Nuxeo titles a workflow with an i18n key such as
 * `wf.serialDocumentReview.SerialDocumentReview`; the catalogue's message for it wins, and without
 * one the last part is spelled out ("Serial Document Review"), as the task list does. A title that
 * is not a key is shown as it is.
 */
export function processName(title: string, translate: (key: string) => string): string {
  if (!title.startsWith('wf.')) return title;
  const message = translate(title);
  if (message && message !== title) return message;
  const last = title.split('.').pop() ?? title;
  return last
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

/** One attachment (`files:files`), as the Attachments section lists it and as a change finds it again. */
export interface DetailsAttachment {
  /**
   * Stable while the file is attached: its digest and name, with a count for an exact repeat. Not the
   * position, which changes when another file is removed.
   */
  readonly id: string;
  readonly name: string;
  readonly size: number | null;
  /** Its position now, for the `files:files/{index}/file` download path. */
  readonly index: number;
  /** What finds this file again in a fresh read, whatever else changed meanwhile. */
  readonly match: AttachmentMatch;
}

/** A file in `files:files`, by what it is rather than where it is. */
export interface AttachmentMatch {
  readonly name: string;
  readonly digest: string;
}

/** The `{ file: blob }` entries of `files:files`, as Nuxeo sends them. Blob `length` is a string. */
export function attachmentsOf(doc: NuxeoDocument): readonly DetailsAttachment[] {
  const raw = props(doc)['files:files'];
  const seen = new Map<string, number>();
  return (Array.isArray(raw) ? raw : []).flatMap((entry, index): DetailsAttachment[] => {
    const blob = (entry as { file?: Record<string, unknown> | null } | null)?.file;
    if (!blob) return [];
    const name = nxsPropertyText(blob['name']);
    const digest = nxsPropertyText(blob['digest']);
    const length = Number(blob['length']);
    // A tuple, not joined text: `a.txt` twice and `a.txt#1` would otherwise share an id.
    const key = JSON.stringify([digest, name]);
    const repeat = seen.get(key) ?? 0;
    seen.set(key, repeat + 1);
    return [
      {
        id: JSON.stringify([digest, name, repeat]),
        name,
        size:
          blob['length'] !== null && blob['length'] !== undefined && Number.isFinite(length)
            ? length
            : null,
        index,
        match: { name, digest },
      },
    ];
  });
}

/** Why a file cannot be attached, as a catalogue key, or `null` when it can. */
export type AttachmentProblem =
  'details-panel.attachments.empty-file' | 'details-panel.attachments.duplicate';

/**
 * Sorts the files picked or dropped into those to attach and those not to, each with its reason.
 * A name already attached, or twice in the same drop, is refused (prototype: "Already attached");
 * so is an empty file, which Nuxeo would store as a blob of nothing. Size and type limits are the
 * server's: the repository has no client-side ones to agree with.
 */
export function sortFilesToAttach(
  files: readonly File[],
  attached: readonly DetailsAttachment[],
): {
  readonly accepted: readonly File[];
  readonly refused: readonly { file: File; problem: AttachmentProblem }[];
} {
  const names = new Set(attached.map((item) => item.name));
  const accepted: File[] = [];
  const refused: { file: File; problem: AttachmentProblem }[] = [];
  for (const file of files) {
    if (names.has(file.name))
      refused.push({ file, problem: 'details-panel.attachments.duplicate' });
    else if (file.size === 0)
      refused.push({ file, problem: 'details-panel.attachments.empty-file' });
    else {
      names.add(file.name);
      accepted.push(file);
    }
  }
  return { accepted, refused };
}
