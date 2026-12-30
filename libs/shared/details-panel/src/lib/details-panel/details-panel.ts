import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  booleanAttribute,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import {
  type AbstractControl,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  type ValidationErrors,
  Validators,
} from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  Observable,
  Subscription,
  catchError,
  defer,
  finalize,
  map,
  of,
  switchMap,
  take,
  tap,
  throwError,
} from 'rxjs';

import {
  DocumentLayoutComponent,
  DocumentLayoutFormComponent,
  readValidationFailure,
} from '@agentic-ui/shared/document-layouts';
import {
  NxsAttachmentListComponent,
  NxsCommentsComponent,
  NxsConfirmDialogComponent,
  NxsDateInputComponent,
  NxsDetailsPanelComponent,
  NxsDocTypeIconComponent,
  NxsPanelSectionComponent,
  NxsProcessListComponent,
  NxsTagInputComponent,
  NxsToastService,
  NxsVocabularySelectComponent,
  fileSizeText,
  type NxsAttachment,
  type NxsConfirmDialogData,
  type NxsDetailsPanelTab,
  type NxsHeadingLevel,
  type NxsPanelCollection,
  type NxsProcess,
} from '@nuxeo/satori-platform/components';
import {
  CollectionService,
  DocTypeLabelPipe,
  DocumentDetailService,
  canTagDocument,
  canWriteDocument,
  resolveNatureLabel,
  type DirectoryEntry,
  type L10nDirectoryEntry,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';
import { AppConfigService } from '@nuxeo/satori-platform/app-config';

import { type AttachResult, DetailsPanelData, type DetailsProcess } from '../details-data.service';
import {
  type DetailsChanges,
  type DetailsDraft,
  type DetailsEditScope,
  PANEL_EDITED_FIELDS,
  draftChanges,
  draftOf,
  retryTags,
  writtenOnto,
  hasChanges,
} from '../details-edit';
import { type DetailsSectionId, detailsSections } from '../details-sections';
import {
  type DetailsAttachment,
  attachmentsOf,
  categoriesOf,
  collectionsOf,
  coverageLabel,
  dublinCore,
  generalInfo,
  imageInfo,
  processName,
  sortFilesToAttach,
  tagsOf,
} from '../details-view';
import { DetailsPanelWrites, type DetailsOrphanedWrite } from '../details-writes.service';
import { DetailsSectionState } from '../section-state.service';

type DetailsTab = 'properties' | 'comments';

/** The panel's own fields while editing. Tags and categories are lists; the rest is text as typed. */
type DetailsForm = FormGroup<{
  title: FormControl<string>;
  /** Dublin Core's Title: the same dc:title, mirrored both ways (two fields cannot share a control). */
  dcTitle: FormControl<string>;
  description: FormControl<string>;
  tags: FormControl<readonly string[]>;
  categories: FormControl<readonly string[] | null>;
  width: FormControl<string>;
  height: FormControl<string>;
  dateTime: FormControl<string>;
  language: FormControl<string>;
  rights: FormControl<string>;
  /** A vocabulary id, as `nxs-vocabulary-select` holds one; `null` once cleared. */
  nature: FormControl<string | null>;
  coverage: FormControl<string | null>;
  expires: FormControl<Date | null>;
}>;
type DetailsFieldName = keyof DetailsForm['controls'];

/** Where Nuxeo's message for a property goes, when the panel draws that property's field. */
const FIELD_OF: Readonly<Record<string, DetailsFieldName>> = {
  'dc:title': 'title',
  'dc:description': 'description',
  'dc:subjects': 'categories',
  'dc:language': 'language',
  'dc:rights': 'rights',
  'dc:nature': 'nature',
  'dc:coverage': 'coverage',
  'dc:expired': 'expires',
  'imd:pixel_xdimension': 'width',
  'imd:pixel_ydimension': 'height',
  'imd:date_time_original': 'dateTime',
};

/**
 * The most characters a comment or reply may hold unless the host says otherwise (ticket C3). Nuxeo
 * sets no limit on `comment:text`, so this is the panel's own rule, counted under the box.
 */
export const DETAILS_COMMENT_MAX_LENGTH = 250;

/**
 * How long a downloaded file's object URL is kept, so a browser that starts the save late (older
 * Safari, iOS, a large file on a busy machine) still has it. FileSaver.js keeps its URLs as long.
 */
const DOWNLOAD_URL_TTL_MS = 40_000;

/** How long "Changes saved" stays (prototype: 3 s). */
const SAVED_NOTICE_MS = 3000;

const notBlank = (control: AbstractControl<string>): ValidationErrors | null =>
  control.value.trim() === '' ? { required: true } : null;
const wholeNumber = (control: AbstractControl<string>): ValidationErrors | null =>
  /^\s*\d*\s*$/.test(control.value) ? null : { wholeNumber: true };

/**
 * The Properties panel (NXSAT-912): one panel for Browse, a document's page and the full-screen
 * viewer. A header with the item's icon and name, Properties and Comments tabs, Edit pinned under
 * them, and the collapsible sections that apply to the item.
 *
 * It reads the full document itself from `document.uid`, so a host passes whatever it has (a list
 * row is enough) and the header shows at once. Hosts tell it apart only through `closable`,
 * `primaryActions` and the `--nxs-panel-section-surface` custom property; it has no notion of which page it is on.
 *
 * Callback inputs rather than outputs, because hosts render it by registered ID through
 * `lib-extension-outlet`, which sets inputs only.
 */
@Component({
  selector: 'lib-details-panel',
  standalone: true,
  templateUrl: './details-panel.html',
  styleUrl: './details-panel.scss',
  imports: [
    DatePipe,
    DocTypeLabelPipe,
    DocumentLayoutComponent,
    DocumentLayoutFormComponent,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    NxsAttachmentListComponent,
    NxsCommentsComponent,
    NxsDetailsPanelComponent,
    NxsDocTypeIconComponent,
    NxsPanelSectionComponent,
    NxsProcessListComponent,
    NxsTagInputComponent,
    NxsVocabularySelectComponent,
    NxsDateInputComponent,
    ReactiveFormsModule,
    TranslatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'lib-details-panel', '(keydown.escape)': 'onEscape($event)' },
})
export class DetailsPanelComponent {
  private readonly detail = inject(DocumentDetailService);
  private readonly data = inject(DetailsPanelData);
  private readonly collectionService = inject(CollectionService);
  private readonly writes = inject(DetailsPanelWrites);
  private readonly toast = inject(NxsToastService);
  private readonly config = inject(AppConfigService, { optional: true });
  private readonly dialog = inject(MatDialog);
  private readonly translate = inject(TranslateService);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  protected readonly sectionState = inject(DetailsSectionState);

  /** The item, as the host has it. `null` shows nothing. */
  readonly document = input<NuxeoDocument | null>(null);
  /** Whether the header has a close button. The viewer, which has its own toggle, turns it off. */
  readonly closable = input(true, { transform: booleanAttribute });
  /**
   * Whether Edit and Save are filled primary buttons. The UX guide puts one primary button on a
   * screen: a list page already has its own (Upload), so there they are tonal; the viewer has none
   * and passes `true`.
   */
  readonly primaryActions = input(false, { transform: booleanAttribute });
  protected readonly actionAppearance = computed(() =>
    this.primaryActions() ? 'filled' : 'tonal',
  );
  /** The level of the sections' headings. */
  readonly headingLevel = input<NxsHeadingLevel>(3);
  /**
   * The most characters a comment, reply or edit may hold, counted under the box. `null` sets none.
   * Left unset, the deployment's `comments.maxLength` in bootstrap.json (Layer 0) decides, and
   * without that {@link DETAILS_COMMENT_MAX_LENGTH} (250, the ticket's rule).
   */
  readonly commentMaxLength = input<number | null | undefined>(undefined);
  /** Called when the close button is pressed. Closing also drops an unsaved edit. */
  readonly onClose = input<(() => void) | null>(null);
  /** Called with `true` when an edit starts and `false` when it ends, saved or not. */
  readonly onEditingChange = input<((editing: boolean) => void) | null>(null);
  /** Called with a collection's uid when its chip is pressed. Where that goes is the host's. */
  readonly onCollectionOpen = input<((collectionUid: string) => void) | null>(null);
  /**
   * Called with the document when "Add to collection" is pressed: the host opens its own dialog.
   * Without it the link is not shown.
   */
  readonly onAddToCollection = input<((doc: NuxeoDocument) => void | Promise<boolean>) | null>(
    null,
  );
  /**
   * Called with the document as Nuxeo holds it after a change the panel saved: an attachment added,
   * undone or removed, or a Save. A host refreshes its row or header from it.
   */
  readonly onSaved = input<((doc: NuxeoDocument) => void) | null>(null);

  /** The full document, once read; until then the host's copy. */
  private readonly loaded = signal<NuxeoDocument | null>(null);
  /**
   * Per document, goes up each time a write to it that reads it after starts or ends, and each
   * time a read of it starts (see {@link claim}). A read outside the write queue (the first read of
   * an item, a newer copy the host passed, a quiet retry) shows its answer only if nothing newer
   * started on that document meanwhile: one that ended after a newer write put the older copy
   * back, a removed attachment among it, in the panel and in the host. Per document, because a
   * write to A ending after Browse moved on to B must not drop B's first read: the panel would
   * say "Loading" for good.
   */
  private readonly documentClaims = new Map<string, number>();
  protected readonly loadFailed = signal(false);
  protected readonly item = computed(() => {
    const given = this.document();
    const full = this.loaded();
    return given && full?.uid === given.uid ? full : given;
  });
  protected readonly fullyLoaded = computed(() => {
    const given = this.document();
    return !!given && this.loaded()?.uid === given.uid;
  });

  /** Only a different item counts as a change: a host may hand over a new copy of the same one. */
  private readonly uid = computed(() => this.document()?.uid ?? null);
  /**
   * When the host says the item last changed. A copy changed later than the one the panel read
   * (the document page's Edit dialog saved, say) is read again; the same time, or an earlier one,
   * is the host's copy of what the panel already has.
   */
  private readonly givenModified = computed(() => this.document()?.lastModified ?? null);

  protected readonly tab = signal<DetailsTab>('properties');
  protected readonly editing = signal(false);

  /** Web UI offers Comments only on a document with the `Commentable` facet; so does the panel. */
  private readonly commentable = computed(
    () => this.item()?.facets?.includes('Commentable') ?? false,
  );

  protected readonly tabs = computed<readonly NxsDetailsPanelTab[]>(() => {
    this.languageTick();
    return [
      { id: 'properties', label: this.translate.instant('details-panel.properties') },
      ...(this.commentable()
        ? [{ id: 'comments', label: this.translate.instant('details-panel.comments') }]
        : []),
    ];
  });

  /** The tab on screen: Properties when Comments was chosen and the next item has none. */
  protected readonly shownTab = computed<DetailsTab>(() =>
    this.tab() === 'comments' && this.commentable() ? 'comments' : 'properties',
  );

  protected readonly sections = computed(() =>
    this.fullyLoaded() ? detailsSections(this.item()) : [],
  );

  protected readonly general = computed(() => {
    const doc = this.item();
    return doc ? generalInfo(doc) : null;
  });
  protected readonly sizeText = computed(() => {
    const size = this.general()?.size;
    return size === null || size === undefined ? '' : fileSizeText(size);
  });
  protected readonly tagList = computed(() => {
    const doc = this.item();
    return doc ? tagsOf(doc) : [];
  });
  private readonly subjectEntries = signal<readonly L10nDirectoryEntry[]>([]);
  private readonly natureEntries = signal<readonly DirectoryEntry[]>([]);
  private readonly coverageEntries = signal<readonly L10nDirectoryEntry[]>([]);
  protected readonly categories = computed(() => {
    const doc = this.item();
    return doc ? categoriesOf(doc, this.subjectEntries()) : [];
  });
  protected readonly collections = computed(() => {
    const doc = this.item();
    return doc ? collectionsOf(doc) : [];
  });
  protected readonly collectionsBusy = signal(false);
  protected readonly image = computed(() => {
    const doc = this.item();
    return doc ? imageInfo(doc) : null;
  });
  protected readonly dc = computed(() => {
    const doc = this.item();
    return doc ? dublinCore(doc) : null;
  });

  /** A folder's item count, for the item it was read for. */
  private readonly contents = signal<{ readonly uid: string; readonly count: number } | null>(null);
  protected readonly contentsCount = computed(() => {
    const read = this.contents();
    return read && read.uid === this.uid() ? read.count : null;
  });

  /** The linked processes, read the first time the section is open for this item. */
  private readonly processRead = signal<{
    readonly uid: string;
    readonly list: readonly DetailsProcess[];
  } | null>(null);
  protected readonly processes = computed<readonly NxsProcess[] | null>(() => {
    this.languageTick();
    const read = this.processRead();
    if (!read || read.uid !== this.uid()) return null;
    return read.list.map((process) => ({
      id: process.id,
      status: process.status,
      name: processName(process.title, (key) => this.translate.instant(key)),
    }));
  });

  protected readonly attachments = computed<readonly DetailsAttachment[]>(() => {
    const doc = this.item();
    return doc ? attachmentsOf(doc) : [];
  });
  /**
   * Attachment writes asked for and not yet ended. A count, not a flag: an Undo pressed during an
   * upload is queued behind it, and the first to end must not mark the list idle.
   */
  private readonly attachmentWrites = signal(0);
  protected readonly attachmentsBusy = computed(() => this.attachmentWrites() > 0);
  protected readonly attachError = signal('');
  /** Ids of the attachments just added, tinted for a moment. */
  protected readonly freshAttachments = signal<readonly string[]>([]);
  private freshTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly attachmentList = viewChild(NxsAttachmentListComponent);

  /**
   * Whether this user may change the document, on the document itself: not a version, and not a
   * published copy. One rule for Edit and for attachments, which save at once, outside Edit
   * (decision Q1).
   */
  protected readonly canWrite = computed(() => {
    const doc = this.item();
    return this.fullyLoaded() && !!doc && !doc.isVersion && !doc.isProxy && canWriteDocument(doc);
  });

  /** The panel's own fields while editing; `null` at rest. Rebuilt from the document for each edit. */
  protected readonly form = signal<DetailsForm | null>(null);
  protected readonly saving = signal(false);
  /** Why the last Save failed, when no field could say so. */
  protected readonly saveError = signal('');
  /** "Changes saved", for a moment after a Save. */
  protected readonly savedNotice = signal(false);
  private savedTimer: ReturnType<typeof setTimeout> | null = null;
  /** The properties the panel's own fields write, left out of the type's layout form. */
  protected readonly editedFields = PANEL_EDITED_FIELDS;
  /** The comment limit in force: the host's, else the deployment's, else 250. */
  protected readonly commentLimit = computed(() => {
    const given = this.commentMaxLength();
    if (given !== undefined) return given;
    return this.config?.bootstrap().comments?.maxLength ?? DETAILS_COMMENT_MAX_LENGTH;
  });
  /**
   * Save waits for the type's edit layout: pressing it before the layout has loaded would check and
   * send nothing of it.
   */
  protected readonly layoutReady = computed(() => this.layoutForm()?.ready() ?? true);
  /** Dublin Core's Nature as its label ("Application"); the id while the vocabulary loads or fails. */
  protected readonly natureText = computed(() => {
    const id = this.dc()?.nature ?? '';
    return id ? resolveNatureLabel(id, [...this.natureEntries()]) : '';
  });
  /** Dublin Core's Coverage as its label ("Africa / Benin"); the id while the vocabulary loads or fails. */
  protected readonly coverageText = computed(() => {
    const id = this.dc()?.coverage ?? '';
    return id ? coverageLabel(id, this.coverageEntries()) : '';
  });
  /**
   * The lifecycle state as a person reads it: Nuxeo's default states have a label ("Project"); a
   * state a customer's lifecycle adds is shown as Nuxeo names it.
   */
  protected readonly stateText = computed(() => {
    this.languageTick();
    const state = this.general()?.state ?? '';
    if (!state) return '';
    const key = `details-panel.state.${state}`;
    const label = this.translate.instant(key);
    return label && label !== key ? label : state;
  });

  /** Dublin Core's Language as its name ("English"), worked out once per value and UI language. */
  protected readonly languageText = computed(() => {
    this.languageTick();
    const core = this.dc();
    return core ? this.languageName(core.language) : '';
  });
  private readonly layoutForm = viewChild(DocumentLayoutFormComponent);

  /**
   * D3: when a contributed `documentEdit` form is on screen it owns Title, Description and the
   * Dublin Core fields, so the panel does not draw a second control for them.
   */
  protected readonly ownsDublinCore = computed(() => !(this.layoutForm()?.usesEntry() ?? false));
  /** Tags need Write, not only WriteProperties (Web UI's `isTaggable`). */
  protected readonly canTag = computed(() => canTagDocument(this.item()));

  private readonly editScope = computed<DetailsEditScope>(() => {
    const sections = this.sections();
    return {
      dublinCore: this.ownsDublinCore(),
      tags: sections.includes('tags') && this.canTag(),
      categories: sections.includes('categories'),
      image: sections.includes('image'),
    };
  });

  private readonly languageTick = signal(0);
  private reading: Subscription | null = null;
  private processReading: string | null = null;
  /**
   * The document the edit on screen started from (or was rebuilt from after a partial save). Save
   * sends what differs from it, not from `item()`: an attach or removal meanwhile reads the item
   * again, and a field another user changed since would otherwise look edited and be written back.
   */
  private readonly editBase = signal<NuxeoDocument | null>(null);
  /** What the type's layout form edits: the edit's own copy while editing, else the item. */
  protected readonly layoutDocument = computed(() => this.editBase() ?? this.item());
  /** The two title controls kept equal, for the form on screen only: dropped with it. */
  private mirrors = new Subscription();
  /**
   * The category vocabulary: whether it has arrived, and the item it was last asked for while it has
   * not. An empty answer (a failed read gives one) is asked again for the next item, never in a loop
   * for the same one.
   */
  private subjectsHave = false;
  private subjectsAskedFor: string | null = null;

  constructor() {
    this.translate.onLangChange
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.languageTick.update((n) => n + 1));

    // A different item ends any edit and reads that item; the same item re-passed does nothing.
    effect(() => {
      const uid = this.uid();
      untracked(() => this.read(uid));
    });

    // The same item, changed since the panel read it: read again, unless an edit is open. Editing
    // is tracked, so a copy that came in during an edit is read once the edit ends (Cancel, Escape):
    // otherwise the panel kept showing the older document until the host's copy changed again.
    effect(() => {
      const modified = this.givenModified();
      if (this.editing()) return;
      untracked(() => this.readIfNewer(modified));
    });

    // A collection changed anywhere in the app (the document page's toolbar, Browse's header):
    // the Collections section reads its list again. Only a change made after the panel opened.
    let collectionsSeen = this.latestCollectionChange();
    effect(() => {
      const latest = this.latestCollectionChange();
      if (latest <= collectionsSeen) return;
      collectionsSeen = latest;
      untracked(() => {
        const uid = this.uid();
        if (uid && this.loaded()?.uid === uid) this.refreshCollections(uid);
      });
    });

    // A folder's Contents count, once the full read says it is one.
    effect(() => {
      const uid = this.uid();
      const folder = this.fullyLoaded() && this.general()?.folder;
      if (uid && folder) untracked(() => this.readContents(uid));
    });

    // Linked processes: read when the section is first open for an item, not with every item.
    effect(() => {
      const uid = this.uid();
      const wanted =
        !!uid && this.sections().includes('processes') && this.sectionState.isOpen('processes');
      if (wanted) untracked(() => this.readProcesses(uid));
    });

    // The category vocabulary, once a section has a category to name.
    effect(() => {
      const uid = this.uid();
      const named =
        this.sections().includes('categories') &&
        Array.isArray(this.item()?.properties?.['dc:subjects']) &&
        (this.item()?.properties?.['dc:subjects'] as unknown[]).length > 0;
      // Once per item at most: re-asking on the answer itself looped (`subjectEntries` is not read here).
      if (named && !this.subjectsHave && this.subjectsAskedFor !== uid) {
        this.subjectsAskedFor = uid;
        untracked(() =>
          this.data
            .subjects()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe((entries) => {
              if (entries.length) this.subjectsHave = true;
              this.subjectEntries.set(entries);
            }),
        );
      }
    });

    // Nature's and Coverage's vocabularies, once the Dublin Core section has one to name (F4).
    // The reads are shared: asking again for the next item costs nothing once one has arrived.
    effect(() => {
      this.languageTick();
      const core = this.sections().includes('dublinCore') ? this.dc() : null;
      if (!core) return;
      untracked(() => {
        if (core.nature) {
          const lang = this.translate.getCurrentLang() || 'en';
          this.data
            .natures(lang)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe((entries) => this.natureEntries.set(entries));
        }
        if (core.coverage && !this.coverageEntries().length) {
          this.data
            .coverages()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe((entries) => this.coverageEntries.set(entries));
        }
      });
    });

    this.destroyRef.onDestroy(() => {
      if (this.freshTimer) clearTimeout(this.freshTimer);
      if (this.savedTimer) clearTimeout(this.savedTimer);
      this.mirrors.unsubscribe();
      if (this.editing()) this.onEditingChange()?.(false);
    });
  }

  protected sectionHeading(id: DetailsSectionId): string {
    this.languageTick();
    return this.translate.instant(`details-panel.section.${id}`);
  }

  /**
   * A language code as its name in the UI's language ("English" for `en`), as the UX prototype
   * shows Language. Anything that is not a language code is shown as it is stored.
   */
  private languageName(code: string): string {
    const value = code.trim();
    if (!/^[A-Za-z]{2,3}([-_][A-Za-z0-9]{2,8})*$/.test(value)) return value;
    try {
      const names = new Intl.DisplayNames([this.translate.getCurrentLang() || 'en'], {
        type: 'language',
        fallback: 'code',
      });
      return names.of(value.replace(/_/g, '-')) ?? value;
    } catch {
      return value;
    }
  }

  protected openCollection(collection: NxsPanelCollection): void {
    this.onCollectionOpen()?.(collection.uid);
  }

  /**
   * A host that says the document was added (a promise of `true`) gets the Collections re-read. Only
   * the collections change, so an edit open meanwhile keeps its draft: a full read would end it.
   *
   * Any promise-like answer counts, not only `instanceof Promise`: with zone.js loaded the global
   * `Promise` is zone.js's own, and a native `async` function's result is not an instance of it.
   * Browse's and the viewer's hosts are `async`, so that test ignored their answer and nothing was
   * re-read (seen in the app; the unit tests run without zone.js).
   */
  protected addToCollection(): void {
    const doc = this.item();
    if (!doc) return;
    const added = this.onAddToCollection()?.(doc);
    if (added && typeof (added as PromiseLike<boolean>).then === 'function') {
      void Promise.resolve(added).then(
        (yes) => {
          if (yes === true && this.uid() === doc.uid && !this.destroyRef.destroyed) {
            this.refreshCollections(doc.uid);
          }
        },
        () => undefined,
      );
    }
  }

  /** The newest change `CollectionService` has recorded, 0 before any. */
  private latestCollectionChange(): number {
    return Math.max(0, ...this.collectionService.changes().values());
  }

  /**
   * Grows with every change the panel makes to the list (a removal, its Undo), so a read that set
   * out before one cannot put back what it changed: its answer is older than the list on screen.
   */
  private collectionsGeneration = 0;
  private collectionsRefresh: Subscription | null = null;

  /** Reads the item again and takes only its collections, leaving the rest (and any draft) as it is. */
  private refreshCollections(uid: string): void {
    this.collectionsRefresh?.unsubscribe();
    const generation = this.collectionsGeneration;
    this.collectionsRefresh = this.detail
      .getFullDocument(uid, { breadcrumb: true })
      .pipe(take(1), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (doc) => {
          if (generation !== this.collectionsGeneration) return;
          const fresh = doc.contextParameters?.['collections'];
          this.setCollections(uid, () => (Array.isArray(fresh) ? [...fresh] : []));
        },
        // The list on screen stays; the next read of the item brings the change.
        error: () => undefined,
      });
  }

  /**
   * Takes the document out of a collection at once, with Undo, as the prototype and the document
   * page do. One change at a time, so a second press cannot overlap one on its way.
   */
  protected removeFromCollection(collection: NxsPanelCollection): void {
    const uid = this.uid();
    if (!uid || this.collectionsBusy()) return;
    const position = this.collections().findIndex((entry) => entry.uid === collection.uid);
    const removed = () =>
      this.toast.show(
        this.translate.instant('details-panel.collections.removed', { name: collection.title }),
        {
          action: {
            label: this.translate.instant('details-panel.undo'),
            run: () => this.putBackInCollection(uid, collection),
          },
        },
      );
    this.runCollectionWrite(
      uid,
      this.collectionService.removeMembers(collection.uid, [uid]),
      () => {
        this.setCollections(uid, (listed) =>
          listed.filter((entry) => (entry as { uid?: string } | null)?.uid !== collection.uid),
        );
        this.focusAfterCollectionRemoval(uid, position);
        removed();
      },
      // Closed by then: no list or focus to put right, but the removal is still said, with Undo.
      removed,
    );
  }

  private putBackInCollection(uid: string, collection: NxsPanelCollection): void {
    this.runCollectionWrite(uid, this.detail.addToCollection(uid, collection.uid), () =>
      this.setCollections(uid, (listed) =>
        listed.some((entry) => (entry as { uid?: string } | null)?.uid === collection.uid)
          ? [...listed]
          : [...listed, { uid: collection.uid, title: collection.title, type: 'Collection' }],
      ),
    );
  }

  /**
   * One collection change, queued behind the document's other writes. One at a time
   * ({@link collectionsBusy}), and each start and end moves the generation on, so a collections read
   * that started before it cannot put the old list back. `done` updates the list on screen, and
   * `orphanedDone` runs instead when the panel has closed by then; a failure is a toast either way.
   */
  private runCollectionWrite(
    uid: string,
    write: Observable<unknown>,
    done: () => void,
    orphanedDone?: () => void,
  ): void {
    this.collectionsBusy.set(true);
    this.collectionsGeneration += 1;
    const failed = () =>
      this.toast.error(this.translate.instant('details-panel.collections.change-failed'));
    this.writes
      // A change that fails after the panel has closed (an Undo pressed on the toast) still says so.
      .run(uid, write, this.destroyRef, { next: () => orphanedDone?.(), error: failed })
      .pipe(
        finalize(() => this.collectionsBusy.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.collectionsGeneration += 1;
          done();
        },
        error: failed,
      });
  }

  /**
   * The Remove button pressed has gone with its chip, and focus with it. It goes to the chip that
   * took its place, else the one before, else Add to collection, else the section's heading, as
   * attachment removal does: a keyboard user keeps their place, and the Undo toast takes no focus.
   */
  private focusAfterCollectionRemoval(uid: string, position: number): void {
    afterNextRender(
      () => {
        const section = this.element.nativeElement.querySelector(
          'nxs-panel-section[data-section="collections"]',
        );
        // Only focus the removal took with it: a removal that ends late (slow, or queued behind an
        // upload) leaves alone a user who has moved on, or another item now on screen.
        if (!section || this.uid() !== uid || !this.focusWasLost(section)) return;
        const removes = [
          ...section.querySelectorAll<HTMLButtonElement>('.lib-details-panel__collection-remove'),
        ];
        const target =
          removes[Math.min(Math.max(position, 0), removes.length - 1)] ??
          section.querySelector<HTMLButtonElement>('.lib-details-panel__collection-add') ??
          section.querySelector<HTMLButtonElement>('button');
        target?.focus();
      },
      { injector: this.injector },
    );
  }

  /**
   * Back into the list after a removal, as `focusAfterRemoval` places it, but only for focus the
   * removal took with it: one that ends late (slow, or queued behind an upload) leaves alone a user
   * who has moved to another control, or another item now on screen.
   */
  private focusAfterAttachmentRemoval(uid: string, position: number): void {
    afterNextRender(
      () => {
        const list = this.element.nativeElement.querySelector('nxs-attachment-list');
        if (this.uid() !== uid || !this.focusWasLost(list)) return;
        this.attachmentList()?.focusAfterRemoval(position);
      },
      { injector: this.injector },
    );
  }

  /** Focus fell to `<body>` with a removed control, or is still inside `region`. */
  private focusWasLost(region: Element | null): boolean {
    const active = this.element.nativeElement.ownerDocument.activeElement;
    return !active || active === active.ownerDocument.body || !!region?.contains(active);
  }

  /** Changes the panel's copy of the enricher's list, only while that item is still the one shown. */
  private setCollections(uid: string, change: (listed: readonly unknown[]) => unknown[]): void {
    const current = this.loaded();
    if (!current || current.uid !== uid || this.uid() !== uid) return;
    const listed = current.contextParameters?.['collections'];
    this.loaded.set({
      ...current,
      contextParameters: {
        ...current.contextParameters,
        collections: change(Array.isArray(listed) ? listed : []),
      },
    });
  }

  /**
   * Files picked or dropped: those that may be attached go in at once, with Undo; those that may not
   * are named on the zone with the reason. Nothing waits for Edit or Save (decision Q1).
   */
  protected attachFiles(files: readonly File[]): void {
    const uid = this.uid();
    if (!uid || !this.canWrite() || this.attachmentsBusy()) return;
    const { accepted, refused } = sortFilesToAttach(files, this.attachments());
    const refusals = refused.map(
      ({ file, problem }) => `${file.name}: ${this.translate.instant(problem)}`,
    );
    this.attachError.set(this.refusalText(refusals));
    if (accepted.length === 0) return;
    const before = new Set(this.attachments().map((item) => item.id));
    this.runAttachmentWrite(uid, this.data.attach(uid, accepted), {
      done: ({ result, doc }) => this.attached(uid, result, before, refusals, doc),
      failed: () =>
        this.attachError.set(this.translate.instant('details-panel.attachments.failed')),
      // Closed, or another item on screen, by then: the zone is not this item's, so the outcome is
      // said in toasts, the attached files' with the same Undo as on screen.
      orphanedDone: ({ result, doc }) => {
        if (result.failed) {
          this.toast.error(
            this.translate.instant('details-panel.attachments.not-attached', {
              name: result.failed.name,
            }),
          );
        }
        this.attachedToast(uid, result, this.addedBy(result, before, doc));
      },
      orphanedFailed: () =>
        this.toast.error(this.translate.instant('details-panel.attachments.failed')),
    });
  }

  private attached(
    uid: string,
    result: AttachResult,
    before: ReadonlySet<string>,
    refusals: readonly string[],
    doc: NuxeoDocument | null,
  ): void {
    if (result.failed) {
      const failed = this.translate.instant('details-panel.attachments.not-attached', {
        name: result.failed.name,
      });
      this.attachError.set(this.refusalText([...refusals, failed]));
    }
    if (result.attached.length === 0) return;
    const added = this.addedBy(result, before, doc);
    this.showFresh(added.map((item) => item.id));
    this.attachedToast(uid, result, added);
  }

  /** The files an upload added, as the read after it lists them; none when that read failed. */
  private addedBy(
    result: AttachResult,
    before: ReadonlySet<string>,
    doc: NuxeoDocument | null,
  ): DetailsAttachment[] {
    const names = new Set(result.attached.map((file) => file.name));
    return doc
      ? attachmentsOf(doc).filter((item) => !before.has(item.id) && names.has(item.name))
      : [];
  }

  /** "Attached …", with Undo, whether or not the panel still shows the item. */
  private attachedToast(
    uid: string,
    result: AttachResult,
    added: readonly DetailsAttachment[],
  ): void {
    if (result.attached.length === 0) return;
    // Undo only when every file that went in was found again: an Undo that takes off fewer, or
    // nothing, would say it had.
    const undoable = added.length === result.attached.length;
    this.toast.show(
      this.attachedMessage(result.attached),
      undoable
        ? {
            action: {
              label: this.translate.instant('details-panel.undo'),
              run: () => this.undoAttach(uid, added),
            },
          }
        : undefined,
    );
  }

  private attachedMessage(attached: readonly File[]): string {
    return attached.length === 1
      ? this.translate.instant('details-panel.attachments.attached-one', { name: attached[0].name })
      : this.translate.instant('details-panel.attachments.attached-other', {
          count: attached.length,
        });
  }

  private undoAttach(uid: string, added: readonly DetailsAttachment[]): void {
    const undoFailed = () =>
      this.toast.error(this.translate.instant('details-panel.attachments.undo-failed'));
    this.runAttachmentWrite(
      uid,
      this.data.removeAttachments(
        uid,
        added.map((item) => item.match),
      ),
      { done: () => undefined, failed: undoFailed },
    );
  }

  /** Remove asks first and cannot be undone (decision, 2026-12-15: "Confirm, no Undo"). */
  protected confirmRemoveAttachment(item: NxsAttachment): void {
    const uid = this.uid();
    const attachment = this.attachments().find((entry) => entry.id === item.id);
    if (!uid || !attachment || !this.canWrite() || this.attachmentsBusy()) return;
    const position = this.attachments().indexOf(attachment);
    this.dialog
      .open<NxsConfirmDialogComponent, NxsConfirmDialogData, true>(NxsConfirmDialogComponent, {
        data: {
          title: this.translate.instant('details-panel.attachments.remove-title'),
          message: this.translate.instant('details-panel.attachments.remove-question', {
            name: attachment.name,
          }),
          confirmLabel: this.translate.instant('details-panel.attachments.remove'),
          destructive: true,
        },
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((confirmed) => {
        if (confirmed === true) this.removeAttachment(uid, attachment, position);
      });
  }

  private removeAttachment(uid: string, attachment: DetailsAttachment, position: number): void {
    this.attachError.set('');
    const removeFailed = () =>
      this.toast.error(
        this.translate.instant('details-panel.attachments.remove-failed', {
          name: attachment.name,
        }),
      );
    this.runAttachmentWrite(uid, this.data.removeAttachments(uid, [attachment.match]), {
      done: ({ result }) => {
        // Already gone (another tab or user): the list just catches up, with no claim to have
        // removed it.
        if (result !== null) {
          this.toast.show(
            this.translate.instant('details-panel.attachments.removed', {
              name: attachment.name,
            }),
          );
        }
        this.focusAfterAttachmentRemoval(uid, position);
      },
      failed: removeFailed,
      orphanedDone: ({ result }) => {
        if (result !== null) {
          this.toast.show(
            this.translate.instant('details-panel.attachments.removed', { name: attachment.name }),
          );
        }
      },
    });
  }

  /**
   * One attachment write (an upload, its Undo, a removal), queued behind the document's other
   * writes, counted in {@link attachmentsBusy}, and claiming the item until it ends. Its read is
   * shown and the host told (`onSaved`), then `done` runs.
   *
   * The host hears once. `DetailsPanelWrites.run` hands the outcome to the `orphaned` handlers only
   * when the panel has closed by the time the write ends; while it is open the subscription below
   * hears it instead. So `orphaned` tells the host (with `onSaved` read now, while the panel is
   * alive) and says the outcome in a toast, `orphanedFailed` defaulting to `failed`. The same
   * toast-only handlers run when the panel is open but shows another item by then (Browse moved
   * on): the zone's error line and the new-file tint belong to the item they are about.
   */
  private runAttachmentWrite<R>(
    uid: string,
    write: Observable<R>,
    handlers: {
      readonly done: (written: { result: R; doc: NuxeoDocument | null }) => void;
      readonly failed: () => void;
      readonly orphanedDone?: (written: { result: R; doc: NuxeoDocument | null }) => void;
      readonly orphanedFailed?: () => void;
    },
  ): void {
    this.attachmentWrites.update((n) => n + 1);
    this.claim(uid);
    const orphanedFailed = handlers.orphanedFailed ?? handlers.failed;
    const onSaved = this.onSaved();
    const orphaned: DetailsOrphanedWrite<{ result: R; doc: NuxeoDocument | null }> = {
      next: (written) => {
        if (written.doc) onSaved?.(written.doc);
        handlers.orphanedDone?.(written);
      },
      error: () => orphanedFailed(),
    };
    this.writes
      .run(uid, this.writtenThenRead(uid, write), this.destroyRef, orphaned)
      .pipe(
        tap(() => this.endWrite(uid)),
        finalize(() => this.attachmentWrites.update((n) => n - 1)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (written) => {
          this.showRead(uid, written.doc);
          if (written.doc) this.onSaved()?.(written.doc);
          // Another item is on screen now: what this write says goes in a toast, not on its zone.
          if (this.uid() === uid) handlers.done(written);
          else handlers.orphanedDone?.(written);
        },
        error: () => (this.uid() === uid ? handlers.failed : orphanedFailed)(),
      });
  }

  /**
   * Saved by the browser under the file's own name, read through the authenticated API (never a
   * Nuxeo URL in the page) and the object URL revoked {@link DOWNLOAD_URL_TTL_MS} after the click.
   *
   * The file is fetched by its position in `files:files`, and the list on screen may not have it
   * right: a removal moves the files after it, and B's position then names C, saved under B's name.
   * That list can be behind for longer than this panel's own writes: a write queued by a panel that
   * has since closed (or by the other panel on the same document) is not in this panel's count, and
   * a write whose read failed leaves the old list on screen. So the download takes its turn in the
   * application's queue for the document, behind every write to it, and reads the position afresh
   * when its turn comes, finding the file by its id (digest, name and which repeat), not by where
   * it was drawn. Closing the panel does not drop it: the file is still saved, or the failure said.
   */
  protected downloadAttachment(item: NxsAttachment): void {
    const uid = this.uid();
    const shown = this.attachments().find((entry) => entry.id === item.id);
    if (!uid || !shown || this.attachmentsBusy()) return;
    // Deferred: the read is made when the turn comes, not when Download is pressed.
    const fetch = defer(() => this.detail.getFullDocument(uid)).pipe(
      take(1),
      switchMap((doc) => {
        const current = attachmentsOf(doc).find((entry) => entry.id === shown.id);
        return current
          ? this.detail.fetchBlobByXpath(uid, `files:files/${current.index}/file`, {
              clientReason: 'download',
            })
          : throwError(() => new Error(`${shown.name} is no longer attached`));
      }),
    );
    const save = (blob: Blob): void => {
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = shown.name;
      link.click();
      // Not in the same task as the click: Safari and Firefox may start the save after it.
      setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_URL_TTL_MS);
    };
    const failed = (): void =>
      this.toast.error(
        this.translate.instant('details-panel.attachments.download-failed', { name: shown.name }),
      );
    this.writes
      // A download asked for is still saved, or said to have failed, when the panel closes first.
      .run(uid, fetch, this.destroyRef, { next: save, error: failed })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: save, error: failed });
  }

  private refusalText(refusals: readonly string[]): string {
    if (refusals.length <= 1) return refusals[0] ?? '';
    return `${this.translate.instant('details-panel.attachments.some-refused', {
      count: refusals.length,
    })} ${refusals[0]}`;
  }

  private showFresh(ids: readonly string[]): void {
    if (this.freshTimer) clearTimeout(this.freshTimer);
    this.freshAttachments.set(ids);
    this.freshTimer = setTimeout(() => {
      this.freshTimer = null;
      this.freshAttachments.set([]);
    }, 2500);
  }

  /**
   * A write, then the read after it, as one piece of work for `DetailsPanelWrites`: it uses no
   * state of the panel's, so it runs to its end, and the host hears of the result, after the panel
   * has gone. The read is `null` when it fails: a write that went through is not reported as failed.
   */
  private writtenThenRead<R>(
    uid: string,
    write: Observable<R>,
  ): Observable<{ result: R; doc: NuxeoDocument | null }> {
    return write.pipe(
      switchMap((result) =>
        this.detail.getFullDocument(uid, { breadcrumb: true }).pipe(
          take(1),
          catchError(() => of(null)),
          map((doc) => ({ result, doc })),
        ),
      ),
    );
  }

  /** The read after a write, on screen while that item still is; a failed one is tried quietly. */
  private showRead(uid: string, doc: NuxeoDocument | null): void {
    if (!doc) {
      this.refreshQuietly(uid);
      return;
    }
    if (this.uid() === uid) this.loaded.set(doc);
  }

  /**
   * A queued write ended: it claims the item again, before its own read is shown. A retry that
   * started while it waited in the queue (an upload's, with an Undo behind it) is older than it,
   * and its copy would put back what the write took off.
   */
  private endWrite(uid: string): void {
    this.claim(uid);
  }

  /** Claims document `uid`, for {@link documentClaims}; the claim holds until the next one. */
  private claim(uid: string): number {
    const claim = (this.documentClaims.get(uid) ?? 0) + 1;
    this.documentClaims.set(uid, claim);
    return claim;
  }

  private holds(uid: string, claim: number): boolean {
    return this.documentClaims.get(uid) === claim;
  }

  /**
   * Reads the item once more, keeping what is on screen (and any draft) when that fails too. The
   * host hears of it as of any other write's read, so its own copy (Browse's row) follows.
   */
  private refreshQuietly(uid: string): void {
    const claim = this.claim(uid);
    this.detail
      .getFullDocument(uid, { breadcrumb: true })
      .pipe(take(1), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (doc) => {
          if (this.uid() !== uid || !this.holds(uid, claim)) return;
          this.loaded.set(doc);
          this.onSaved()?.(doc);
        },
        error: () => undefined,
      });
  }

  protected selectTab(id: string): void {
    if (id === 'properties' || id === 'comments') this.tab.set(id);
  }

  protected startEdit(): void {
    const doc = this.item();
    if (!doc || !this.canWrite() || this.editing()) return;
    this.editBase.set(doc);
    this.form.set(this.buildForm(draftOf(doc)));
    this.saveError.set('');
    this.hideSavedNotice();
    this.sectionState.openAll(this.sections());
    this.setEditing(true);
    afterNextRender(() => this.focusFirst('input, textarea'), { injector: this.injector });
  }

  protected cancelEdit(): void {
    if (!this.editing() || this.saving()) return;
    this.endEdit();
    this.focusEdit();
  }

  /**
   * Checks every field, then sends only what changed: the properties in one PUT, then the tags.
   * Nothing changed leaves edit mode without a request or a message, as the Edit dialog does. A
   * refused Save keeps the draft and puts Nuxeo's messages on the fields they name (decision Q8).
   */
  protected saveEdit(): void {
    const doc = this.editBase() ?? this.item();
    const form = this.form();
    const uid = this.uid();
    if (!doc || !form || !uid || !this.editing() || this.saving()) return;
    const layout = this.layoutForm();
    if (layout && !layout.ready()) return;
    this.saveError.set('');
    form.markAllAsTouched();
    const layoutValid = layout ? layout.validate() : true;
    if (form.invalid || !layoutValid) {
      this.sectionState.openAll(this.sections());
      afterNextRender(() => this.focusFirst('[aria-invalid="true"], .ng-invalid input'), {
        injector: this.injector,
      });
      return;
    }

    const draft = form.getRawValue() as DetailsDraft;
    const changes = draftChanges(
      doc,
      {
        ...draft,
        categories: draft.categories ?? [],
        nature: draft.nature ?? '',
        coverage: draft.coverage ?? '',
      },
      this.editScope(),
    );
    const layoutChanges = layout?.changedProperties() ?? {};
    if (!hasChanges(changes, layoutChanges)) {
      this.endEdit();
      this.focusEdit();
      return;
    }

    this.saving.set(true);
    form.disable();
    this.claim(uid);
    const onSaved = this.onSaved();
    this.writes
      .run(
        uid,
        // A Save that went through is not reported as failed because the read after it did not.
        // The read is part of the write, so the host still hears of it when the panel has gone.
        this.writtenThenRead(
          uid,
          this.data.save(
            uid,
            { ...layoutChanges, ...changes.properties },
            changes.tagsAdded,
            changes.tagsRemoved,
          ),
        ),
        this.destroyRef,
        {
          next: ({ result, doc }) => {
            if (doc) onSaved?.(doc);
            if (result.failedTags.length) {
              this.toast.error(
                this.translate.instant('details-panel.editing.tags-failed', {
                  tags: result.failedTags.join(', '),
                }),
              );
            } else {
              this.toast.show(this.translate.instant('details-panel.editing.saved'));
            }
          },
          error: (failure) =>
            this.toast.error(
              this.translate.instant(
                failure instanceof HttpErrorResponse && failure.status === 403
                  ? 'details-panel.editing.save-forbidden'
                  : 'details-panel.editing.save-failed',
              ),
            ),
        },
      )
      .pipe(
        tap(() => this.endWrite(uid)),
        finalize(() => this.saving.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: ({ result, doc: saved }) => {
          if (saved && this.uid() === uid) this.loaded.set(saved);
          if (saved) this.onSaved()?.(saved);
          // The panel moved on meanwhile (another item, or a new edit): the host has heard, and
          // nothing here is this save's to change.
          if (!this.stillEditing(uid, form)) return;
          if (result.failedTags.length) {
            this.keepTagDraft(
              // No read: what the Save wrote is known, so the retry sends only the failed tags.
              saved ??
                writtenOnto(
                  doc,
                  { ...layoutChanges, ...changes.properties },
                  changes,
                  result.failedTags,
                ),
              changes,
              result.failedTags,
            );
            this.saveError.set(
              this.translate.instant('details-panel.editing.tags-failed', {
                tags: result.failedTags.join(', '),
              }),
            );
            return;
          }
          this.endEdit();
          if (!saved) this.read(uid);
          this.showSavedNotice();
          this.focusEdit();
        },
        error: (failure: unknown) => {
          if (!this.stillEditing(uid, form)) return;
          form.enable();
          this.saveError.set(this.failureMessage(form, failure));
        },
      });
  }

  /** The edit a save was sent from is still the one on screen, for the same item. */
  private stillEditing(uid: string, form: DetailsForm): boolean {
    return this.uid() === uid && this.form() === form;
  }

  /** The text under a field: why it cannot be saved, once the user has left it or pressed Save. */
  protected fieldError(name: DetailsFieldName): string {
    const control = this.form()?.controls[name];
    if (!control?.touched || !control.errors) return '';
    const errors = control.errors;
    if (typeof errors['server'] === 'string') return errors['server'];
    if (errors['required']) return this.translate.instant('details-panel.editing.title-required');
    if (errors['wholeNumber']) return this.translate.instant('details-panel.editing.whole-number');
    return '';
  }

  protected close(): void {
    if (this.editing()) this.endEdit();
    this.onClose()?.();
  }

  /**
   * Escape inside the panel cancels an edit and goes no further, so it doesn't also close a host.
   * Not from a field whose suggestion list is open: that Escape closes the list (the overlay hears it
   * on `document`, after this host), and the draft stays.
   */
  protected onEscape(event: Event): void {
    if (!this.editing()) return;
    // An Escape that ends an IME composition (Japanese, Chinese, Korean input) is the input
    // method's: it dismisses the candidates, and the draft stays.
    if (event instanceof KeyboardEvent && event.isComposing) return;
    const target = event.target instanceof Element ? event.target : null;
    if (
      target?.getAttribute('role') === 'combobox' &&
      target.getAttribute('aria-expanded') === 'true'
    ) {
      return;
    }
    event.stopPropagation();
    event.preventDefault();
    this.cancelEdit();
  }

  protected retry(): void {
    this.read(this.uid());
  }

  /**
   * What the panel said about the item it showed (an attachment refused, "Changes saved", a Save
   * that failed, the files just added) does not follow it to the next item.
   */
  private clearItemFeedback(): void {
    this.attachError.set('');
    this.saveError.set('');
    this.hideSavedNotice();
    if (this.freshTimer) clearTimeout(this.freshTimer);
    this.freshTimer = null;
    this.freshAttachments.set([]);
  }

  private read(uid: string | null): void {
    this.reading?.unsubscribe();
    this.reading = null;
    // A collections refresh from before this read is older than it: going to B and back to A must
    // not let A's earlier refresh put back the list this read brings.
    this.collectionsRefresh?.unsubscribe();
    this.collectionsRefresh = null;
    this.collectionsGeneration += 1;
    if (this.editing()) this.endEdit();
    this.loadFailed.set(false);
    if (this.loaded()?.uid !== uid) {
      this.loaded.set(null);
      this.clearItemFeedback();
    }
    if (!uid) return;
    const claim = this.claim(uid);
    this.reading = this.detail
      .getFullDocument(uid, { breadcrumb: true })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        // A write or read that started after this one has the item now (see documentClaims).
        next: (doc) => {
          if (this.holds(uid, claim)) this.loaded.set(doc);
        },
        error: () => {
          if (this.holds(uid, claim)) this.loadFailed.set(true);
        },
      });
  }

  /**
   * Reads the item again when the host's copy is newer than the one read, keeping what is on
   * screen until the answer comes. Not while editing: the read would replace the draft's base.
   */
  private readIfNewer(modified: string | null): void {
    const uid = this.uid();
    const loaded = this.loaded();
    if (!modified || !uid || loaded?.uid !== uid || this.editing()) return;
    const given = Date.parse(modified);
    const read = Date.parse(loaded.lastModified ?? '');
    if (Number.isNaN(given) || (!Number.isNaN(read) && given <= read)) return;
    this.reading?.unsubscribe();
    const claim = this.claim(uid);
    this.reading = this.detail
      .getFullDocument(uid, { breadcrumb: true })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        // Not once a write or read that started after it has claimed the item: an attachment
        // removal and its read can end first, and this older copy would put the file back.
        next: (doc) => {
          if (this.uid() === uid && this.holds(uid, claim)) this.loaded.set(doc);
        },
        // The copy on screen stays: it was right a moment ago, and the next change reads again.
        error: () => undefined,
      });
  }

  private readContents(uid: string): void {
    if (this.contents()?.uid === uid) return;
    this.data
      .contentsCount(uid)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (count) => {
          if (this.uid() === uid) this.contents.set({ uid, count });
        },
        // No count is shown as "—": the row stays, the panel does not fail for it.
        error: () => undefined,
      });
  }

  private readProcesses(uid: string): void {
    if (this.processReading === uid || this.processRead()?.uid === uid) return;
    this.processReading = uid;
    this.data
      .processes(uid)
      .pipe(
        finalize(() => {
          if (this.processReading === uid) this.processReading = null;
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((list) => {
        if (this.uid() === uid) this.processRead.set({ uid, list });
      });
  }

  private buildForm(draft: DetailsDraft): DetailsForm {
    const form: DetailsForm = new FormGroup({
      title: new FormControl(draft.title, { nonNullable: true, validators: notBlank }),
      dcTitle: new FormControl(draft.title, { nonNullable: true, validators: notBlank }),
      description: new FormControl(draft.description, { nonNullable: true }),
      tags: new FormControl<readonly string[]>(draft.tags, { nonNullable: true }),
      categories: new FormControl<readonly string[] | null>(draft.categories),
      width: new FormControl(draft.width, { nonNullable: true, validators: wholeNumber }),
      height: new FormControl(draft.height, { nonNullable: true, validators: wholeNumber }),
      dateTime: new FormControl(draft.dateTime, { nonNullable: true }),
      language: new FormControl(draft.language, { nonNullable: true }),
      rights: new FormControl(draft.rights, { nonNullable: true }),
      nature: new FormControl<string | null>(draft.nature || null),
      coverage: new FormControl<string | null>(draft.coverage || null),
      expires: new FormControl<Date | null>(draft.expires),
    });
    // Angular writes a field's value to its control only, not to another field on the same
    // control, so General info's Title and Dublin Core's are two controls kept equal (Q11).
    const { title, dcTitle } = form.controls;
    this.mirrors.unsubscribe();
    this.mirrors = new Subscription();
    const mirror = (from: FormControl<string>, to: FormControl<string>): void => {
      this.mirrors.add(
        from.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((value) => {
          if (to.value !== value) to.setValue(value, { emitEvent: false });
        }),
      );
    };
    mirror(title, dcTitle);
    mirror(dcTitle, title);
    return form;
  }

  /**
   * The properties went in and some tags did not: the draft becomes the document as saved (as read
   * after the Save, or as written when that read failed), with only the failed tag changes kept on
   * it, so a second Save sends those and leaves alone a tag someone else changed meanwhile.
   */
  private keepTagDraft(
    saved: NuxeoDocument,
    changes: DetailsChanges,
    failedTags: readonly string[],
  ): void {
    this.editBase.set(saved);
    this.form.set(
      this.buildForm({ ...draftOf(saved), tags: retryTags(saved, changes, failedTags) }),
    );
  }

  /** Nuxeo's messages on the fields they name; what is left, or why, for the line above the sections. */
  private failureMessage(form: DetailsForm, failure: unknown): string {
    const errors = readValidationFailure(
      failure,
      this.translate.instant('details-panel.editing.not-accepted'),
    );
    if (errors) {
      const rest: Record<string, string> = {};
      for (const [xpath, message] of Object.entries(errors)) {
        // Only a field the panel draws: a contributed `documentEdit` form owns Title, Description and
        // Dublin Core (D3), and an error on a hidden control could never be cleared, so every later
        // Save stopped at `form.invalid`. The type's form reports what the panel does not draw.
        const name = FIELD_OF[xpath];
        const control = name && this.drawsField(name) ? form.controls[name] : null;
        if (control) {
          control.setErrors({ server: message });
          control.markAsTouched();
          if (name === 'title') {
            form.controls.dcTitle.setErrors({ server: message });
            form.controls.dcTitle.markAsTouched();
          }
        } else {
          rest[xpath] = message;
        }
      }
      const layout = this.layoutForm();
      const unplaced = layout ? layout.showServerErrors(rest) : Object.values(rest);
      this.sectionState.openAll(this.sections());
      return unplaced.join(' ');
    }
    const forbidden = failure instanceof HttpErrorResponse && failure.status === 403;
    return this.translate.instant(
      forbidden ? 'details-panel.editing.save-forbidden' : 'details-panel.editing.save-failed',
    );
  }

  /** Whether the panel's own form draws `name` in this edit, as `editScope` decides what it sends. */
  private drawsField(name: DetailsFieldName): boolean {
    const scope = this.editScope();
    switch (name) {
      // Title and Description are drawn in General info, which every item has.
      case 'title':
      case 'description':
        return scope.dublinCore;
      // The Dublin Core section is not shown for a folder.
      case 'dcTitle':
      case 'language':
      case 'rights':
      case 'nature':
      case 'coverage':
      case 'expires':
        return scope.dublinCore && this.sections().includes('dublinCore');
      case 'categories':
        return scope.categories;
      case 'width':
      case 'height':
      case 'dateTime':
        return scope.image;
      case 'tags':
        return scope.tags;
    }
  }

  /** Leaves edit mode and drops the draft. */
  private endEdit(): void {
    this.mirrors.unsubscribe();
    this.editBase.set(null);
    this.form.set(null);
    this.saveError.set('');
    this.setEditing(false);
  }

  private showSavedNotice(): void {
    if (this.savedTimer) clearTimeout(this.savedTimer);
    this.savedNotice.set(true);
    this.savedTimer = setTimeout(() => this.hideSavedNotice(), SAVED_NOTICE_MS);
  }

  private hideSavedNotice(): void {
    if (this.savedTimer) clearTimeout(this.savedTimer);
    this.savedTimer = null;
    this.savedNotice.set(false);
  }

  private focusFirst(selector: string): void {
    this.element.nativeElement
      .querySelector<HTMLElement>(`.lib-details-panel__sections :is(${selector})`)
      ?.focus();
  }

  private setEditing(editing: boolean): void {
    this.editing.set(editing);
    this.onEditingChange()?.(editing);
  }

  private focusEdit(): void {
    afterNextRender(
      () =>
        this.element.nativeElement
          .querySelector<HTMLButtonElement>('.lib-details-panel__edit')
          ?.focus(),
      { injector: this.injector },
    );
  }
}
