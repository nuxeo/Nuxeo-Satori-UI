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
): readonly NxsToolbarAction[] {
  const groups = new Map<string, string | undefined>();
  for (const section of [
    actions.filter((action) => !action.overflow),
    actions.filter((action) => action.overflow),
  ]) {
    const assigned = headerActionGroups(section);
    section.forEach((action, index) => groups.set(action.id, assigned[index]));
  }
  return actions.map((action) => {
    const { label, disabled, tooltip, pressed } = state(action);
    const group = groups.get(action.id);
    return {
      id: action.id,
      label,
      icon: action.icon,
      tooltip: tooltip === undefined ? (action.tooltip ?? null) : tooltip,
      disabled,
      overflow: !!action.overflow,
      ...(group ? { group } : {}),
      ...(pressed === undefined ? {} : { pressed }),
      ...(action.id === SHOW_DETAILS ? { iconRotation: 270 as const } : {}),
      ...(action.id === DELETE_PERMANENTLY ? { destructive: true } : {}),
    };
  });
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
