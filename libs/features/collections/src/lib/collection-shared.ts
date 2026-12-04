import type { NuxeoDocument } from '@nuxeo/satori-platform/nuxeo-client';

/** Principals that are everyone with that role, not a person the collection was shared with. */
const NOT_A_PERSON = new Set(['Administrator', 'administrators', 'Everyone']);

/**
 * Whether a collection is shared: its local ACL grants access to someone other than its owner, the
 * administrators and `Everyone`. Read from the `acls` enricher, so it costs no request.
 *
 * It says only what the ACLs say. A collection whose ACLs were not returned is not called shared, so
 * the label is never claimed without a reason.
 */
export function isSharedCollection(doc: NuxeoDocument, currentUser: string | null): boolean {
  const acls = doc.contextParameters?.acls ?? [];
  return acls
    .filter((acl) => acl.name === 'local')
    .flatMap((acl) => acl.aces ?? [])
    .some(
      (ace) =>
        ace.granted !== false &&
        (ace.status === undefined || ace.status === 'effective') &&
        !!ace.username &&
        ace.username !== currentUser &&
        !NOT_A_PERSON.has(ace.username),
    );
}
