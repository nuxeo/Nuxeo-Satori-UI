import type { ExtensionActionDescriptor } from './extension-actions';
import type { ExtensionRule, ExtensionRuleRef } from './extension-rules';

/** `core.not` over one rule — the negative half of a toggle, written once. */
function not(rule: ExtensionRule): ExtensionRuleRef {
  return { type: 'core.not', parameters: [rule] };
}

/** `core.every` over the listed rules. */
function every(...rules: readonly ExtensionRule[]): ExtensionRuleRef {
  return { type: 'core.every', parameters: rules };
}

/** `app.rules.isNotBusy` for one named operation. */
function notBusy(operation: string): ExtensionRuleRef {
  return { type: 'app.rules.isNotBusy', parameters: [operation] };
}

/**
 * Nuxeo Web UI never offers locking on a version, an immutable document or the repository
 * root. Versions carry the `Immutable` facet, so the facet covers both.
 */
const LOCKABLE: readonly ExtensionRule[] = [
  not({ type: 'app.rules.hasFacet', parameters: ['Immutable'] }),
  not({ type: 'app.rules.isType', parameters: ['Root'] }),
];

/**
 * The bulk actions the product ships with.
 *
 * The same six controls, in the same order, with the same icons and tooltips
 * that `selection-topbar.component.html` held as fixed markup before this
 * change — reproducing today's behaviour exactly is the requirement. What
 * changed is that each is now **addressable by id**, so hiding, reordering,
 * relabelling or rule-gating one is a manifest edit, and adding one is a
 * registration rather than an edit to three files across two projects.
 *
 * Note what is deliberately **not** here: permission rules. Today's topbar
 * offers all six regardless of what the user may do with the selection, and
 * `ExtensionRuleContext.selection` is still empty, so adding
 * `app.rules.canRemoveSelection` to Delete would hide it from everyone. The
 * server-side Nuxeo permission is, as always, the thing that actually decides.
 */
export const PACKAGED_BULK_ACTIONS: readonly ExtensionActionDescriptor[] = [
  {
    id: 'app.bulkActions.downloadZip',
    labelKey: 'action.bulk-actions-download-zip',
    label: 'Download All as Zip',
    icon: 'download',
    order: 10,
  },
  {
    id: 'app.bulkActions.addToCollection',
    labelKey: 'action.bulk-actions-add-to-collection',
    label: 'Add to Collection',
    icon: 'bookmark',
    order: 20,
  },
  {
    id: 'app.bulkActions.compare',
    labelKey: 'action.bulk-actions-compare',
    label: 'Compare',
    icon: 'compare',
    order: 30,
    // Visible but disabled below two documents, which is what the fixed markup's
    // `[disabled]="selectedCount() < 2"` did.
    enabledRule: 'app.rules.hasMultipleSelection',
  },
  {
    id: 'app.bulkActions.addToClipboard',
    labelKey: 'action.bulk-actions-add-to-clipboard',
    label: 'Add to Clipboard',
    icon: 'content_paste',
    order: 40,
  },
  {
    id: 'app.bulkActions.publish',
    labelKey: 'action.bulk-actions-publish',
    label: 'Publish Document',
    icon: 'publish',
    order: 50,
  },
  {
    id: 'app.bulkActions.delete',
    labelKey: 'action.bulk-actions-delete',
    label: 'Delete selected',
    icon: 'trash',
    order: 60,
  },
];

/**
 * The document-detail toolbar and its overflow menu.
 *
 * The same controls, in the same order, with the same icons, tooltips and
 * gating that `document-detail.html` held as fixed markup — the `@if`
 * conditions that wrapped each button are now `rule`s, and the `[disabled]`
 * bindings that read `actionInProgress()` are now `enabledRule`s over
 * `app.rules.isNotBusy`. The lock pair has since moved to Web UI's behaviour:
 * its icon shows the document's state and Unlock is shown to every reader.
 *
 * `overflow: true` puts an entry behind the "More actions" menu. A manifest
 * promotes one to the toolbar by restating its id with `"overflow": false`.
 *
 * Each toggle is **two descriptors gated by opposite rules** rather than one
 * whose label the component swaps, so a customer relabelling "Notify Me"
 * without relabelling "Unsubscribe" gets exactly that.
 */
