import type { NuxeoDocument } from '@nuxeo/satori-platform/nuxeo-client';

/** Principals that are everyone with that role, not a person the collection was shared with. */
const NOT_A_PERSON = new Set(['Administrator', 'administrators', 'Everyone']);

/**
 * Who a collection is shared with: the principals its local ACL grants access to, other than the
 * owner, the administrators and `Everyone`, each once and in the order granted. Read from the `acls`
 * enricher, so it costs no request.
 *
 * It says only what the ACLs say. A collection whose ACLs were not returned is shared with no one, so
 * the word is never claimed without a reason.
 */
export function sharedWith(doc: NuxeoDocument, currentUser: string | null): string[] {
  const acls = doc.contextParameters?.acls ?? [];
  const names = acls
    .filter((acl) => acl.name === 'local')
    .flatMap((acl) => acl.aces ?? [])
    .filter(
      (ace) =>
        ace.granted !== false &&
        (ace.status === undefined || ace.status === 'effective') &&
        !!ace.username &&
        ace.username !== currentUser &&
        !NOT_A_PERSON.has(ace.username),
    )
    .map((ace) => ace.username);
  return [...new Set(names)];
}

/** Whether a collection is shared: someone other than its owner, the administrators and `Everyone` has access. */
export function isSharedCollection(doc: NuxeoDocument, currentUser: string | null): boolean {
  return sharedWith(doc, currentUser).length > 0;
}
