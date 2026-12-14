/**
 * Asks Nuxeo to index the change in its search index before it answers: `nx-es-sync: true`.
 *
 * NXQL searches (`/search/lang/NXQL/execute`, the page providers) are answered from OpenSearch,
 * which Nuxeo otherwise updates asynchronously after the transaction commits. A list that reads
 * itself again as soon as a write has succeeded — the dashboard's widgets, the drawer's panels,
 * Search, after an action from the full-screen viewer (`DocumentChanges`) — would then get the
 * document as it was: its old title, or still listed after it went to the trash (NXSAT-867).
 *
 * Sent on the single-document writes a user waits for: rename and edit, lock, favourite,
 * subscription, trash, and one document's copy or move. Not on bulk writes, where waiting for the
 * index on every request would cost more than a list a moment behind.
 */
export const SYNC_INDEXING_HEADERS: Readonly<Record<string, string>> = { 'nx-es-sync': 'true' };
