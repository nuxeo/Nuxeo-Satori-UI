import { CdkAriaLive } from '@angular/cdk/a11y';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDividerModule } from '@angular/material/divider';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatTooltipModule } from '@angular/material/tooltip';
import { TranslatePipe } from '@ngx-translate/core';

import type { NxsActionBarInputs } from '../primitives';
import { nxsActionBarView } from './action-bar-view';
import { NxsTooltipEdgeDirective } from '../tooltip-edge/tooltip-edge.directive';

/** One control on a document toolbar, already resolved by the host. */
export interface NxsToolbarAction {
  /** The action's registered ID; rendered as `data-action-id`. */
  readonly id: string;
  /**
   * What the control says, already translated. An icon button's accessible name starts with it
   * and goes on with its tooltip when that says more.
   */
  readonly label: string;
  /** A Material icon ligature. Decorative; an inline control without one shows its label. */
  readonly icon?: string;
  /**
   * Turns the icon clockwise by this many degrees, in the row and in the menu, so a design can use
   * an icon on its side without a second drawing of it — "Show details" is `thumbnails` turned a
   * quarter anticlockwise (`270`). Unset or `0`, the icon is drawn as it is.
   */
  readonly iconRotation?: 0 | 90 | 180 | 270;
  /** Hover and focus text, already translated. Falls back to `label`. */
  readonly tooltip?: string | null;
  /** Shown but not runnable — the action's enabled rule said no. */
  readonly disabled?: boolean;
  /** Drawn in its "on" colour, as the padlock of a locked document is. */
  readonly active?: boolean;
  /** Behind the "More actions" menu rather than inline. */
  readonly overflow?: boolean;
  /**
   * The group this entry belongs to. A divider is drawn between two neighbouring entries of the
   * same bar section (the row, or the More actions menu) whose groups differ. Entries without a
   * group are in no group: no divider is drawn next to them on account of grouping.
   *
   * Both neighbours must have a group, and the two must differ. Neighbours are judged after the
   * entries are split into the row and the menu, so a divider is never drawn at the start or end
   * of a section, never twice in a row, and hiding an entry — even a group's last — keeps the
   * divider between the groups that remain.
   */
  readonly group?: string;
  /**
   * A toggle, and whether it is on — "Show details" while the details panel is open. Defined
   * (`true` or `false`), an inline button announces it as `aria-pressed` and is drawn pressed when
   * `true`, and a menu entry becomes a checkbox item (`aria-checked`) with a check mark. Undefined,
   * the entry is a plain button. The bar never flips it: it emits the entry as given and the host
   * passes the new value. Unlike `active`, which only colours and is not announced.
   */
  readonly pressed?: boolean;
  /**
   * An action that destroys something for good — "Delete permanently". In the More actions menu its
   * label is drawn in `--mat-sys-error` and its icon keeps the menu's colour, as the UX guide's
   * Dispose menu draws its Delete permanently (Components, "Expired Records": "label in
   * `--mat-sys-error`"). Not an announcement: the label already says what it does. Inline entries
   * are drawn as usual.
   */
  readonly destructive?: boolean;
}

/**
 * The action row of a document page — Web UI's `nuxeo-actions-menu` in the document header.
 *
 * Presentational: the host resolves its slot's descriptors (labels translated, rules and enabled
 * rules evaluated, tooltips chosen) and runs the action `selected` names, so the library takes no
 * dependency on the extensions barrel. Inline entries are icon buttons that stay focusable while
 * disabled, so their tooltip — "Locked by Jane on 3 May" — is reachable from the keyboard; the rest
 * sit behind one "More actions" button. Content projected into it renders before the actions.
 *
 * The Material implementation of `nxs.primitives.actionBar`. A host rendering that ID through
 * `lib-extension-outlet` passes `actionHandler`, since the outlet binds no outputs.
 */
@Component({
  selector: 'nxs-document-toolbar',
  standalone: true,
  templateUrl: './document-toolbar.component.html',
  styleUrl: './document-toolbar.component.scss',
  imports: [
    CdkAriaLive,
    MatButtonModule,
    MatDividerModule,
    MatIconModule,
    MatMenuModule,
    MatTooltipModule,
    NxsTooltipEdgeDirective,
    TranslatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'nxs-document-toolbar' },
})
export class NxsDocumentToolbarComponent implements NxsActionBarInputs {
  /** Every entry, in display order; `overflow` decides which group each one is in. */
  readonly actions = input.required<readonly NxsToolbarAction[]>();
  /**
   * The group's accessible name, already translated. Blank falls back to the library's own
   * "Document actions".
   */
  readonly label = input('');
  /** The menu button's accessible name and tooltip. Blank falls back to "More actions". */
  readonly moreLabel = input('');
  /** Called with the entry the user ran, as `selected` emits it. Never a disabled one. */
  readonly actionHandler = input<((action: NxsToolbarAction) => void) | null>(null);
  /**
   * The name of the one item the entries act on — the active row's title. Each inline entry's
   * accessible name then ends with it, `Copy link “Product imagery”`; its visible text, tooltip,
   * the More actions button and the menu items stay plain. Blank, as for a checked selection,
   * every name is plain.
   */
  readonly targetName = input('');

  /** The entry the user ran. Never a disabled one. */
  readonly selected = output<NxsToolbarAction>();

  /** Grouping, names and running, shared with Satori's action bar. */
  protected readonly view = nxsActionBarView(this);
}
