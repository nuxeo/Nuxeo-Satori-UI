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
import { TranslatePipe, TranslateService } from '@ngx-translate/core';

/** The longest name a saved search may have. */
export const SAVED_SEARCH_NAME_MAX = 80;
/** The longest description a saved search may have. */
export const SAVED_SEARCH_DESCRIPTION_MAX = 250;

/**
 * What the dialog is for: saving the search on screen as a new one, updating the saved search that
 * is open (or saving it as a new one), or renaming a saved search.
 */
export type SaveSearchDialogMode = 'new' | 'update' | 'rename';

/** What the dialog needs from the page that opens it. */
export interface SaveSearchDialogData {
  /** Defaults to `new`. */
  readonly mode?: SaveSearchDialogMode;
  /** The keyword being saved, empty when the search has none. Not shown when renaming. */
  readonly keyword?: string;
  /** How many filters are applied, not counting the keyword. Not shown when renaming. */
  readonly filterCount?: number;
  /** The names of the saved searches the user can already see, for the duplicate check. */
  readonly existingNames: readonly string[];
  /**
   * The saved search's own name, when updating or renaming: it starts in the field and is not a
   * duplicate of itself. Saving as new does count it, since that makes a second search.
   */
  readonly currentName?: string;
  /** The saved search's description, which starts in the field when updating. */
  readonly currentDescription?: string;
}

/**
 * What the dialog closes with: `create` to save a new search (from `new`, or Save as new while
 * updating), `update` to write the open one, `rename` to change only the name.
 */
export interface SaveSearchDialogResult {
  readonly action: 'create' | 'update' | 'rename';
  readonly name: string;
  /** Always empty for `rename`, which has no description field. */
  readonly description: string;
}

/** A field's problem: the message key and what it is filled with. */
export interface SaveSearchDialogProblem {
  readonly key: string;
  readonly params: Record<string, unknown>;
}

/**
 * Asks for the name, and optionally a description, of a saved search (NXSAT-887, after the
 * prototype's Save this search / Update saved search / Rename saved search dialogs).
 *
 * New and update show what will be saved — the keyword and the number of filters. A field is checked
 * once the user has typed in it and leaves it, then again as they type, and every field when they
 * press a button. A problem shows as an error on its own field; when both fields have one, a banner
 * says so and links to each, so a keyboard or screen-reader user does not have to find them. The
 * buttons stay pressable so that pressing one with a problem is how the errors appear.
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
  private readonly translate = inject(TranslateService);
  protected readonly data = inject<SaveSearchDialogData>(MAT_DIALOG_DATA);

  protected readonly mode: SaveSearchDialogMode = this.data.mode ?? 'new';
  protected readonly titleKey = {
    new: 'search.save-dialog.title',
    update: 'search.save-dialog.update-title',
    rename: 'search.save-dialog.rename-title',
  }[this.mode];

  /** `“budget” · 2 filters`: what a new or updated search will hold. */
  protected readonly summary = computed(() => {
    const parts: string[] = [];
    const keyword = (this.data.keyword ?? '').trim();
    if (keyword)
      parts.push(this.translate.instant('search.save-dialog.summary-keyword', { keyword }));
    const count = this.data.filterCount ?? 0;
    if (count > 0)
      parts.push(
        this.translate.instant(
          count === 1 ? 'search.save-dialog.summary-filter' : 'search.save-dialog.summary-filters',
          { count },
        ),
      );
    return parts.join(' · ');
  });

  protected readonly name = signal(this.data.currentName ?? '');
  protected readonly description = signal(
    this.mode === 'update' ? (this.data.currentDescription ?? '') : '',
  );
  private readonly nameChecked = signal(false);
  private readonly descriptionChecked = signal(false);
  private readonly nameTyped = signal(false);
  private readonly descriptionTyped = signal(false);
  /** Save as new checks the name against every saved search, the open one included. */
  private readonly asNew = signal(this.mode === 'new');

  private readonly nameField = viewChild<ElementRef<HTMLInputElement>>('nameField');
  private readonly descriptionField =
    viewChild<ElementRef<HTMLTextAreaElement>>('descriptionField');

  private readonly takenNames = computed(() => {
    const own = this.asNew() ? null : (this.data.currentName ?? '').trim().toLowerCase();
    return new Set(
      this.data.existingNames
        .map((name) => name.trim().toLowerCase())
        .filter((name) => name !== own),
    );
  });

  /** The problem with the name now, or null; whether it is shown is {@link nameError}. */
  protected readonly nameProblem = computed<SaveSearchDialogProblem | null>(() => {
    const value = this.name().trim();
    if (!value) return { key: 'search.save-dialog.name-required', params: {} };
    if (value.length > SAVED_SEARCH_NAME_MAX)
      return {
        key: 'search.save-dialog.name-too-long',
        params: { count: value.length - SAVED_SEARCH_NAME_MAX, max: SAVED_SEARCH_NAME_MAX },
      };
    // A saved search is a document named after its title; the server refuses a `/` in a name.
    if (value.includes('/')) return { key: 'search.save-dialog.name-slash', params: {} };
    if (this.takenNames().has(value.toLowerCase()))
      return { key: 'search.save-dialog.name-duplicate', params: { name: value } };
    return null;
  });

  protected readonly descriptionProblem = computed<SaveSearchDialogProblem | null>(() => {
    if (this.mode === 'rename') return null;
    const length = this.description().length;
    return length > SAVED_SEARCH_DESCRIPTION_MAX
      ? {
          key: 'search.save-dialog.description-too-long',
          params: {
            count: length - SAVED_SEARCH_DESCRIPTION_MAX,
            max: SAVED_SEARCH_DESCRIPTION_MAX,
          },
        }
      : null;
  });

  protected readonly nameError = computed(() => (this.nameChecked() ? this.nameProblem() : null));
  protected readonly descriptionError = computed(() =>
    this.descriptionChecked() ? this.descriptionProblem() : null,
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

  protected setName(value: string): void {
    this.name.set(value);
    this.nameTyped.set(true);
  }

  protected setDescription(value: string): void {
    this.description.set(value);
    this.descriptionTyped.set(true);
  }

  /** Leaving a field the user typed in checks it; after that it is checked as they type. */
  protected leaveName(): void {
    if (this.nameTyped()) this.nameChecked.set(true);
  }

  protected leaveDescription(): void {
    if (this.descriptionTyped()) this.descriptionChecked.set(true);
  }

  protected focusName(): void {
    this.nameField()?.nativeElement.focus();
  }

  protected focusDescription(): void {
    this.descriptionField()?.nativeElement.focus();
  }

  /** The dialog's main button: Save, Update or Rename. */
  protected submit(): void {
    this.finish(this.mode === 'new' ? 'create' : this.mode);
  }

  /** Update saved search's second choice: keep the open search and save these filters beside it. */
  protected saveAsNew(): void {
    this.finish('create');
  }

  private finish(action: SaveSearchDialogResult['action']): void {
    this.asNew.set(action === 'create');
    this.nameChecked.set(true);
    this.descriptionChecked.set(true);
    if (this.nameProblem() || this.descriptionProblem()) {
      if (this.nameProblem()) this.focusName();
      else this.focusDescription();
      return;
    }
    this.dialogRef.close({
      action,
      name: this.name().trim(),
      description: action === 'rename' ? '' : this.description().trim(),
    });
  }

  protected cancel(): void {
    this.dialogRef.close();
  }
}
