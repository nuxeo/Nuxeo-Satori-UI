import {
  headerActionGroups,
  type ExtensionActionDescriptor,
  type ExtensionRuleContext,
} from '@nuxeo/satori-platform/extensions';

import type { NxsToolbarAction } from './document-toolbar.component';

const SHOW_DETAILS = 'app.headerActions.showDetails';
const DELETE_PERMANENTLY = 'app.headerActions.deletePermanently';

/** What only the page that draws a header entry knows: its words, and whether it can be pressed. */
export interface NxsHeaderActionState {
  /** The entry's label, translated. */
  readonly label: string;
  /** Whether the entry is drawn disabled: its `enabledRule` refused it, or the page has a reason. */
  readonly disabled: boolean;
  /** Its tooltip, when the page words one other than the descriptor's own. */
  readonly tooltip?: string | null;
  /** A toggle's state, for the entries that are toggles; absent for the rest. */
  readonly pressed?: boolean;
}

/**
 * The page header's resolved `headerActions` as the action bar draws them (NXSAT-881). Browse, the
 * Trash and the action bar's stories all map them here, so the stories cannot drift from what the
 * pages draw: the row and the More actions menu grouped separately for their dividers
 * (`headerActionGroups`, which honours a descriptor's own `group`), the overflow flag, the icon, Show details' icon turned a quarter
 * anticlockwise (the UX guide's icon audit), and Delete permanently's label in the error colour (UX
 * guide, Components, "Expired Records").
 *
 * Keyed by ID, not by page, because the slot's rules already keep each entry on its page: Show
 * details is never offered on a trashed target, Delete permanently only on one.
 */
export function nxsHeaderActionEntries(
  actions: readonly ExtensionActionDescriptor[],
  state: (action: ExtensionActionDescriptor) => NxsHeaderActionState,
  layout?: NxsHeaderRowLayout,
): readonly NxsToolbarAction[] {
  const arranged = layout ? nxsArrangeHeaderRow(actions, layout) : actions;
  const displaced = new Set((layout?.displaced ?? []).map((action) => action.id));
  const groups = new Map<string, string | undefined>();
  for (const section of [
    arranged.filter((action) => !action.overflow),
    arranged.filter((action) => action.overflow),
  ]) {
    const assigned = headerActionGroups(section);
    section.forEach((action, index) => groups.set(action.id, assigned[index]));
  }
  return arranged.map((action) => {
    const { label, disabled, tooltip, pressed } = state(action);
    const group = groups.get(action.id);
    return {
      id: action.id,
      label,
      icon: action.icon,
      tooltip: tooltip === undefined ? (action.tooltip ?? null) : tooltip,
      // A pinned entry the page cannot offer is drawn, but never runs (NXSAT-906).
      disabled: disabled || displaced.has(action.id),
      overflow: !!action.overflow,
      ...(group ? { group } : {}),
      ...(pressed === undefined ? {} : { pressed }),
      ...(action.id === SHOW_DETAILS ? { iconRotation: 270 as const } : {}),
      ...(action.id === DELETE_PERMANENTLY ? { destructive: true } : {}),
    };
  });
}

/** The row's slot count when a host asks for a fixed row and names no other: the guide's three. */
export const NXS_HEADER_ROW_SLOTS = 3;

/**
 * Asks `nxsHeaderActionEntries` for a row that always holds the same number of contextual entries
 * (NXSAT-906), as the ticket words it: "three actions always stay visible".
 */
export interface NxsHeaderRowLayout {
  /** How many contextual entries the row holds. Defaults to {@link NXS_HEADER_ROW_SLOTS}. */
  readonly slots?: number;
  /**
   * The pinned entries whose rule refuses, from `resolveDetailed`. They go to the top of the More
   * actions menu, disabled and in their own order, and the first applicable menu entries take their
   * slots in the row.
   */
  readonly displaced: readonly ExtensionActionDescriptor[];
}

/**
 * The slot's entries in the order the row and the menu draw them for a fixed row.
 *
 * - the row: the entries the row holds, in the order the registry resolved them, with as many
 *   entries from the top of the menu as it takes to fill `slots` added after the last pinned one.
 *   The promoted entries are put in the pinned entries' group, so no divider falls between them;
 * - the menu: the displaced entries first, then the rest in their order. The action bar draws the
 *   divider where their group meets the next.
 *
 * Nothing moves when the pinned entries all apply, so a page whose targets suit every pinned entry
 * draws what it drew before.
 */
function nxsArrangeHeaderRow(
  actions: readonly ExtensionActionDescriptor[],
  layout: NxsHeaderRowLayout,
): readonly ExtensionActionDescriptor[] {
  const slots = layout.slots ?? NXS_HEADER_ROW_SLOTS;
  // A pinned entry is drawn in the row whether or not its descriptor also says `overflow`: pinning
  // is the manifest's word that it belongs there.
  // The row keeps the order the registry resolved, so an `order` override on any entry still moves
  // it; only the promoted entries are added, straight after the last pinned one.
  const rowEntries = actions
    .filter((action) => action.pinned || !action.overflow)
    .map((action) => (action.pinned && action.overflow ? { ...action, overflow: false } : action));
  const pinned = rowEntries.filter((action) => action.pinned);
  const menu = actions.filter((action) => action.overflow && !action.pinned);
  const fill = Math.max(0, slots - pinned.length);
  const group = pinned.length > 0 ? headerActionGroups(pinned)[0] : 'target';
  const promoted = menu
    .slice(0, fill)
    .map((action) => ({ ...action, overflow: false, group: group ?? 'target' }));
  const lastPinned = rowEntries.map((action) => action.pinned).lastIndexOf(true);
  const row = [
    ...rowEntries.slice(0, lastPinned + 1),
    ...promoted,
    ...rowEntries.slice(lastPinned + 1),
  ];
  // The registry's own comparison (`sortByOrder`): only an `undefined` order sorts last, so an
  // explicit `null` still takes part as 0.
  const orderOf = (action: ExtensionActionDescriptor): number =>
    action.order === undefined ? Number.MAX_SAFE_INTEGER : action.order;
  const displaced = [...layout.displaced]
    .sort((a, b) => orderOf(a) - orderOf(b))
    .map((action) => ({ ...action, overflow: true }));
  return [...row, ...displaced, ...menu.slice(fill)];
}

/**
 * Whether one of the header's packaged toggles is on: Show details follows the page's details
 * panel, Favourite and Notify Me the target's `favorite` and `subscribed` flags. `undefined` for an
 * entry that is not a toggle.
 */
export function nxsHeaderActionPressed(
  id: string,
  context: Pick<ExtensionRuleContext, 'flags'>,
  detailsOpen: boolean,
): boolean | undefined {
  switch (id) {
    case SHOW_DETAILS:
      return detailsOpen;
    case 'app.headerActions.favorite':
      return context.flags['favorite'] === true;
    case 'app.headerActions.subscribe':
      return context.flags['subscribed'] === true;
    default:
      return undefined;
  }
}