export const PACKAGED_DOCUMENT_TOOLBAR_ACTIONS: readonly ExtensionActionDescriptor[] = [
  {
    id: 'app.toolbar.edit',
    labelKey: 'action.toolbar-edit',
    label: 'Edit',
    icon: 'pencil',
    order: 10,
    // Not `Immutable`: Nuxeo marks versions and publications so, and a version's `permissions`
    // enricher still lists `Write` while the server refuses the edit. Web UI hides Edit on both.
    rule: every(
      'app.rules.isNotTrashed',
      'app.rules.canWrite',
      not({ type: 'app.rules.hasFacet', parameters: ['Immutable'] }),
      not('app.rules.isNote'),
    ),
  },
  {
    // A Note's body belongs to the inline editor in the View tab, so this pencil
    // only ever reaches metadata and says so. Two descriptors rather than a
    // component-swapped label, for the same reason as the toggles above.
    id: 'app.toolbar.editProperties',
    labelKey: 'action.toolbar-edit-properties',
    label: 'Edit properties',
    icon: 'pencil',
    order: 10,
    rule: every(
      'app.rules.isNotTrashed',
      'app.rules.canWrite',
      not({ type: 'app.rules.hasFacet', parameters: ['Immutable'] }),
      'app.rules.isNote',
    ),
  },
  {
    id: 'app.toolbar.addToCollection',
    labelKey: 'action.toolbar-add-to-collection',
    label: 'Add to collection',
    icon: 'bookmark',
    order: 20,
    rule: 'app.rules.isNotTrashed',
  },
  {
    id: 'app.toolbar.delete',
    labelKey: 'action.toolbar-delete',
    label: 'Delete',
    icon: 'trash',
    order: 30,
    rule: every('app.rules.isNotTrashed', 'app.rules.canRemove'),
    enabledRule: notBusy('trash'),
  },
  {
    // The icon shows the document's state, as Web UI's does: open padlock while unlocked.
    id: 'app.toolbar.lock',
    labelKey: 'action.toolbar-lock',
    label: 'Lock',
    icon: 'unlocked',
    order: 40,
    rule: every(
      'app.rules.isNotTrashed',
      'app.rules.canWrite',
      not('app.rules.isLocked'),
      ...LOCKABLE,
    ),
    enabledRule: notBusy('lock'),
  },
  {
    // Shown to anyone who can read a locked document, so they can see who holds it. Nuxeo's
    // default lock policy takes Write on a locked document away from everyone but its owner and
    // administrators, so `canWrite` enables it for exactly them; the server still decides.
    id: 'app.toolbar.unlock',
    labelKey: 'action.toolbar-unlock',
    label: 'Unlock',
    icon: 'lock',
    order: 40,
    rule: every('app.rules.isNotTrashed', 'app.rules.isLocked', ...LOCKABLE),
    enabledRule: every(notBusy('lock'), 'app.rules.canWrite'),
  },
  {
    id: 'app.toolbar.addToFavorites',
    labelKey: 'action.toolbar-add-to-favorites',
    label: 'Add to Favorites',
    icon: 'star',
    order: 50,
    overflow: true,
    rule: every('app.rules.isNotTrashed', not('app.rules.isFavorite')),
    enabledRule: notBusy('favorite'),
  },
  {
    id: 'app.toolbar.removeFromFavorites',
    labelKey: 'action.toolbar-remove-from-favorites',
    label: 'Remove from Favorites',
    icon: 'star',
    order: 50,
    overflow: true,
    rule: every('app.rules.isNotTrashed', 'app.rules.isFavorite'),
    enabledRule: notBusy('favorite'),
  },
  {
    id: 'app.toolbar.share',
    labelKey: 'action.toolbar-share',
    label: 'Share',
    icon: 'share',
    order: 60,
    overflow: true,
    rule: 'app.rules.isNotTrashed',
  },
  {
    id: 'app.toolbar.publish',
    labelKey: 'action.toolbar-publish',
    label: 'Publish document',
    icon: 'publish',
    order: 70,
    overflow: true,
    // Web UI's `isPublishable`, which offers a version too: `canWrite` would read the live
    // document's `Write` off a version's enricher, and `hasVersion` is not Web UI's condition.
    rule: every('app.rules.isNotTrashed', 'app.rules.canPublish'),
  },
  {
    id: 'app.toolbar.subscribe',
    labelKey: 'action.toolbar-subscribe',
    label: 'Notify Me',
    icon: 'bell',
    order: 80,
    overflow: true,
    rule: every('app.rules.isNotTrashed', not('app.rules.isSubscribed')),
    enabledRule: notBusy('subscribe'),
  },
  {
    id: 'app.toolbar.unsubscribe',
    labelKey: 'action.toolbar-unsubscribe',
    label: 'Unsubscribe',
    icon: 'bell',
    order: 80,
    overflow: true,
    rule: every('app.rules.isNotTrashed', 'app.rules.isSubscribed'),
    enabledRule: notBusy('subscribe'),
  },
  {
    id: 'app.toolbar.addToClipboard',
    labelKey: 'action.toolbar-add-to-clipboard',
    label: 'Add to Clipboard',
    icon: 'content_paste',
    order: 90,
    overflow: true,
    rule: every('app.rules.isNotTrashed', not('app.rules.isInClipboard')),
  },
  {
    id: 'app.toolbar.removeFromClipboard',
    labelKey: 'action.toolbar-remove-from-clipboard',
    label: 'Remove from Clipboard',
    icon: 'content_paste_off',
    order: 90,
    overflow: true,
    rule: every('app.rules.isNotTrashed', 'app.rules.isInClipboard'),
  },
  {
    // No rule: Export is the one entry the trashed banner leaves reachable, and
    // it was outside the `@if (!isTrashed())` block for exactly that reason.
    id: 'app.toolbar.export',
    labelKey: 'action.toolbar-export',
    label: 'Export',
    icon: 'download',
    order: 100,
    overflow: true,
    enabledRule: notBusy('export'),
  },
  {
    id: 'app.toolbar.startProcess',
    labelKey: 'action.toolbar-start-process',
    label: 'Start Process',
    icon: 'processes',
    order: 110,
    overflow: true,
    rule: 'app.rules.isNotTrashed',
  },
];

