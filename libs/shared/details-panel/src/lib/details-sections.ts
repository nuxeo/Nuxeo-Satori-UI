import { type NuxeoDocument, isFolderishDocument } from '@nuxeo/satori-platform/nuxeo-client';

/** The Properties tab's sections, in the order the panel shows them (NXSAT-912, V2). */
export const DETAILS_SECTION_IDS = [
  'general',
  'tags',
  'categories',
  'collections',
  'attachments',
  'processes',
  'image',
  'dublinCore',
] as const;

export type DetailsSectionId = (typeof DETAILS_SECTION_IDS)[number];

/** Open the first time a reader sees the panel, as in the prototype; each keeps its own state after. */
export const DETAILS_SECTIONS_OPEN_BY_DEFAULT: ReadonlySet<DetailsSectionId> = new Set([
  'general',
  'collections',
  'attachments',
]);

type SectionDocument = Pick<NuxeoDocument, 'type' | 'facets' | 'properties'>;

/**
 * The sections that apply to a document, in panel order (NXSAT-912, P4).
 *
 * - Every document: General info and Categories.
 * - Tags only with the `NXTag` facet, as Web UI and the current panel do.
 * - Not folderish: Collections, Linked processes and Dublin Core; Attachments when the document
 *   carries the `files` schema (its `files:files` property is present).
 * - A picture (`Picture` facet): Image info.
 *
 * Reads only what the document says about itself, so the same document gives the same sections on
 * Browse, on its page and in the viewer.
 */
export function detailsSections(doc: SectionDocument | null): readonly DetailsSectionId[] {
  if (!doc) return [];
  const facets = new Set(doc.facets ?? []);
  const folderish = isFolderishDocument(doc);
  const applies: Record<DetailsSectionId, boolean> = {
    general: true,
    tags: facets.has('NXTag'),
    categories: true,
    collections: !folderish,
    attachments: !folderish && 'files:files' in (doc.properties ?? {}),
    processes: !folderish,
    image: facets.has('Picture'),
    dublinCore: !folderish,
  };
  return DETAILS_SECTION_IDS.filter((id) => applies[id]);
}
