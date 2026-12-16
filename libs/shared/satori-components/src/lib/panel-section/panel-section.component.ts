import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';

import type { NxsHeadingLevel } from '../heading-level';

let nextId = 0;

/**
 * One collapsible section of a side panel, such as General info or Attachments in the Properties
 * panel. A heading that is a disclosure button, and a body the host projects.
 *
 * Satori has no accordion, so the UX guide builds these from tokens: a rounded surface with no
 * keylines, the heading in body type, and a chevron that turns when the section opens. The surface
 * is `--nxs-panel-section-surface` (white, `--mat-sys-surface-container-lowest`, by default), which a
 * host changes on the element, as the full-screen viewer does to make its sections grey.
 *
 * Each section opens and closes on its own: it is the WAI-ARIA disclosure pattern, not a
 * single-open accordion, so several can be open at once.
 */
@Component({
  selector: 'nxs-panel-section',
  standalone: true,
  templateUrl: './panel-section.component.html',
  styleUrl: './panel-section.component.scss',
  imports: [MatIconModule, NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'nxs-panel-section', '[class.nxs-panel-section--expanded]': 'expanded()' },
})
export class NxsPanelSectionComponent {
  private readonly uid = `nxs-panel-section-${nextId++}`;

  /** The section's name, already translated. */
  readonly heading = input.required<string>();
  /** Whether the body shows. Two-way, so a host can remember it across documents. */
  readonly expanded = model(false);
  /** The level of the native heading that holds the button. */
  readonly headingLevel = input<NxsHeadingLevel>(4);

  protected readonly buttonId = `${this.uid}-button`;
  protected readonly bodyId = `${this.uid}-body`;

  protected toggle(): void {
    this.expanded.update((open) => !open);
  }
}
