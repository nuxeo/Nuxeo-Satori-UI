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

/** `core.some` over the listed rules. */
function some(...rules: readonly ExtensionRule[]): ExtensionRuleRef {
  return { type: 'core.some', parameters: rules };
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
    // The guide's Satori folder, as the design draws the entry in the file menu.
    icon: 'folder',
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

/**
 * The header's targets are in the trash: the one target (`app.rules.isTrashed`), or every one of
 * several (`app.rules.isTrashedSelection`, which reads the documents the Trash page publishes as
 * `selection`). A rule, not a page check, so a manifest can move an entry in or out of the Trash's
 * header exactly as it customises Browse's (NXSAT-883).
 */
const TRASHED_TARGETS: ExtensionRuleRef = some(
  'app.rules.isTrashed',
  'app.rules.isTrashedSelection',
);

/** The negation of {@link TRASHED_TARGETS}: true with no document in focus, as in Browse. */
const NOT_TRASHED_TARGETS: ExtensionRuleRef = not(TRASHED_TARGETS);

/** Visible only for one target, a file that is not trashed: what Download needs. */
const SINGLE_FILE: ExtensionRuleRef = every('app.rules.isNotTrashed', 'app.rules.hasFile');

/**
 * Not a collection: one opens in Collections, which has no Start Process panel or Permissions tab,
 * and the preview has nothing to show for one.
 */
const NOT_COLLECTION: ExtensionRule = not({
  type: 'app.rules.hasFacet',
  parameters: ['Collection'],
});
/** Not a version or a publication, which Nuxeo marks `Immutable`: Edit and Rename. */
const MUTABLE: ExtensionRule = not({ type: 'app.rules.hasFacet', parameters: ['Immutable'] });
/**
 * One target the user may remove from its folder, as the row menu asks; several targets are not
 * gated, as a document rule cannot read them all, and Nuxeo refuses the ones the user may not move.
 */
const REMOVABLE_TARGET: ExtensionRuleRef = some(
  'app.rules.hasMultipleSelection',
  'app.rules.canRemove',
);

/**
 * A page header's actions on its targets: the checked rows, or the active row when none is checked
 * (UX guide v0.3, Layout, "App header", and Behaviours, "Header actions"). Browse resolves it with
 * `selectionCount` set to the number of targets and, for one target, `document` set to it, so
 * `app.rules.hasSingleSelection` and `app.rules.hasMultipleSelection` count targets and the document
 * rules read the target's own permissions and state. With several targets `document` is `null`, so
 * every entry gated by a document rule — `app.rules.isNotTrashed` among them — is hidden then.
 *
 * Inline, in this order: Restore (trashed targets only), Copy link, Add to collection, Preview,
 * then Show details after a divider.
 * The rest are in the More actions menu, in the guide's order and groups (Components, "Menu (More
 * actions, Satori Menu/Basic)") — Download | Start Process, Favourite | Add to Clipboard, Move, Copy,
 * Export, Delete | Information, Manage Versions, Permissions — with the existing Nuxeo actions placed as
 * NXSAT-868 decided on 9 Dec: Edit, Rename and Lock/Unlock with Start Process, Compare with the
 * clipboard group, Export between Copy and Delete as the guide has it, and Share, Publish and Notify Me
 * with Information. Download becomes
 * Download zip for several targets. Not here, as NXSAT-868 decided: Review AI suggestions, Edit
 * Offline, Edit Aspects, Manage Rules, Security Marks, Manage Holds. Upload New Version, which the
 * guide lists, needs an upload dialog nobody has designed yet, so it is not offered.
 *
 * The groups are in {@link PACKAGED_HEADER_ACTION_GROUPS}; a descriptor's own `group` outranks it, and
 * an entry a manifest adds without one joins the group of the entry before it
 * ({@link headerActionGroups}).
 *
 * The Trash page resolves the same slot (NXSAT-883), with the target documents also published as
 * `selection`, so {@link TRASHED_TARGETS} can tell trashed targets apart however many there are.
 * There Restore comes first in the row and Delete permanently is in the menu; every other entry is
 * gated on targets that are not trashed, or was already `app.rules.isNotTrashed`, and drops out.
 *
 * Four entries run the bulk-action handlers through `action`, because those already act on the
 * targets (`SelectionService.targets()`): Add to collection, Download zip, Add to Clipboard and
 * Compare. A customer handler registered for the `app.bulkActions.*` ID therefore changes both bars.
 *
 * As everywhere, these rules decide what the interface offers. Nuxeo checks the permission on the
 * request itself.
 */
export const PACKAGED_HEADER_ACTIONS: readonly ExtensionActionDescriptor[] = [
  {
    // The Trash's first action (UX guide, Behaviours, "Header actions": "In Trash the first action
    // is Restore"). Satori `restore`, the prototype's Restore icon.
    id: 'app.headerActions.restore',
    labelKey: 'action.header-actions-restore',
    label: 'Restore',
    icon: 'restore',
    order: 5,
    rule: every('app.rules.hasSelection', TRASHED_TARGETS),
  },
  {
    // Not in the Trash, where Restore takes its place (UX guide and prototype).
    id: 'app.headerActions.copyLink',
    labelKey: 'action.header-actions-copy-link',
    label: 'Copy link',
    icon: 'url',
    order: 10,
    pinned: true,
    rule: every('app.rules.hasSingleSelection', NOT_TRASHED_TARGETS),
  },
  {
    // Folders and workspaces are collectable. Browse disables it, saying "Can't be added to a
    // collection", only when Nuxeo refuses every target: each carries `NotCollectionMember`.
    // Not for trashed targets: Nuxeo adds one, but a collection's member list leaves trashed
    // documents out, so the document would vanish from the collection it was added to.
    id: 'app.headerActions.addToCollection',
    labelKey: 'action.header-actions-add-to-collection',
    label: 'Add to collection',
    icon: 'bookmark',
    order: 20,
    pinned: true,
    rule: every('app.rules.hasSelection', NOT_TRASHED_TARGETS),
    action: 'app.bulkActions.addToCollection',
  },
  {
    id: 'app.headerActions.preview',
    labelKey: 'action.header-actions-preview',
    label: 'Preview',
    icon: 'view',
    order: 30,
    pinned: true,
    // A collection opens in Collections; there is no document to view. One target only: with several
    // the eye moves into the More actions menu, disabled (NXSAT-906).
    rule: every(
      'app.rules.hasSingleSelection',
      'app.rules.isNotTrashed',
      not({ type: 'app.rules.hasFacet', parameters: ['Folderish'] }),
      NOT_COLLECTION,
    ),
  },
  {
    // A toggle: Browse sets `pressed` while the details panel is open, and turns the icon a quarter
    // anticlockwise, as the guide's icon audit says — Satori has no side-panel icon.
    id: 'app.headerActions.showDetails',
    labelKey: 'action.header-actions-show-details',
    label: 'Show details',
    icon: 'thumbnails',
    order: 40,
    // Not for a trashed target: the Trash page has no details panel to open (NXSAT-883).
    rule: every('app.rules.hasSingleSelection', NOT_TRASHED_TARGETS),
  },
  {
    id: 'app.headerActions.download',
    labelKey: 'action.header-actions-download',
    label: 'Download',
    icon: 'download',
    order: 110,
    overflow: true,
    rule: SINGLE_FILE,
  },
  {
    id: 'app.headerActions.downloadZip',
    labelKey: 'action.header-actions-download-zip',
    label: 'Download zip',
    icon: 'download',
    order: 110,
    overflow: true,
    // Not trashed, as Download is not.
    rule: every('app.rules.hasMultipleSelection', NOT_TRASHED_TARGETS),
    action: 'app.bulkActions.downloadZip',
  },
  {
    id: 'app.headerActions.startProcess',
    labelKey: 'action.header-actions-start-process',
    label: 'Start Process',
    icon: 'processes',
    order: 210,
    overflow: true,
    // Workflows run on documents; a folder opens in Browse, where there is nothing to start. A
    // collection opens in Collections, which has no Start Process panel.
    rule: every(
      'app.rules.isNotTrashed',
      not({ type: 'app.rules.hasFacet', parameters: ['Folderish'] }),
      NOT_COLLECTION,
    ),
  },
  {
    // A toggle: Browse sets `pressed` from the target's favourite state, so the menu shows a check.
    id: 'app.headerActions.favorite',
    labelKey: 'action.header-actions-favorite',
    label: 'Favourite',
    icon: 'star',
    order: 220,
    overflow: true,
    rule: 'app.rules.isNotTrashed',
    enabledRule: notBusy('target'),
  },
  {
    id: 'app.headerActions.edit',
    labelKey: 'action.header-actions-edit',
    label: 'Edit',
    icon: 'pencil',
    order: 230,
    overflow: true,
    rule: every('app.rules.isNotTrashed', 'app.rules.canWrite', MUTABLE),
  },
  {
    id: 'app.headerActions.rename',
    labelKey: 'action.header-actions-rename',
    label: 'Rename',
    icon: 'note_edit',
    order: 240,
    overflow: true,
    rule: every('app.rules.isNotTrashed', 'app.rules.canWrite', MUTABLE),
  },
  {
    // The icon shows the document's state, as the document page's lock pair does.
    id: 'app.headerActions.lock',
    labelKey: 'action.header-actions-lock',
    label: 'Lock',
    icon: 'unlocked',
    order: 250,
    overflow: true,
    rule: every(
      'app.rules.isNotTrashed',
      'app.rules.canWrite',
      not('app.rules.isLocked'),
      ...LOCKABLE,
    ),
    enabledRule: notBusy('target'),
  },
  {
    // Shown to every reader of a locked document, enabled for those who may write it: the lock's
    // owner and administrators, under Nuxeo's default lock policy. The server still decides.
    id: 'app.headerActions.unlock',
    labelKey: 'action.header-actions-unlock',
    label: 'Unlock',
    icon: 'lock',
    order: 250,
    overflow: true,
    rule: every('app.rules.isNotTrashed', 'app.rules.isLocked', ...LOCKABLE),
    enabledRule: every(notBusy('target'), 'app.rules.canWrite'),
  },
  {
    // "Hidden in the Clipboard and the Trash" (UX guide, Components, "Menu").
    id: 'app.headerActions.addToClipboard',
    labelKey: 'action.header-actions-add-to-clipboard',
    label: 'Add to Clipboard',
    icon: 'content_paste',
    order: 310,
    overflow: true,
    rule: every('app.rules.hasSelection', NOT_TRASHED_TARGETS),
    action: 'app.bulkActions.addToClipboard',
  },
  {
    id: 'app.headerActions.move',
    labelKey: 'action.header-actions-move',
    label: 'Move',
    icon: 'folder_shortcut',
    order: 320,
    overflow: true,
    // Not for trashed targets: Restore is the way out of the Trash. One target needs Remove, as the
    // row menu's Move does.
    rule: every('app.rules.hasSelection', NOT_TRASHED_TARGETS, REMOVABLE_TARGET),
  },
  {
    id: 'app.headerActions.copy',
    labelKey: 'action.header-actions-copy',
    label: 'Copy',
    icon: 'copy',
    order: 330,
    overflow: true,
    rule: every('app.rules.hasSelection', NOT_TRASHED_TARGETS),
  },
  {
    id: 'app.headerActions.delete',
    labelKey: 'action.header-actions-delete',
    label: 'Delete',
    icon: 'trash',
    order: 340,
    overflow: true,
    // A trashed target is in the trash already; Delete permanently is the Trash's delete. One target
    // needs Remove, as the row menu's Delete does.
    rule: every('app.rules.hasSelection', NOT_TRASHED_TARGETS, REMOVABLE_TARGET),
  },
  {
    // The Trash's delete, which cannot be undone: it asks first, with an "I understand" tick (the UX
    // guide's Expired Records pattern; the Trash's own is not designed). Satori `trash_x`, as the
    // trash list's own Delete permanently.
    id: 'app.headerActions.deletePermanently',
    labelKey: 'action.header-actions-delete-permanently',
    label: 'Delete permanently',
    icon: 'trash_x',
    order: 345,
    overflow: true,
    rule: every('app.rules.hasSelection', TRASHED_TARGETS),
  },
  {
    id: 'app.headerActions.compare',
    labelKey: 'action.header-actions-compare',
    label: 'Compare',
    icon: 'compare',
    order: 350,
    overflow: true,
    rule: every('app.rules.hasMultipleSelection', NOT_TRASHED_TARGETS),
    action: 'app.bulkActions.compare',
  },
  {
    // The details panel, as Show details opens it (NXSAT-868: the two are the same panel).
    id: 'app.headerActions.information',
    labelKey: 'action.header-actions-information',
    label: 'Information',
    icon: 'info',
    order: 410,
    overflow: true,
    // As Show details: the Trash page has no details panel.
    rule: every('app.rules.hasSingleSelection', NOT_TRASHED_TARGETS),
  },
  {
    id: 'app.headerActions.manageVersions',
    labelKey: 'action.header-actions-manage-versions',
    label: 'Manage Versions',
    icon: 'restore',
    order: 420,
    overflow: true,
    rule: every(
      'app.rules.isNotTrashed',
      { type: 'app.rules.hasFacet', parameters: ['Versionable'] },
      not({ type: 'app.rules.hasFacet', parameters: ['Folderish'] }),
    ),
  },
  {
    id: 'app.headerActions.permissions',
    labelKey: 'action.header-actions-permissions',
    label: 'Permissions',
    icon: 'users',
    order: 430,
    overflow: true,
    // A collection opens in Collections, which has no Permissions tab to send it to.
    rule: every('app.rules.isNotTrashed', NOT_COLLECTION),
  },
  {
    // After Permissions, as the design repo's behaviours.md places it ("Permissions and History
    // for files and folders"): a folder's History tab in Browse, a file's on its page, and in the
    // full-screen viewer a History screen over the file.
    id: 'app.headerActions.history',
    labelKey: 'action.header-actions-history',
    label: 'History',
    icon: 'restore',
    order: 435,
    overflow: true,
    // As Permissions: a collection's History is a Collections screen, and the Trash has none.
    rule: every('app.rules.isNotTrashed', NOT_COLLECTION),
  },
  {
    id: 'app.headerActions.share',
    labelKey: 'action.header-actions-share',
    label: 'Share',
    icon: 'share',
    order: 440,
    overflow: true,
    rule: 'app.rules.isNotTrashed',
  },
  {
    id: 'app.headerActions.publish',
    labelKey: 'action.header-actions-publish',
    label: 'Publish',
    icon: 'publish',
    order: 450,
    overflow: true,
    rule: every('app.rules.isNotTrashed', 'app.rules.canPublish'),
  },
  {
    // Between Copy and Delete, as the guide has it (Behaviours, "Export"), and for several targets as
    // well as one: the dialog says "Export N items" and offers the formats that fit.
    id: 'app.headerActions.export',
    labelKey: 'action.header-actions-export',
    label: 'Export',
    icon: 'file_export',
    order: 335,
    overflow: true,
    rule: every('app.rules.hasSelection', NOT_TRASHED_TARGETS),
  },
  {
    // A toggle: Browse sets `pressed` from the target's subscription, so the menu shows a check.
    id: 'app.headerActions.subscribe',
    labelKey: 'action.header-actions-subscribe',
    label: 'Notify Me',
    icon: 'bell',
    order: 470,
    overflow: true,
    rule: 'app.rules.isNotTrashed',
    enabledRule: notBusy('target'),
  },
];

/**
 * The group of each packaged header action. A divider is drawn where the group changes, in the row
 * (Preview | Show details) and in the More actions menu (UX guide, Components, "Menu").
 */
export const PACKAGED_HEADER_ACTION_GROUPS: Readonly<Record<string, string>> = {
  'app.headerActions.restore': 'target',
  'app.headerActions.copyLink': 'target',
  'app.headerActions.addToCollection': 'target',
  'app.headerActions.preview': 'target',
  'app.headerActions.showDetails': 'details',
  'app.headerActions.download': 'download',
  'app.headerActions.downloadZip': 'download',
  'app.headerActions.startProcess': 'work',
  'app.headerActions.favorite': 'work',
  'app.headerActions.edit': 'work',
  'app.headerActions.rename': 'work',
  'app.headerActions.lock': 'work',
  'app.headerActions.unlock': 'work',
  'app.headerActions.addToClipboard': 'organise',
  'app.headerActions.move': 'organise',
  'app.headerActions.copy': 'organise',
  'app.headerActions.delete': 'organise',
  'app.headerActions.deletePermanently': 'organise',
  'app.headerActions.compare': 'organise',
  'app.headerActions.information': 'manage',
  'app.headerActions.manageVersions': 'manage',
  'app.headerActions.permissions': 'manage',
  'app.headerActions.history': 'manage',
  'app.headerActions.share': 'manage',
  'app.headerActions.publish': 'manage',
  'app.headerActions.export': 'organise',
  'app.headerActions.subscribe': 'manage',
};

/**
 * The group of each entry of one section of the header — the row, or the menu — in display order.
 *
 * An entry's own `group` comes first (NXSAT-880): a string is its group, and `null` is no group. An
 * entry without one takes the packaged group for its id, and any other entry the group of the entry
 * before it, so an action a manifest adds at order 325 sits inside the clipboard group rather than
 * breaking it. An unknown entry first in its section, or after one in no group, has no group.
 *
 * Takes the descriptors, or their bare ids as it did before descriptors had a `group`; an id reads
 * as a descriptor with no `group` of its own.
 */
export function headerActionGroups(
  entries: readonly (string | Pick<ExtensionActionDescriptor, 'id' | 'group'>)[],
): readonly (string | undefined)[] {
  let previous: string | undefined;
  return entries.map((entry) => {
    const { id, group } = typeof entry === 'string' ? { id: entry, group: undefined } : entry;
    if (group !== undefined) previous = group ?? undefined;
    else previous = PACKAGED_HEADER_ACTION_GROUPS[id] ?? previous;
    return previous;
  });
}
