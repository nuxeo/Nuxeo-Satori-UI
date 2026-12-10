import { Directive } from '@angular/core';
import { MAT_CHECKBOX_DEFAULT_OPTIONS } from '@angular/material/checkbox';

/**
 * Stops the search results' header checkbox from checking itself.
 *
 * In the prototype that checkbox never toggles on its own: with nothing selected a click opens the
 * scope menu, so the user chooses "Select this page" or "Select all results", and with a selection
 * it clears it. `clickAction: 'noop'` makes Material emit the click and leave `checked` alone; the
 * box then shows only what the selection says. Provided on the element, it reaches that one
 * checkbox and not the row checkboxes in the same template.
 */
@Directive({
  selector: 'mat-checkbox[libScopeCheckbox]',
  standalone: true,
  providers: [{ provide: MAT_CHECKBOX_DEFAULT_OPTIONS, useValue: { clickAction: 'noop' } }],
})
export class ScopeCheckboxDirective {}
