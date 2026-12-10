import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslatePipe } from '@ngx-translate/core';

import { SelectionService } from '@nuxeo/satori-platform/nuxeo-client';

/**
 * "Clear selection", where the design puts it: a text button at the end of the intro row, shown only
 * while something is selected, with what is selected beside it when a list spans pages.
 *
 * It clears the shared selection itself, so a page puts it in `lib-page-intro`'s tools and nothing
 * else. It stands in for the shell's selection bar on a page that has taken the selection over.
 */
@Component({
  selector: 'lib-selection-clear',
  standalone: true,
  imports: [MatButtonModule, TranslatePipe],
  template: `
    @if (selection.selectedCount() > 0) {
      @if (message()) {
        <span class="selection-clear__message" role="status">{{ message() }}</span>
      }
      <button mat-button type="button" class="selection-clear__button" (click)="selection.clear()">
        {{ 'shared-ui.selection-topbar.clear' | translate }}
      </button>
    }
  `,
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }

    .selection-clear__message {
      color: var(--mat-sys-on-surface-variant);
      font-size: 14px;
      white-space: nowrap;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SelectionClearComponent {
  protected readonly selection = inject(SelectionService);

  /** What is selected, when the list needs to say: "All 124 items selected across 3 pages." */
  readonly message = input('');
}
