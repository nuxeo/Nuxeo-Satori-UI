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

/**
 * The folders a document is in, outermost first, for the title bar's location: each ancestor's
 * title from the `breadcrumb` enricher when the document carries it, else the path segment's
 * name. The repository root is left out.
 */
export function viewerLocation(doc: NuxeoDocument): readonly string[] {
  const segments = (doc.path ?? '').split('/').filter(Boolean);
  segments.pop();
  const titles = nuxeoBreadcrumbTitles(doc);
  const location: string[] = [];
  let path = '';
  for (const segment of segments) {
    path += `/${segment}`;
    location.push(titles.get(normalizeNuxeoPath(path)) ?? decodeNuxeoPathSegment(segment));
  }
  return location;
}
