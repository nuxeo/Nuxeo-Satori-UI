import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  booleanAttribute,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';

import { COLLECTION_NAME_MAX_LENGTH, validateCollectionName } from '@nuxeo/satori-platform/ui';

/**
 * The collection page's title (design prototype, `.coll-title`): a back arrow, the collection's name
 * in 20px type, and a pencil that turns the name into a field in place.
 *
 * Enter or the tick saves, Escape or the cross cancels. An empty name, or one another collection
 * has (ignoring case), stays in the field with the reason under it, and keeps focus there. A name
 * left as it was just closes the field. The page does the renaming: this reports the new name with
 * `rename` and shows the title again at once, so a slow request never leaves a stale field open.
 *
 * `existingNames` is every other collection's name, so a collection may keep its own.
 */
@Component({
  selector: 'lib-collection-title',
  standalone: true,
  imports: [MatButtonModule, MatIconModule, TranslatePipe],
  templateUrl: './collection-title.html',
  styleUrl: './collection-title.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CollectionTitleComponent {
  private readonly translate = inject(TranslateService);
  private readonly injector = inject(Injector);

  /** The collection's name. */
  readonly name = input.required<string>();
  /** The other collections' names, to refuse a duplicate. */
  readonly existingNames = input<readonly string[]>([]);
  /**
   * Which collection this is. When it changes the page was reused for another collection, so a name
   * being typed for the first is dropped rather than saved onto the second.
   */
  readonly collectionId = input<string | null>(null);
  /** Whether the pencil is offered: the user may edit the collection. Accepts a bare attribute. */
  readonly renamable = input(true, { transform: booleanAttribute });

  /** The back arrow was pressed. */
  readonly back = output<void>();
  /** A new name was accepted. */
  readonly rename = output<string>();

  protected readonly maxLength = COLLECTION_NAME_MAX_LENGTH;
  protected readonly editing = signal(false);
  protected readonly draft = signal('');
  /** The reason the draft was refused, already translated, or blank. */
  protected readonly error = signal('');
  protected readonly hasError = computed(() => this.error() !== '');

  constructor() {
    effect(() => {
      this.collectionId();
      untracked(() => {
        this.editing.set(false);
        this.draft.set('');
        this.error.set('');
      });
    });
  }

  private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');
  private readonly pencil = viewChild('pencil', { read: ElementRef<HTMLButtonElement> });

  protected startEditing(): void {
    this.draft.set(this.name());
    this.error.set('');
    this.editing.set(true);
    // The field exists once this change is drawn; focus it then and select the name, so typing
    // replaces it.
    afterNextRender(
      () => {
        const input = this.field()?.nativeElement;
        input?.focus();
        input?.select();
      },
      { injector: this.injector },
    );
  }

  protected onInput(event: Event): void {
    this.draft.set((event.target as HTMLInputElement).value);
    this.error.set('');
  }

  protected save(): void {
    const name = this.draft().trim();
    const problem = validateCollectionName(name, this.existingNames());
    if (problem) {
      this.error.set(
        this.translate.instant(
          problem === 'empty'
            ? 'collections.new-collection-dialog.name-required'
            : 'collections.new-collection-dialog.name-taken',
        ),
      );
      this.field()?.nativeElement.focus();
      return;
    }
    this.stopEditing();
    if (name !== this.name()) this.rename.emit(name);
  }

  protected cancel(): void {
    this.stopEditing();
  }

  private stopEditing(): void {
    this.editing.set(false);
    this.error.set('');
    // Back to the pencil, so a keyboard user is where they started.
    afterNextRender(() => this.pencil()?.nativeElement.focus(), { injector: this.injector });
  }
}