/**
 * The browse document context menu — the "More actions" menu on the browse
 * header, acting on the folder or document currently open.
 *
 * Named `contextMenu` because that is the slot it fills. **Browse has no
 * per-row menu**, in this build or before it: the slot's one-line description
 * said "row-level menu on a document list" while the only menu in
 * `browse.html` was this one. The id is the contract, so it stays; the
 * description in `docs/extension-reference.md` was corrected instead.
 */
export const PACKAGED_BROWSE_CONTEXT_MENU: readonly ExtensionActionDescriptor[] = [
  {
    id: 'app.contextMenu.share',
    labelKey: 'action.context-menu-share',
    label: 'Share',
    icon: 'share',
    order: 10,
  },
  {
    id: 'app.contextMenu.subscribe',
    labelKey: 'action.context-menu-subscribe',
    label: 'Notify Me',
    icon: 'bell',
    order: 20,
    rule: not('app.rules.isSubscribed'),
  },
  {
    id: 'app.contextMenu.unsubscribe',
    labelKey: 'action.context-menu-unsubscribe',
    label: 'Unsubscribe',
    icon: 'bell_off',
    order: 20,
    rule: 'app.rules.isSubscribed',
  },
  {
    id: 'app.contextMenu.export',
    labelKey: 'action.context-menu-export',
    label: 'Export',
    icon: 'import_export',
    order: 30,
  },
];

/**
 * The menu on each row of browse's document list, acting on that row's document.
 *
 * Each row resolves this slot with the row's document as the focused one, so `rule` and
 * `enabledRule` read that document's own permissions and properties, not the folder's. Rename
 * changes `dc:title`, as Web UI's title edit does; Copy to and Move to choose a destination folder
 * and run `Document.Copy` and `Document.Move`; Delete moves the document to the trash.
 *
 * As everywhere, these rules decide what the interface offers. Nuxeo checks the permission on the
 * request itself.
 */
export const PACKAGED_ROW_ACTIONS: readonly ExtensionActionDescriptor[] = [
  {
    id: 'app.rowActions.download',
    labelKey: 'action.row-actions-download',
    label: 'Download',
    icon: 'download',
    order: 10,
    rule: every('app.rules.isNotTrashed', 'app.rules.hasFile'),
  },
  {
    id: 'app.rowActions.rename',
    labelKey: 'action.row-actions-rename',
    label: 'Rename',
    icon: 'note_edit',
    order: 20,
    // Not `Immutable`, as Edit: a version's or publication's `permissions` still list `Write`
    // while the server refuses to change its title.
    rule: every(
      'app.rules.isNotTrashed',
      'app.rules.canWrite',
      not({ type: 'app.rules.hasFacet', parameters: ['Immutable'] }),
    ),
  },
  {
    id: 'app.rowActions.copyTo',
    labelKey: 'action.row-actions-copy-to',
    label: 'Copy to…',
    icon: 'copy',
    order: 30,
    rule: 'app.rules.isNotTrashed',
  },
  {
    id: 'app.rowActions.moveTo',
    labelKey: 'action.row-actions-move-to',
    label: 'Move to…',
    icon: 'folder_shortcut',
    order: 40,
    rule: every('app.rules.isNotTrashed', 'app.rules.canRemove'),
  },
  {
    id: 'app.rowActions.delete',
    labelKey: 'action.row-actions-delete',
    label: 'Delete',
    icon: 'trash',
    order: 50,
    rule: every('app.rules.isNotTrashed', 'app.rules.canRemove'),
  },
];

