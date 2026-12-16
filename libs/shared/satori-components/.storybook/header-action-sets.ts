import { Injector } from '@angular/core';
import {
  DOCUMENT_RULE_EVALUATORS,
  EMPTY_EXTENSION_RULE_CONTEXT,
  EXTENSION_SLOTS,
  ExtensionRuleRegistry,
  ExtensionSlotRegistry,
  NO_EXTENSION_SLOT_OVERRIDES,
  PACKAGED_HEADER_ACTIONS,
  SURFACE_RULE_EVALUATORS,
  descriptorLabel,
  type ExtensionActionDescriptor,
  type ExtensionRuleContext,
} from '@nuxeo/satori-platform/extensions';

import type { NxsToolbarAction } from '../src/lib/document-toolbar/document-toolbar.component';
import {
  nxsHeaderActionEntries,
  nxsHeaderActionPressed,
} from '../src/lib/document-toolbar/header-action-entries';

/**
 * The page header's action sets, for the action bar's stories: the packaged `headerActions` slot,
 * resolved by the real slot and rule registries for a target, then mapped to bar entries by
 * `nxsHeaderActionEntries` and `nxsHeaderActionPressed`, the functions Browse and the Trash map them
 * with — so the groups, the toggles, Show details' rotated icon and Delete permanently's error
 * colour are the pages' own, not a copy.
 *
 * The rules decide the set, so a change to the packaged entries or their rules changes these
 * stories; each story's play function pins the order it expects, and fails on the change. The
 * Satori adapter's Storybook has the same helper beside its own stories, because one library's
 * `.storybook/` cannot import another's; the play functions there pin the same orders.
 */

type HeaderDocument = NonNullable<ExtensionRuleContext['document']>;

const WRITE = ['Read', 'Write', 'ReadWrite', 'AddChildren', 'Remove', 'Everything'];

/** A File the user may write, with a main blob: the active row in Browse. */
export const HEADER_FILE: HeaderDocument = {
  uid: 'file-1',
  title: 'Product imagery',
  type: 'File',
  path: '/default-domain/workspaces/marketing/product-imagery',
  state: 'project',
  facets: ['Versionable', 'Downloadable', 'Commentable'],
  lastModified: '2026-12-09T10:00:00.000Z',
  properties: { 'file:content': { name: 'product-imagery.zip', data: 'blob' } },
  contextParameters: { permissions: WRITE },
};

/** The same File in the trash: the active row in the Trash. */
export const HEADER_TRASHED_FILE: HeaderDocument = {
  ...HEADER_FILE,
  uid: 'file-2',
  title: 'Q3 report',
  path: '/default-domain/workspaces/marketing/q3-report',
  isTrashed: true,
};

/** Browse with one target: the active row, or one checked row. Notify Me is on, Favourite off. */
export const BROWSE_ONE_TARGET: ExtensionRuleContext = {
  ...EMPTY_EXTENSION_RULE_CONTEXT,
  document: HEADER_FILE,
  selectionCount: 1,
  flags: { favorite: false, subscribed: true, locked: false, 'busy.target': false },
};

/** Browse with two checked rows: no focused document, as Browse resolves several targets. */
export const BROWSE_SEVERAL_TARGETS: ExtensionRuleContext = {
  ...EMPTY_EXTENSION_RULE_CONTEXT,
  document: null,
  selectionCount: 2,
  flags: { favorite: false, subscribed: false, locked: false, 'busy.target': false },
};

/** The Trash with one target: its documents are published as `selection` too. */
export const TRASH_ONE_TARGET: ExtensionRuleContext = {
  ...EMPTY_EXTENSION_RULE_CONTEXT,
  document: HEADER_TRASHED_FILE,
  selection: [HEADER_TRASHED_FILE],
  selectionCount: 1,
};

const injector = Injector.create({
  providers: [
    { provide: ExtensionRuleRegistry, deps: [] },
    { provide: ExtensionSlotRegistry, deps: [] },
  ],
});
const rules = injector.get(ExtensionRuleRegistry);
rules.registerRules(DOCUMENT_RULE_EVALUATORS);
rules.registerRules(SURFACE_RULE_EVALUATORS);
const slots = injector.get(ExtensionSlotRegistry);
slots.register(EXTENSION_SLOTS.headerActions, PACKAGED_HEADER_ACTIONS);

/**
 * The header's entries for a target, as `page` draws them. `detailsOpen` is Browse's details
 * panel, which Show details' `pressed` follows.
 */
export function headerEntries(
  page: 'browse' | 'trash',
  context: ExtensionRuleContext,
  { detailsOpen = false }: { readonly detailsOpen?: boolean } = {},
): readonly NxsToolbarAction[] {
  const detailed = slots.resolveDetailed<ExtensionActionDescriptor>(
    EXTENSION_SLOTS.headerActions,
    NO_EXTENSION_SLOT_OVERRIDES,
    context,
  );
  const actions = detailed.filter((entry) => entry.applies).map((entry) => entry.element);
  // Browse keeps three actions in the row, the Trash does not (NXSAT-906).
  const layout =
    page === 'browse'
      ? {
          displaced: detailed
            .filter((entry) => !entry.applies && entry.element.pinned)
            .map((entry) => entry.element),
        }
      : undefined;
  return nxsHeaderActionEntries(
    actions,
    (action) => {
      // The Trash draws no toggles.
      const pressed =
        page === 'browse' ? nxsHeaderActionPressed(action.id, context, detailsOpen) : undefined;
      return {
        label: descriptorLabel(action, (key) => key),
        disabled: !rules.evaluate(action.enabledRule, context),
        ...(pressed === undefined ? {} : { pressed }),
      };
    },
    layout,
  );
}
