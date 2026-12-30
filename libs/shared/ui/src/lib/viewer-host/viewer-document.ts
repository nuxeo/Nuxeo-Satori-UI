import type { NxsBreadcrumbItem } from '@nuxeo/satori-platform/components';
import {
  type NuxeoDocument,
  decodeNuxeoPathSegment,
  normalizeNuxeoPath,
  nuxeoBreadcrumbTitles,
} from '@nuxeo/satori-platform/nuxeo-client';

import { viewerFileKind, viewerMainFile } from '../viewer-file-stage/viewer-file-kind';

/**
 * Whether a file the launcher holds is a Nuxeo document: an object with a `uid`, a `type`, a
 * `path` and a `properties` map. The launcher's files are `unknown`, as one launcher serves every
 * entry point; the host narrows them with this rather than casting.
 */
export function isViewerDocument(file: unknown): file is NuxeoDocument {
  if (!file || typeof file !== 'object') return false;
  const doc = file as Record<string, unknown>;
  return (
    typeof doc['uid'] === 'string' &&
    doc['uid'] !== '' &&
    typeof doc['type'] === 'string' &&
    typeof doc['path'] === 'string' &&
    !!doc['properties'] &&
    typeof doc['properties'] === 'object'
  );
}

/**
 * Whether the full-screen viewer has something to show for a document: a main file, or a Picture's
 * views or a Video's transcodings. A list opens such a document in the viewer and anything else (a
 * Note, say) on its page.
 */
export function viewerShowsFile(doc: NuxeoDocument): boolean {
  return viewerMainFile(doc) !== null || viewerFileKind(doc) !== 'none';
}

/**
 * Whether the viewer shows a preview of the document, rather than "No preview for this file type.":
 * a file of a kind the stage renders, and not over its size limits. Unlike {@link viewerShowsFile},
 * a ZIP or an oversized PDF is `false`. For opening the viewer unasked, as for a shared file
 * (NXSAT-931), where a no-preview screen would be worse than the document page.
 */
export function viewerPreviewsFile(doc: NuxeoDocument): boolean {
  return viewerFileKind(doc) !== 'none';
}

/**
 * Whether a document was read without what the stage decides by: `file:content` and, for a
 * Picture or a Video, its views or transcodings. A listing fetched with `properties: *` has them; a
 * search result read with fewer schemas may not, and the viewer then reads the document in full.
 */
export function viewerNeedsFullDocument(doc: NuxeoDocument): boolean {
  const properties = doc.properties ?? {};
  if (!('file:content' in properties)) return true;
  if (doc.type === 'Picture' && !('picture:views' in properties)) return true;
  if (doc.type === 'Video' && !('vid:transcodedVideos' in properties)) return true;
  return false;
}

/** How the title bar shows a folder the user cannot read: no name, as the name can say too much. */
export const UNREADABLE_FOLDER_LABEL = '…';

/**
 * The folders a document is in, outermost first, for the title bar's location, the repository root
 * left out.
 *
 * Read with the `breadcrumb` enricher, the document names the ancestors the user can read: each is
 * a link to its folder in Browse, under its title (its name when it has none). Nuxeo's trail stops
 * at the first ancestor the user cannot read, so that folder and every one above it are left out of
 * it; each is shown as "…", without its name. Read without the enricher (a listing, a search
 * result, until the viewer's full read arrives or when it fails), nothing says which the user can
 * read, so every folder is "…": a path segment's name is not shown before it is known to be readable.
 */
export function viewerLocation(doc: NuxeoDocument): readonly NxsBreadcrumbItem[] {
  const segments = (doc.path ?? '').split('/').filter(Boolean);
  segments.pop();
  const trail = doc.contextParameters?.breadcrumb?.entries;
  const readable = new Set(
    (trail ?? []).filter((entry) => !!entry?.path).map((entry) => normalizeNuxeoPath(entry.path)),
  );
  const titles = nuxeoBreadcrumbTitles(doc);
  const location: NxsBreadcrumbItem[] = [];
  let path = '';
  segments.forEach((segment, index) => {
    path += `/${segment}`;
    const name = decodeNuxeoPathSegment(segment);
    if (trail && readable.has(normalizeNuxeoPath(path))) {
      location.push({
        label: titles.get(normalizeNuxeoPath(path)) ?? name,
        // Segments, not one string: the router encodes each name once.
        routerLink: ['/browse', ...segments.slice(0, index + 1)],
      });
    } else {
      location.push({ label: UNREADABLE_FOLDER_LABEL });
    }
  });
  return location;
}
