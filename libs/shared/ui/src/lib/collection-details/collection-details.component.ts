import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  model,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule, NgForm } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { TranslatePipe } from '@ngx-translate/core';

import {
  NxsDateInputComponent,
  NxsVocabularySelectComponent,
} from '@nuxeo/satori-platform/components';
import { docTypeIcon, type NuxeoDocument } from '@nuxeo/satori-platform/nuxeo-client';

import { calendarDayOf, instantToWrite } from '../calendar-day';

/**
 * A collection's own details, in the side panel the design draws beside the list: its name, an Edit
 * button, then two sections — General info, and the Dublin Core fields (Description, Nature,
 * Subjects, Coverage, Expires), which Edit turns into fields.
 *
 * Presentational. The page gives it the collection and what only the page knows (how many items,
 * who it is shared with, whether it is locked or followed), and gets `saved` with the properties to
 * write; it does the write and says how it went through `saving` and `savedNote`. The fields are the
 * same components the Edit collection dialog uses, so the two edit a collection the same way.
 *
 * Name changes are not here: the name is renamed in place in the header.
 */
@Component({
  selector: 'lib-collection-details',
  standalone: true,
  imports: [
    DatePipe,
    FormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    NxsDateInputComponent,
    NxsVocabularySelectComponent,
    TranslatePipe,
  ],
  templateUrl: './collection-details.component.html',
  styleUrl: './collection-details.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'complementary', '[attr.aria-label]': 'name()' },
})
export class CollectionDetailsComponent {
  /** The collection, with its Dublin Core properties. */
  readonly document = input.required<NuxeoDocument | null>();
  /** Its name, already translated or read. */
  readonly name = input('');
  /** "6 items", already worded by the page. */
  readonly itemsLabel = input('');
  /** Who it is shared with, as text. Blank, it reads "Only you". */
  readonly sharedWith = input('');
  /** Whether the collection is locked, and by whom (blank: by the current user). */
  readonly locked = input(false);
  readonly lockedBy = input('');
  /** Whether the current user follows it. */
  readonly following = input(false);
  /** The current user's name, so the owner and the lock can say "You" and "you". */
  readonly currentUser = input('');
  /** Whether the person may change it: without it there is no Edit. */
  readonly editable = input(true);
  /** Whether a save is on its way: the buttons wait. */
  readonly saving = input(false);
  /** Whether to say "Changes saved" beside Edit. The page clears it when the person edits again. */
  readonly savedNote = input(false);
  /** Whether the fields are open. Two-way: the page opens it from its own Edit action. */
  readonly editing = model(false);

  /** The properties to write. */
  readonly saved = output<Record<string, unknown>>();
  /** The panel's close button was pressed. */
  readonly closed = output<void>();

  protected readonly icon = docTypeIcon('Collection');
  private readonly form = viewChild<NgForm>('form');
  private readonly firstField = viewChild('firstField', { read: ElementRef<HTMLTextAreaElement> });
  private readonly editButton = viewChild('editButton', { read: ElementRef<HTMLButtonElement> });
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  protected readonly description = signal('');
  protected readonly nature = signal<string | null>(null);
  protected readonly subjects = signal<string[]>([]);
  protected readonly coverage = signal<string | null>(null);
  protected readonly expires = signal<Date | null>(null);
  /** The instant `dc:expired` was read as, so an untouched day is written back unmoved. */
  private storedExpiry: string | null = null;

  protected readonly props = computed(() => this.document()?.properties ?? {});
  protected readonly owner = computed(() => {
    const creator = (this.props()['dc:creator'] as string | undefined) ?? '';
    return creator && creator === this.currentUser() ? '' : creator;
  });
  protected readonly ownerIsYou = computed(() => {
    const creator = (this.props()['dc:creator'] as string | undefined) ?? '';
    return !creator || creator === this.currentUser();
  });
  protected readonly created = computed(
    () => (this.props()['dc:created'] as string | undefined) ?? null,
  );
  protected readonly modified = computed(
    () =>
      (this.props()['dc:modified'] as string | undefined) ?? this.document()?.lastModified ?? null,
  );
  protected readonly expiry = computed(
    () => (this.props()['dc:expired'] as string | undefined) ?? null,
  );
  protected readonly subjectsList = computed(() =>
    ((this.props()['dc:subjects'] as string[] | undefined) ?? []).join(', '),
  );

  /** Opening the fields starts them from what the collection holds now, and focuses the first. */
  private readonly opened = signal(false);

  constructor() {
    effect(() => {
      const editing = this.editing();
      if (editing && !this.opened()) {
        this.opened.set(true);
        this.load();
        queueMicrotask(() => this.firstField()?.nativeElement.focus());
      } else if (!editing) {
        if (this.opened()) this.restoreFocus();
        this.opened.set(false);
      }
    });
  }

  /**
   * Closing the editor removes the Save or Cancel button that had focus; without this the keyboard
   * falls back to the top of the page. Focus goes to Edit once it is drawn, unless the person has
   * since moved it somewhere else.
   */
  private restoreFocus(): void {
    afterNextRender(
      () => {
        const active = document.activeElement;
        if (active && active !== document.body && !this.host.nativeElement.contains(active)) return;
        this.editButton()?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }

  private load(): void {
    const props = this.props();
    this.description.set((props['dc:description'] as string | undefined) ?? '');
    this.nature.set((props['dc:nature'] as string | undefined) ?? null);
    this.subjects.set([...((props['dc:subjects'] as string[] | undefined) ?? [])]);
    this.coverage.set((props['dc:coverage'] as string | undefined) ?? null);
    // The UTC day the stored instant names, not its local day (NXSAT-727).
    this.storedExpiry = (props['dc:expired'] as string | null | undefined) ?? null;
    this.expires.set(calendarDayOf(this.storedExpiry));
  }

  protected canSave(): boolean {
    return (
      !this.saving() &&
      !this.form()?.invalid &&
      (!this.expires() || !Number.isNaN(this.expires()?.getTime()))
    );
  }

  protected edit(): void {
    this.editing.set(true);
  }

  protected cancel(): void {
    this.editing.set(false);
  }

  protected save(): void {
    if (!this.canSave()) return;
    this.saved.emit({
      'dc:description': this.description().trim() || null,
      'dc:nature': this.nature() || null,
      'dc:subjects': this.subjects(),
      'dc:coverage': this.coverage() || null,
      // The picked day at UTC midnight, so the stored instant does not depend on the editor's zone,
      // but the instant the read returned when the day was not touched (NXSAT-727).
      'dc:expired': instantToWrite(this.expires(), this.storedExpiry),
    });
  }
}
