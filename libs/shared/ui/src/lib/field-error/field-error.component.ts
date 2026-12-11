import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';

/**
 * The reason a form field was refused, as the design draws it under the field (UX guide, "Input
 * error state"): the Satori error icon at 16px, then the message in the error colour at 12px/16px,
 * 4px under the field and inset 16px to line up with its text.
 *
 * It is the one place that says how an error under a field looks, so every form does it alike. The
 * field itself shows the error with its outline and label (set `errorStateMatcher` on a Material
 * input, or `aria-invalid` on a plain one); this is the message. It is an alert, so a screen reader
 * says it the moment it appears, and the host keeps its height whether or not there is a message so
 * a dialog's buttons do not move when one comes and goes.
 *
 * Give it the `id` the field's `aria-describedby` names.
 */
@Component({
  selector: 'lib-field-error',
  standalone: true,
  imports: [MatIconModule],
  template: `
    @if (message()) {
      <mat-icon class="field-error__icon" svgIcon="error" aria-hidden="true" />
      <span class="field-error__text" role="alert">{{ message() }}</span>
    }
  `,
  styles: `
    :host {
      display: flex;
      align-items: flex-start;
      gap: 4px;
      // Room for one line, so an error appearing does not move what is under it.
      min-height: 20px;
      margin: 4px 16px 0;
      color: var(--mat-sys-error);
      font-size: 12px;
      line-height: 16px;
    }

    .field-error__icon {
      flex: none;
      width: 16px;
      height: 16px;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FieldErrorComponent {
  /** The reason, already translated. Blank, nothing is drawn. */
  readonly message = input('');
}
