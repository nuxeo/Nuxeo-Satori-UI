import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { of, finalize, filter, switchMap, map } from 'rxjs';
import { catchError } from 'rxjs/operators';

import {
  AppExtensionsService,
  EXTENSION_SLOTS,
  ExtensionActionRegistry,
  ExtensionOutletComponent,
  ExtensionRuleContextService,
  descriptorLabel,
  headerActionGroups,
  type ExtensionActionDescriptor,
  type ExtensionRuleContext,
} from '@nuxeo/satori-platform/extensions';
import {
  NXS_PRIMITIVE_IDS,
  NXS_TRASH_LIST_ID,
  NxsDocumentToolbarComponent,
  NxsTrashListComponent,
  nxsDocumentName,
  type NxsToolbarAction,
  type NxsTrashListControl,
  type NxsTrashListResults,
} from '@nuxeo/satori-platform/components';
import { SatHeaderBar } from '@hylandsoftware/satori-ui/header-bar';
import {
  ConfirmDialogComponent,
  SAVED_SEARCH_DIALOG_OPTIONS,
  SavedSearchDialogComponent,
  ShareSavedSearchDialogComponent,
  type ConfirmDialogData,
} from '@nuxeo/satori-platform/ui';

import {
  SelectionService,
  TrashService,
  TrashFilterService,
  SearchService,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';

/** The one header action that destroys for good, drawn in the error colour in More actions. */
const DELETE_PERMANENTLY = 'app.headerActions.deletePermanently';

/**
 * The `/trash` route: the page header with the saved-search actions and the selection's actions, and
 * the trash list.
 *
 * The list is rendered through its registered ID, `nxs.components.trashList`, so a customer library
 * can replace it, and the packaged `nxs-trash-list` is the fallback when nothing resolves. It is
 * searched with the filters the trash drawer sets in `TrashFilterService`, and what it shows is
 * mirrored back there for the drawer's result list.
 *
 * With rows checked, or an active row when none is, the header offers the `headerActions` slot after
 * Save as and Save, through the same action bar as Browse (NXSAT-883): Restore, then Delete
 * permanently under More actions. The list's selection is the shared `SelectionService` one; the
 * shell's selection bar is off, the list's keeps only its count and Clear selection, and both actions
 * run through the list's `NxsTrashListControl`, so they behave exactly as its row actions do.
 */
@Component({
  selector: 'lib-trash',
  standalone: true,
  imports: [
    TranslatePipe,
    MatButtonModule,
    MatIconModule,
    MatSnackBarModule,
    MatMenuModule,
    MatDialogModule,
    ExtensionOutletComponent,
    NxsDocumentToolbarComponent,
    NxsTrashListComponent,
    SatHeaderBar,
  ],
  templateUrl: './trash.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './trash.component.scss',
})
export class TrashComponent {
  private readonly translate = inject(TranslateService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly snackBar = inject(MatSnackBar);
  private readonly dialog = inject(MatDialog);
  private readonly trashService = inject(TrashService);
  private readonly searchService = inject(SearchService);
  readonly trashFilterService = inject(TrashFilterService);
  readonly selectionService = inject(SelectionService);
  private readonly extensions = inject(AppExtensionsService);
  private readonly ruleContext = inject(ExtensionRuleContextService);
  private readonly actionRegistry = inject(ExtensionActionRegistry);
  /** Changes with the language, so the header's labels follow it. */
  private readonly currentLang = toSignal(
    this.translate.onLangChange.pipe(map((event) => event.lang)),
    { initialValue: this.translate.getCurrentLang() ?? 'en' },
  );

  protected readonly listId = NXS_TRASH_LIST_ID;
  protected readonly actionBarId = NXS_PRIMITIVE_IDS.actionBar;
  readonly saving = signal(false);
  readonly deletingSavedSearch = signal(false);

  // ── Header actions on the checked rows, or the active row (NXSAT-883) ──

  /** The page of trashed documents the list shows, as its `resultsHandler` last reported it. */
  readonly shownDocuments = signal<readonly NuxeoDocument[]>([]);
  /** The list's active row: clicked or focused while nothing is checked. */
  readonly activeRowId = signal<string | null>(null);
  /** The checked ids, in the shared selection. */
  readonly checkedIds = computed<readonly string[]>(() => [...this.selectionService.selectedIds()]);
  /** The active row's document, while it is on the page. */
  readonly activeEntry = computed(() => {
    const id = this.activeRowId();
    return id ? (this.shownDocuments().find((doc) => doc.uid === id) ?? null) : null;
  });
  /**
   * Every trashed document the list has reported, by id, so a row checked on another page still has
   * its document when the header is built.
   */
  private readonly seenDocuments = signal<ReadonlyMap<string, NuxeoDocument>>(new Map());
  /**
   * The documents the header's actions apply to: the checked ones, or the active row. A checked id
   * the page has never shown (Select all items reads ids from the server) gets a stand-in with the
   * title and type the selection holds: it came from a trash search, so it is trashed.
   */
  readonly targetDocuments = computed<readonly NuxeoDocument[]>(() => {
    const ids = this.checkedIds();
    if (ids.length > 0) {
      const seen = this.seenDocuments();
      const labels = this.selectionService.selectedLabels();
      const types = this.selectionService.selectedTypes();
      return ids.map(
        (id) =>
          seen.get(id) ?? {
            uid: id,
            title: labels.get(id) ?? id,
            type: types.get(id) ?? '',
            path: '',
            lastModified: '',
            properties: {},
            isTrashed: true,
          },
      );
    }
    const active = this.activeEntry();
    return active ? [active] : [];
  });
  /** How many documents the header's actions apply to. */
  readonly targetCount = computed(() => {
    const checked = this.selectionService.selectedCount();
    return checked > 0 ? checked : this.activeEntry() ? 1 : 0;
  });
  /** Whether the header shows the selection's actions at all. */
  readonly hasHeaderTargets = computed(() => this.targetCount() > 0);
  /**
   * The active row's name, which the action bar adds to each header button's accessible name —
   * `Restore “Product imagery”` — as Browse's. Blank while any row is checked (NXSAT-879).
   */
  readonly headerTargetName = computed(() => {
    if (this.selectionService.selectedCount() > 0) return '';
    const active = this.activeEntry();
    return active ? nxsDocumentName(active) : '';
  });

  /**
   * The rule context the header's actions are resolved and run against, as Browse's: one target is
   * the focused document, `selectionCount` counts targets. The targets' documents are published as
   * `selection` too — the trash search returns them in full — so `app.rules.isTrashedSelection` can
   * tell that several targets are all trashed.
   */
  readonly headerActionContext = computed<ExtensionRuleContext>(() => {
    const targets = this.targetDocuments();
    const count = this.targetCount();
    return {
      ...this.ruleContext.context(),
      document: count === 1 ? (targets[0] ?? null) : null,
      selection: targets,
      selectionCount: count,
      flags: {},
    };
  });

  /** The `headerActions` slot, resolved for the targets. Empty with no target. */
  readonly headerActions = computed<readonly ExtensionActionDescriptor[]>(() => {
    if (!this.hasHeaderTargets()) return [];
    return this.extensions.resolve<ExtensionActionDescriptor>(
      EXTENSION_SLOTS.headerActions,
      this.headerActionContext(),
    );
  });

  /** The header's actions as the action bar renders them: labels, enabled rules and groups. */
  readonly headerEntries = computed<readonly NxsToolbarAction[]>(() => {
    this.currentLang();
    const context = this.headerActionContext();
    const actions = this.headerActions();
    const groups = new Map<string, string | undefined>();
    for (const section of [
      actions.filter((action) => !action.overflow),
      actions.filter((action) => action.overflow),
    ]) {
      const assigned = headerActionGroups(section);
      section.forEach((action, index) => groups.set(action.id, assigned[index]));
    }
    return actions.map((action) => {
      const group = groups.get(action.id);
      // The Trash keeps no toggle of its own, so only a descriptor's `pressedRule` makes one.
      const pressed = this.extensions.evaluatePressed(action, context);
      return {
        id: action.id,
        label: descriptorLabel(action, (key) => this.translate.instant(key)),
        icon: action.icon,
        tooltip: action.tooltip ?? null,
        disabled: !this.extensions.evaluateRule(action.enabledRule, context),
        overflow: !!action.overflow,
        ...(group ? { group } : {}),
        ...(pressed === undefined ? {} : { pressed }),
        // UX guide, Components, "Expired Records": Delete permanently's label is in the error colour.
        ...(action.id === DELETE_PERMANENTLY ? { destructive: true } : {}),
      };
    });
  });

  /** The bar's handler, for the action bar rendered by ID, which binds no outputs. */
  readonly headerActionHandler = (entry: NxsToolbarAction): void => this.runHeaderEntry(entry);

  /** The list's control, once it has handed it over: what Restore and Delete permanently run. */
  private listControl: NxsTrashListControl | null = null;

  /**
   * The list's inputs: the drawer's filters, the shared selection and active row, and the callbacks
   * the outlet cannot bind as outputs. The list's selection bar keeps its count and Clear
   * selection, without Restore and Delete permanently: the header has those.
   */
  protected readonly listInputs = computed(() => ({
    filters: this.trashFilterService.filters(),
    openHandler: this.openDocument,
    resultsHandler: this.mirrorResults,
    selectedIds: this.checkedIds(),
    selectionHandler: this.writeSelection,
    activatable: true,
    activeId: this.activeRowId(),
    activeHandler: this.writeActive,
    hideSelectionBar: true,
    controlHandler: this.takeControl,
  }));

  constructor() {
    const registration = this.actionRegistry.registerPackaged({
      'app.headerActions.restore': { execute: () => this.listControl?.restore(this.targetIds()) },
      [DELETE_PERMANENTLY]: {
        execute: () => this.listControl?.purge(this.targetIds()),
      },
    });
    // The page offers the selection's actions itself, so the shell shows no selection bar here.
    this.selectionService.setPageActions(true);
    this.destroyRef.onDestroy(() => {
      registration.unregister();
      this.selectionService.setPageActions(false);
      this.selectionService.setActive(null);
    });
    // The active row is handed to SelectionService, so `targets()` includes it for any handler.
    effect(() => {
      const doc = this.activeEntry();
      untracked(() =>
        this.selectionService.setActive(
          doc ? { id: doc.uid, name: doc.title || doc.uid, preview: null, type: doc.type } : null,
        ),
      );
    });
  }

  /** The descriptor behind the header entry chosen, run against the targets. */
  runHeaderEntry(entry: NxsToolbarAction): void {
    const action = this.headerActions().find((candidate) => candidate.id === entry.id);
    if (action) this.actionRegistry.execute(action, this.headerActionContext());
  }

  /** The targets' ids, as `SelectionService.targets()` gives them. */
  private targetIds(): string[] {
    return this.selectionService.targets().map((target) => target.id);
  }

  /** The list's selection, written to the shared service with each document's title and type. */
  private readonly writeSelection = (ids: readonly string[]): void => {
    const next = new Set(ids);
    const current = this.selectionService.selectedIds();
    for (const id of current) {
      if (!next.has(id)) this.selectionService.toggle(id);
    }
    for (const id of ids) {
      if (current.has(id)) continue;
      const doc = this.seenDocuments().get(id);
      this.selectionService.toggle(id, doc?.title || id, null, doc?.type);
    }
  };

  /** The list's active row changed: a row was clicked or focused, or it ended. */
  private readonly writeActive = (id: string | null): void => {
    this.activeRowId.set(id);
  };

  /** The list hands over its control when it is created, and `null` when it goes. */
  private readonly takeControl = (control: NxsTrashListControl | null): void => {
    this.listControl = control;
  };

  private readonly openDocument = (doc: NuxeoDocument): void => {
    void this.router.navigateByUrl(`/doc/${doc.uid}`);
  };

  /** The drawer's "results" layout lists what the page shows. */
  private readonly mirrorResults = (results: NxsTrashListResults): void => {
    this.trashFilterService.resultsLoading.set(results.loading);
    this.shownDocuments.set(results.documents);
    if (results.documents.length > 0) {
      this.seenDocuments.update((seen) => {
        const next = new Map(seen);
        for (const doc of results.documents) next.set(doc.uid, doc);
        return next;
      });
    }
    if (results.loading) return;
    this.trashFilterService.results.set(
      results.documents.map((d) => ({ uid: d.uid, title: d.title, type: d.type })),
    );
    this.trashFilterService.totalResults.set(results.totalSize);
  };

  saveAsSearch(): void {
    const dialogRef = this.dialog.open(SavedSearchDialogComponent, {
      ...SAVED_SEARCH_DIALOG_OPTIONS,
      data: {
        title: this.translate.instant('ui.saved-search'),
        placeholder: this.translate.instant('saved-search.dialog.name-placeholder'),
      },
    });

    dialogRef
      .afterClosed()
      .pipe(
        filter((name): name is string => !!name?.trim()),
        switchMap((name) => {
          this.saving.set(true);
          return this.trashService.saveSearch(name.trim(), this.buildFilterParams()).pipe(
            finalize(() => this.saving.set(false)),
            catchError(() => {
              this.snackBar.open(
                this.translate.instant('assets.message.failed-to-save-search'),
                this.translate.instant('common.dismiss'),
                { duration: 5000 },
              );
              return of(null);
            }),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((result) => {
        if (!result) return;
        this.trashFilterService.activeSavedFilterUid.set(result.uid);
        this.trashFilterService.activeSavedFilterTitle.set(result.title);
        this.trashFilterService.markSavedSearchDirty();
        this.snackBar.open(
          this.translate.instant('common.search-saved', { name: result.title }),
          this.translate.instant('common.ok'),
          { duration: 3000 },
        );
      });
  }

  saveSearch(): void {
    const uid = this.trashFilterService.activeSavedFilterUid();
    const title = this.trashFilterService.activeSavedFilterTitle();
    if (!uid || !title) return;

    this.saving.set(true);
    this.trashService
      .updateSearch(uid, title, this.buildFilterParams())
      .pipe(
        finalize(() => this.saving.set(false)),
        catchError(() => {
          this.snackBar.open(
            this.translate.instant('assets.message.failed-to-save-search'),
            this.translate.instant('common.dismiss'),
            { duration: 5000 },
          );
          return of(null);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((result) => {
        if (!result) return;
        this.trashFilterService.markSavedSearchDirty();
        this.snackBar.open(
          this.translate.instant('common.search-updated', { name: title }),
          this.translate.instant('common.ok'),
          { duration: 3000 },
        );
      });
  }

  onEditSelectedSavedSearch(): void {
    const uid = this.trashFilterService.activeSavedFilterUid();
    const title = this.trashFilterService.activeSavedFilterTitle();
    if (!uid || !title) return;

    this.dialog
      .open(SavedSearchDialogComponent, {
        ...SAVED_SEARCH_DIALOG_OPTIONS,
        data: {
          title: this.translate.instant('ui.edit-saved-search'),
          placeholder: this.translate.instant('saved-search.dialog.name-placeholder'),
          initialValue: title.trim(),
        },
      })
      .afterClosed()
      .pipe(
        map((newTitle: unknown) => (typeof newTitle === 'string' ? newTitle.trim() : '')),
        filter((trimmedTitle): trimmedTitle is string => !!trimmedTitle),
        switchMap((trimmedTitle) =>
          this.trashService
            .updateSearch(uid, trimmedTitle, this.buildFilterParams())
            .pipe(map(() => trimmedTitle)),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (trimmedTitle) => {
          this.trashFilterService.activeSavedFilterTitle.set(trimmedTitle);
          this.trashFilterService.markSavedSearchDirty();
          this.snackBar.open(
            this.translate.instant('common.search-updated', { name: trimmedTitle }),
            this.translate.instant('common.ok'),
            { duration: 3000 },
          );
        },
        error: () => {
          this.snackBar.open(
            this.translate.instant('assets.message.failed-to-update-search'),
            this.translate.instant('common.dismiss'),
            { duration: 5000 },
          );
        },
      });
  }

  onShareSelectedSavedSearch(): void {
    const id = this.trashFilterService.activeSavedFilterUid()?.trim();
    if (!id) return;

    this.dialog.open(ShareSavedSearchDialogComponent, {
      width: '95vw',
      maxWidth: '1080px',
      data: {
        title:
          this.trashFilterService.activeSavedFilterTitle()?.trim() ||
          this.translate.instant('ui.saved-search'),
        id,
      },
    });
  }

  onDeleteSelectedSavedSearch(): void {
    const uid = this.trashFilterService.activeSavedFilterUid();
    const title = this.trashFilterService.activeSavedFilterTitle();
    if (!uid || !title || this.deletingSavedSearch()) return;

    const dialogRef = this.dialog.open(ConfirmDialogComponent, {
      data: {
        title: this.translate.instant('confirm.delete-saved-search'),
        message: this.translate.instant('confirm.delete-saved-search-named', {
          name: title.trim(),
        }),
        confirmLabel: this.translate.instant('confirm.delete'),
      } as ConfirmDialogData,
    });

    dialogRef
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((confirmed) => {
        if (!confirmed) return;

        this.deletingSavedSearch.set(true);
        this.searchService
          .deleteSavedSearch(uid)
          .pipe(
            takeUntilDestroyed(this.destroyRef),
            finalize(() => this.deletingSavedSearch.set(false)),
          )
          .subscribe({
            next: () => {
              this.trashFilterService.reset();
              this.trashFilterService.markSavedSearchDirty();
              this.snackBar.open(
                this.translate.instant('common.search-deleted', { name: title }),
                this.translate.instant('common.ok'),
                { duration: 3000 },
              );
            },
            error: () => {
              this.snackBar.open(
                this.translate.instant('trash.message.failed-to-delete-search'),
                this.translate.instant('common.dismiss'),
                { duration: 5000 },
              );
            },
          });
      });
  }

  private buildFilterParams(): Record<string, unknown> {
    const f = this.trashFilterService.filters();
    const params: Record<string, unknown> = {};
    if (f.fullText) params['ecm_fulltext'] = f.fullText;
    if (f.path && f.path !== '/') params['ecm_path'] = f.path;
    if (f.author) params['dc_creator'] = f.author;
    if (f.sizeRanges.length > 0) params['common_size'] = f.sizeRanges;
    return params;
  }
}
