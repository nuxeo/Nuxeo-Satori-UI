import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDividerModule } from '@angular/material/divider';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatTooltipModule } from '@angular/material/tooltip';
import { TranslatePipe } from '@ngx-translate/core';

import { nxsVisibleText } from '../visible-text';

/** One entry in an action menu. */
export interface NxsMenuAction {
  /** The action's registered ID; rendered as `data-action-id`. */
  readonly id: string;
  /** What the entry says, already translated. */
  readonly label: string;
  /** An optional Material icon ligature. Decorative. */
  readonly icon?: string;
  /** Shown but not selectable — the action's enabled rule said no. */
  readonly disabled?: boolean;
  /**
   * The group this entry belongs to. A divider is drawn between two neighbouring entries whose
   * groups both exist and differ — Open, Permissions and History in one group, Delete in another —
   * so a destructive entry sits apart as the design has it. Entries without a group get no divider
   * on account of grouping.
   */
  readonly group?: string;
}

/**
 * An icon button that opens a menu of actions — the renderer for an action slot such as
 * `contextMenu`.
 *
 * Presentational: the host resolves its slot's descriptors into entries (labels translated, enabled
 * rules evaluated) and runs the action `selected` names, so the library takes no dependency on the
 * extensions barrel. With no entries it renders nothing; a trigger that opens an empty menu is a
 * control that does nothing.
 */
@Component({
  selector: 'nxs-action-menu',
  standalone: true,
  templateUrl: './action-menu.component.html',
  styleUrl: './action-menu.component.scss',
  imports: [
    MatButtonModule,
    MatDividerModule,
    MatIconModule,
    MatMenuModule,
    MatTooltipModule,
    TranslatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'nxs-action-menu' },
})
export class NxsActionMenuComponent {
  /** The entries, in display order. */
  readonly actions = input.required<readonly NxsMenuAction[]>();
  /**
   * The trigger's accessible name and tooltip, already translated — "More actions". A blank one is
   * the caller's mistake, and it falls back to the library's own "More actions" rather than hiding
   * the entries or leaving an icon button with no name.
   */
  readonly label = input.required<string>();
  /** The trigger's Material icon ligature. */
  readonly icon = input('more_vert');

  /** The entry the user chose. Never a disabled one. */
  readonly selected = output<NxsMenuAction>();

  /** The entries after which a divider is drawn: the next one is in another group. */
  protected readonly dividersAfter = computed(() => {
    const entries = this.actions();
    const ids = new Set<string>();
    entries.forEach((entry, index) => {
      const next = entries[index + 1];
      if (next && entry.group && next.group && entry.group !== next.group) ids.add(entry.id);
    });
    return ids;
  });

  /** The label as a reader gets it: whitespace or zero-width characters alone are no name. */
  protected readonly ownLabel = computed(() => nxsVisibleText(this.label()));
}
