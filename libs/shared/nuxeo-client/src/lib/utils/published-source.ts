import type { NuxeoDocument } from '../models/document.model';

/**
 * The uid of the document a published copy was published from, or `null` for anything that is not
 * a published copy.
 *
 * A proxy names its source twice: `proxyTargetId` is the version it shows, `versionableId` the live
 * document that version was cut from. The live document is the one a user means by "the source"
 * (Web UI's publication list is keyed by it too), so this answers `versionableId`. A version
 * carries `versionableId` as well, which is why `isProxy` is checked first.
 *
 * Naming the uid is not permission to show it: a reader of the section may not be allowed to read
 * the source. Read it as the user (`DocumentDetailService.getPublishedSource`) before linking.
 */
export function publishedSourceUid(doc: NuxeoDocument | null | undefined): string | null {
  if (!doc?.isProxy) return null;
  const uid = doc.versionableId;
  return uid && uid !== doc.uid ? uid : null;
}