/** The ids of the collection page's own actions, which the page binds a handler to each of. */
export const COLLECTION_ACTIONS = {
  edit: 'app.collectionActions.edit',
  notify: 'app.collectionActions.notify',
  details: 'app.collectionActions.details',
  permissions: 'app.collectionActions.permissions',
  history: 'app.collectionActions.history',
  lock: 'app.collectionActions.lock',
  export: 'app.collectionActions.export',
  delete: 'app.collectionActions.delete',
  openLocation: 'app.collectionActions.openLocation',
} as const;

/**
 * The collection page's header actions, in the design's order: Edit, Notify me and Show details in
 * the row, the rest behind More.
 *
 * What is **not** a rule here is state the page itself holds: whether the person may edit or delete
 * this collection (read from its permissions), whether it can be locked, and how many files are
 * ticked, which decides between these entries and the files' own actions. Those still gate an entry
 * after the registry has resolved it. Notify me, Lock and Show details swap their text and icon
 * with the collection's state, so a manifest's relabelling reaches the default state only.
 */
export const PACKAGED_COLLECTION_ACTIONS: readonly ExtensionActionDescriptor[] = [
  {
    id: COLLECTION_ACTIONS.edit,
    labelKey: 'collections.collection-detail.edit-details',
    label: 'Edit collection',
    icon: 'pencil',
    order: 10,
  },
  {
    id: COLLECTION_ACTIONS.notify,
    labelKey: 'collections.collection-detail.notify',
    label: 'Notify me about this collection',
    icon: 'bell',
    order: 20,
  },
  {
    id: COLLECTION_ACTIONS.details,
    labelKey: 'collections.collection-detail.show-details',
    label: 'Show details',
    icon: 'thumbnails',
    order: 30,
  },
  {
    id: COLLECTION_ACTIONS.permissions,
    labelKey: 'collections.collection-detail.permissions',
    label: 'Permissions',
    icon: 'users',
    order: 40,
    overflow: true,
  },
  {
    id: COLLECTION_ACTIONS.history,
    labelKey: 'collections.collection-detail.history',
    label: 'History',
    icon: 'restore',
    order: 50,
    overflow: true,
  },
  {
    id: COLLECTION_ACTIONS.lock,
    labelKey: 'collections.collection-detail.lock',
    label: 'Lock',
    icon: 'lock',
    order: 60,
    overflow: true,
  },
  {
    id: COLLECTION_ACTIONS.export,
    labelKey: 'collections.collection-detail.export',
    label: 'Export',
    icon: 'file_export',
    order: 70,
    overflow: true,
  },
  {
    id: COLLECTION_ACTIONS.delete,
    labelKey: 'collections.collection-detail.delete-collection',
    label: 'Delete collection',
    icon: 'trash',
    order: 80,
    overflow: true,
  },
  {
    id: COLLECTION_ACTIONS.openLocation,
    labelKey: 'collections.collection-detail.open-location',
    label: 'Open original location',
    order: 90,
    overflow: true,
  },
];

/** The ids of the collection card's menu entries. */
export const COLLECTION_CARD_ACTIONS = {
  open: 'app.collectionCardMenu.open',
  permissions: 'app.collectionCardMenu.permissions',
  history: 'app.collectionCardMenu.history',
  delete: 'app.collectionCardMenu.delete',
} as const;

/**
 * The menu on each collection card. The icons are the design's: the eye Preview uses, two people,
 * the history arrow Restore uses, and the trash. Whether the person may delete the collection is
 * read by the grid from the collection's permissions, after the registry has resolved the entry.
 */
export const PACKAGED_COLLECTION_CARD_ACTIONS: readonly ExtensionActionDescriptor[] = [
  {
    id: COLLECTION_CARD_ACTIONS.open,
    labelKey: 'collections.collections-grid.menu-open',
    label: 'Open',
    icon: 'view',
    order: 10,
  },
  {
    id: COLLECTION_CARD_ACTIONS.permissions,
    labelKey: 'collections.collections-grid.menu-permissions',
    label: 'Permissions',
    icon: 'users',
    order: 20,
  },
  {
    id: COLLECTION_CARD_ACTIONS.history,
    labelKey: 'collections.collections-grid.menu-history',
    label: 'History',
    icon: 'restore',
    order: 30,
  },
  {
    id: COLLECTION_CARD_ACTIONS.delete,
    labelKey: 'collections.collections-grid.menu-delete',
    label: 'Delete collection',
    icon: 'trash',
    order: 40,
  },
];
