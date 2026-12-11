import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';

/**
 * The title of a screen that sits one level inside another, drawn in the app header: a back arrow
 * and the screen's name (design prototype, `.coll-title`). Permissions and History of a collection
 * are such screens, and what they belong to is named in the intro row under the header.
 *
 * Both texts arrive already translated. The arrow's accessible name says where it goes, "Back to
 * “Brand assets”", not just "Back".
 */
@Component({
  selector: 'lib-back-title',
  standalone: true,
  imports: [MatButtonModule, MatIconModule],
  templateUrl: './back-title.component.html',
  styleUrl: './back-title.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BackTitleComponent {
  /** The screen's name, already translated. */
  readonly title = input.required<string>();
  /** The arrow's accessible name and tooltip, already translated: where it goes. */
  readonly backLabel = input.required<string>();
  /** The arrow was pressed. */
  readonly back = output<void>();
}
