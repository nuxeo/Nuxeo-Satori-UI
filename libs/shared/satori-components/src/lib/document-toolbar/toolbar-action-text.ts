import { nxsVisibleText } from '../visible-text';
import type { NxsToolbarAction } from './document-toolbar.component';

/**
 * The text an action bar shows and announces for one entry, shared by every implementation of
 * `nxs.primitives.actionBar` so that a screen-reader user hears the same name whichever is
 * registered.
 */

/** An entry's tooltip: its own, else its label — never blank, which Material draws as an empty bubble. */
export function nxsToolbarActionTooltip(action: NxsToolbarAction): string {
  return (action.tooltip ?? '').trim() || action.label;
}

/** What an entry's tooltip adds to its label, if anything — "Locked by Jane on 3 May" on Unlock. */
export function nxsToolbarActionExtra(action: NxsToolbarAction): string {
  const tip = (action.tooltip ?? '').trim();
  return tip && tip !== action.label ? tip : '';
}

/**
 * The translation key that names an entry's target: `{{ label }} “{{ name }}”` in English, so
 * "Copy link" on the active row "Product imagery" is announced `Copy link “Product imagery”`.
 */
export const NXS_ACTION_TARGET_LABEL_KEY = 'satori-components.document-toolbar.target-label';

/** Translates a key with parameters, as `TranslateService.instant` does. */
export type NxsTranslateFn = (key: string, params: Readonly<Record<string, string>>) => string;

/**
 * An entry's label with the name of the one item it acts on — `Copy link “Product imagery”` — or
 * the plain label when there is no name. The one place that words it, so every host and every
 * implementation of `nxs.primitives.actionBar` says it the same way, and translators can move the
 * name or change the quotes.
 *
 * The UX guide's prototype names the active row in each header button's accessible name, "so
 * Delete or Move is never ambiguous", and nowhere else: not the tooltip, not the More actions menu.
 */
export function nxsToolbarActionTargetLabel(
  label: string,
  targetName: string | null | undefined,
  translate: NxsTranslateFn,
): string {
  const name = nxsVisibleText(targetName);
  return name ? translate(NXS_ACTION_TARGET_LABEL_KEY, { label, name }) : label;
}

/**
 * An icon button's accessible name: its label — with the target's name when one is given, from
 * {@link nxsToolbarActionTargetLabel} — then what its tooltip adds, so a keyboard or
 * screen-reader user hears the lock owner a mouse user reads.
 */
export function nxsToolbarActionName(
  action: NxsToolbarAction,
  targetLabel: string = action.label,
): string {
  const extra = nxsToolbarActionExtra(action);
  return extra ? `${targetLabel}. ${extra}` : targetLabel;
}
