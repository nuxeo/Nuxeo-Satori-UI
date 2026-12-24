import type { NuxeoDocument } from '@nuxeo/satori-platform/nuxeo-client';

import type { NxsHeadingLevel } from '../heading-level';

/**
 * The ID the app registers its document properties panel under: General info, Collections,
 * Attachments and the rest, with inline editing and the Comments tab. Browse, document detail and
 * the viewer render it through `<lib-extension-outlet [componentId]="NXS_DETAILS_PANEL_ID">`, so a
 * customer library that re-registers this ID replaces the panel in all three.
 *
 * Not the ID of `nxs-details-panel`: that component is only the frame (heading, tabs, close button)
 * the registered panel draws in.
 */
export const NXS_DETAILS_PANEL_ID = 'nxs.components.detailsPanel';

/**
 * What a host passes as `componentInputs` to {@link NXS_DETAILS_PANEL_ID}. Callbacks are inputs,
 * not outputs, because an extension outlet sets inputs only, as for `nxs.components.permissionsPanel`.
 * A replacement registered under the ID receives the same object.
 *
 * A type alias, not an interface: `componentInputs` takes `Readonly<Record<string, unknown>>`, and an
 * interface has no implicit index signature, so a host could not pass a typed object.
 */
export type NxsDetailsPanelInputs = {
  /** What the host has for the document. The panel reads the full document by its `uid`. `null` shows nothing. */
  readonly document: NuxeoDocument | null;
  /** Whether the panel shows a close button. The viewer passes `false`. Default `true`. */
  readonly closable?: boolean;
  /**
   * Whether Edit and Save are filled primary buttons rather than tonal ones. The UX guide allows one
   * primary button on screen, so a host without a primary action of its own (the viewer) passes
   * `true`. Default `false`.
   */
  readonly primaryActions?: boolean;
  /** The level of the sections' headings (General info, Tags, …). Default `3`. */
  readonly headingLevel?: NxsHeadingLevel;
  /**
   * The most characters a comment, reply or edit may hold, counted under the box. `null` sets
   * none. Left out, the deployment's `comments.maxLength` (bootstrap.json) applies, else `250` (the
   * ticket's rule; Nuxeo itself sets no limit on `comment:text`).
   */
  readonly commentMaxLength?: number | null;
  /** The close button was pressed. */
  readonly onClose?: (() => void) | null;
  /**
   * Edit mode started (`true`) or ended (`false`). A host keeps the panel on the document while it
   * is `true`: Browse does not follow the selection, and the viewer disables Previous and Next.
   */
  readonly onEditingChange?: ((editing: boolean) => void) | null;
  /** A collection chip was opened. Where to go is the host's choice. */
  readonly onCollectionOpen?: ((collectionUid: string) => void) | null;
  /**
   * Add to collection was pressed. The host opens its own dialog. A host may return a promise of
   * whether the document was added, and on `true` the panel reads it again, so the new collection
   * shows at once. Without it the link is not shown.
   */
  readonly onAddToCollection?: ((doc: NuxeoDocument) => void | Promise<boolean>) | null;
  /** A save or attachment change succeeded, with the document as stored, so the host can refresh. */
  readonly onSaved?: ((doc: NuxeoDocument) => void) | null;
};

/**
 * The ID of the dialog that adds documents to a collection. The app registers its own (the
 * collection picker of the document page and the bulk action); a host that cannot import that
 * feature, such as the full-screen viewer, opens whatever this ID resolves to, with
 * {@link NxsAddToCollectionDialogData}, and offers nothing when it resolves to nothing. The dialog
 * closes with `true` when it added the documents.
 */
export const NXS_ADD_TO_COLLECTION_DIALOG_ID = 'nxs.components.addToCollectionDialog';

/** What {@link NXS_ADD_TO_COLLECTION_DIALOG_ID} is opened with: the documents to add, by uid and title. */
export type NxsAddToCollectionDialogData = {
  readonly documents: readonly { readonly id: string; readonly title: string }[];
};
