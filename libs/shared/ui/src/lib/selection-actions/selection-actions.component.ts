import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { map } from 'rxjs';

import {
  NXS_PRIMITIVE_IDS,
  NxsDocumentToolbarComponent,
  type NxsToolbarAction,
} from '@nuxeo/satori-platform/components';
import { ExtensionOutletComponent, descriptorLabel } from '@nuxeo/satori-platform/extensions';

import { BulkActionsService } from '../selection/bulk-actions.service';

/**
 * What can be done to the selected items, in the app header, as the design draws it: a few icon
 * buttons, then the rest behind More.
 *
 * The actions are the registry's — the same `bulk-actions` the shell's selection bar offers, gated
 * by the same rules, so a manifest changes both. A page that needs more than the registry has,
 * such as a collection's Show details, passes `extraEntries`; they follow the registered ones, behind
 * More unless an entry sets `overflow: false`, and `extraSelected` says which was chosen.
 *
 * It draws the registered action bar by ID, as every page does, with `nxs-document-toolbar` where
 * nothing is registered. The page decides where it sits and when it shows; the shell's bar is turned
 * off for a page that shows this instead (`bindPageHeader({ ownsSelection: true })`).
 */
@Component({
  selector: 'lib-selection-actions',
  standalone: true,
  imports: [ExtensionOutletComponent, NxsDocumentToolbarComponent, TranslatePipe],
  templateUrl: './selection-actions.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SelectionActionsComponent {
  private readonly bulk = inject(BulkActionsService);
  private readonly translate = inject(TranslateService);

  /** How many registered actions show as icons; the rest, and any action without an icon, go behind More. */
  readonly inline = input(3);
  /** The page's own entries, after the registered ones behind More. */
  readonly extraEntries = input<readonly NxsToolbarAction[]>([]);
  /** One of `extraEntries` was chosen. */
  readonly extraSelected = output<NxsToolbarAction>();

  protected readonly actionBarId = NXS_PRIMITIVE_IDS.actionBar;
  private readonly language = toSignal(this.translate.onLangChange.pipe(map((e) => e.lang)), {
    initialValue: this.translate.getCurrentLang() ?? 'en',
  });

  /** The toolbar's entries: the registry's, then the page's. */
  readonly entries = computed<readonly NxsToolbarAction[]>(() => {
    this.language();
    const registered = this.bulk.actions().map((action, index): NxsToolbarAction => {
      const label = descriptorLabel(action, (key) => this.translate.instant(key));
      return {
        id: action.id,
        label,
        icon: action.icon,
        tooltip: action.tooltip ?? label,
        disabled: !this.bulk.isEnabled(action),
        // A manifest can promote or demote an action with `overflow`, and that wins: only an action
        // that does not say is placed by its position, past `inline` being behind More. With no icon
        // to draw, an action cannot be an icon button, whatever it says.
        overflow: (action.overflow ?? index >= this.inline()) || !action.icon,
        // One group, so a divider separates these from the page's own icons that follow them.
        group: 'selection',
      };
    });
    // The page's own entries are behind More unless they say otherwise (`overflow: false`).
    return [...registered, ...this.extraEntries().map((entry) => ({ overflow: true, ...entry }))];
  });

  /** What the bar rendered by ID calls in place of `(selected)`. */
  protected readonly handler = (entry: NxsToolbarAction): void => this.run(entry);

  protected run(entry: NxsToolbarAction): void {
    const action = this.bulk.actions().find((candidate) => candidate.id === entry.id);
    if (action) this.bulk.run(action);
    else this.extraSelected.emit(entry);
  }
}
