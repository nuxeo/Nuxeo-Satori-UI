import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * The row under the app header on a page that is not a document list: what the page is at the start,
 * and optional controls at the end, such as a Sort by select.
 *
 * The design gives it one height on every screen — 64px at least, 12px 32px of padding — so the
 * subtitle sits on the same line wherever the person goes. Pages put this in place of drawing the
 * row themselves.
 *
 * Content:
 * - `subtitle` is the line's text, already translated.
 * - Anything projected without a selector follows the subtitle on the same line (an info button).
 * - Anything marked `pageIntroTools` goes at the end.
 *
 * Page actions do not belong here: the design keeps them in the app header (`PageHeaderService`).
 */
@Component({
  selector: 'lib-page-intro',
  standalone: true,
  templateUrl: './page-intro.component.html',
  styleUrl: './page-intro.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PageIntroComponent {
  /** The line that says what the page is, already translated. */
  readonly subtitle = input('');
}
