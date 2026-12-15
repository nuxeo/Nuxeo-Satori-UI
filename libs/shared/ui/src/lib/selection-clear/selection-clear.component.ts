import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslatePipe } from '@ngx-translate/core';

import { SelectionMessageService, SelectionService } from '@nuxeo/satori-platform/nuxeo-client';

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
  templateUrl: './selection-clear.component.html',
  styles: `
    :host {
      display: inline-flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: flex-end;
      gap: 4px;
      /* Within the intro row, so a long message wraps beside the button instead of pushing it off. */
      min-width: 0;
      max-width: 100%;
    }

    .selection-clear__message {
      color: var(--mat-sys-on-surface-variant);
      font-size: 14px;
      overflow-wrap: anywhere;
      text-align: end;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SelectionClearComponent {
  protected readonly selection = inject(SelectionService);

  private readonly published = inject(SelectionMessageService);

  /**
   * What is selected, when the list needs to say: "All 124 items selected across 3 pages." Blank,
   * it says what the list published to `SelectionMessageService`, as the shell's selection bar
   * does, so a selection that reaches across pages stays announced wherever it is shown.
   */
  readonly message = input('');

  /**
   * What is said beside the button. A summary of the selection, given or published, is said only
   * while something is selected, so it never outlives Clear. What the list publishes with nothing
   * selected is that it is still reading ("Selecting all items…"), which is said on its own.
   */
  protected readonly shown = computed(() => {
    const published = this.published.message() || '';
    return this.selection.selectedCount() > 0 ? this.message() || published : published;
  });
}
