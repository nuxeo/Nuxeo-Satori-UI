import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { ErrorStateMatcher } from '@angular/material/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslatePipe } from '@ngx-translate/core';

/** The longest name a saved search may have. */
export const SAVED_SEARCH_NAME_MAX = 80;
/** The longest description a saved search may have. */
export const SAVED_SEARCH_DESCRIPTION_MAX = 250;

/** What the dialog needs from the page that opens it. */
export interface SaveSearchDialogData {
  /** The keyword being saved, empty when the search has none. */
  readonly keyword: string;
  /** How many filters are applied, not counting the keyword. */
  readonly filterCount: number;
  /** The names of the saved searches the user can already see, for the duplicate check. */
  readonly existingNames: readonly string[];
}

/** What the dialog closes with when the user saves. */
export interface SaveSearchDialogResult {
  readonly name: string;
  readonly description: string;
}

type NameError = 'required' | 'too-long' | 'slash' | 'duplicate';

/**
 * Asks for the name, and optionally a description, of a search about to be saved (NXSAT-887).
 *
 * It shows what will be saved — the keyword and the number of filters — and checks each field as the
 * user leaves it, or when they press Save. A problem shows as an error on its own field. When both
 * fields have one, a banner says so and links to each field, so a keyboard or screen-reader user
 * does not have to find them. Save stays pressable so that pressing it with a problem is how the
 * errors appear; it closes only with a valid pair.
 */
@Component({
  selector: 'lib-save-search-dialog',
  standalone: true,
  templateUrl: './save-search-dialog.component.html',
  styleUrl: './save-search-dialog.component.scss',
  imports: [
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    TranslatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'nxs-save-search-dialog' },
})
export class SaveSearchDialogComponent {
  private readonly dialogRef =
    inject<MatDialogRef<SaveSearchDialogComponent, SaveSearchDialogResult>>(MatDialogRef);
  protected readonly data = inject<SaveSearchDialogData>(MAT_DIALOG_DATA);

  protected readonly nameMax = SAVED_SEARCH_NAME_MAX;
  protected readonly descriptionMax = SAVED_SEARCH_DESCRIPTION_MAX;

  protected readonly name = signal('');
  protected readonly description = signal('');
  private readonly nameTouched = signal(false);
  private readonly descriptionTouched = signal(false);
  private readonly attempted = signal(false);

  private readonly nameField = viewChild<ElementRef<HTMLInputElement>>('nameField');
  private readonly descriptionField =
    viewChild<ElementRef<HTMLTextAreaElement>>('descriptionField');

  private readonly takenNames = computed(
    () => new Set(this.data.existingNames.map((name) => name.trim().toLowerCase())),
  );

  /** The problem with the name now, or null; whether it is shown is {@link nameErrorShown}. */
  protected readonly nameProblem = computed<NameError | null>(() => {
    const value = this.name().trim();
    if (!value) return 'required';
    if (value.length > SAVED_SEARCH_NAME_MAX) return 'too-long';
    // A saved search is a document named after its title; the server refuses a `/` in a name.
    if (value.includes('/')) return 'slash';
    if (this.takenNames().has(value.toLowerCase())) return 'duplicate';
    return null;
  });

  protected readonly descriptionProblem = computed<'too-long' | null>(() =>
    this.description().trim().length > SAVED_SEARCH_DESCRIPTION_MAX ? 'too-long' : null,
  );

  protected readonly nameError = computed(() =>
    this.nameTouched() || this.attempted() ? this.nameProblem() : null,
  );
  protected readonly descriptionError = computed(() =>
    this.descriptionTouched() || this.attempted() ? this.descriptionProblem() : null,
  );

  /** How many fields show a problem; the banner appears from two. */
  protected readonly shownProblems = computed(
    () => Number(this.nameError() !== null) + Number(this.descriptionError() !== null),
  );

  /**
   * Material shows a `mat-error` only when the control is in an error state, and these fields carry
   * no Angular validators, so the dialog's own rules decide instead.
   */
  protected readonly nameMatcher: ErrorStateMatcher = {
    isErrorState: () => this.nameError() !== null,
  };
  protected readonly descriptionMatcher: ErrorStateMatcher = {
    isErrorState: () => this.descriptionError() !== null,
  };

  protected touchName(): void {
    this.nameTouched.set(true);
  }

  protected touchDescription(): void {
    this.descriptionTouched.set(true);
  }

  protected focusName(): void {
    this.nameField()?.nativeElement.focus();
  }

  protected focusDescription(): void {
    this.descriptionField()?.nativeElement.focus();
  }

  protected save(): void {
    this.attempted.set(true);
    if (this.nameProblem() || this.descriptionProblem()) {
      if (this.nameProblem()) this.focusName();
      else this.focusDescription();
      return;
    }
    this.dialogRef.close({ name: this.name().trim(), description: this.description().trim() });
  }

  protected cancel(): void {
    this.dialogRef.close();
  }
}
