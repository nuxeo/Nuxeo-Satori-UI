import { FormsModule, NgModel } from '@angular/forms';
import { NxsDateInputComponent } from '../date-input/date-input.component';
import {
  viewChild,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  LOCALE_ID,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatRadioModule } from '@angular/material/radio';
import { MatSelectModule } from '@angular/material/select';
import { MatTableModule } from '@angular/material/table';
import { MatTooltipModule } from '@angular/material/tooltip';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Observable, Subject, catchError, debounceTime, defer, map, of, switchMap } from 'rxjs';

import {
  formatAceDateRange,
  isPermissionDeniedError,
  permissionRightLabel,
  type NuxeoAce,
  type UserGroupSuggestion,
} from '@nuxeo/satori-platform/nuxeo-client';

import { provideNxsDateAdapter } from '../date-input/locale-date';
import {
  dayToDate,
  inForceManagers,
  instantToDay,
  isInForce,
  offeredPermissions,
  toDay,
  type NxsAceRow,
  type NxsPermissionChange,
  type NxsPermissionRefusal,
  type NxsPermissionsSnapshot,
} from './permissions-model';
import { nxsOfferedRights } from '../permission-dialog-support';
import {
  NxsPermissionDialogComponent,
  type NxsPermissionDialogData,
  type NxsPermissionDialogNoun,
  type NxsPermissionDialogResult,
} from '../permission-dialog/permission-dialog.component';
import { NXS_UNDO_TOAST_DURATION, NxsToastService, provideNxsToast } from '../toast/toast.service';
import { NxsPermissionsService, type NxsSaveOutcome } from './permissions-panel.service';

/** The ID the panel is registered under, so a customer library can re-register a replacement. */
export const NXS_PERMISSIONS_PANEL_ID = 'nxs.components.permissionsPanel';

type LoadError = 'denied' | 'not-found' | 'failed';

let nextId = 0;

/** One row of the local table: an ACE the server holds, or one the user is adding. */
interface LocalItem {
  readonly key: string;
  /** The server's entry, absent for a staged addition. */
  readonly row: NxsAceRow | null;
  readonly principal: string;
  /** The principal's display name, or empty when the server sent none. */
  readonly principalLabel: string;
  readonly permission: string;
  readonly begin: string | null;
  readonly end: string | null;
  readonly state: 'unchanged' | 'changed' | 'removed' | 'added';
  readonly granted: boolean;
  /** Why the entry cannot be edited here, as a catalogue key; `null` when it can. */
  readonly lockedReason: string | null;
  /** Permissions this entry holds that the server's lists do not offer, so its select can show them. */
  readonly extraPermissions: readonly string[];
}

interface EditorState {
  readonly mode: 'add' | 'edit';
  readonly item: LocalItem | null;
}

/**
 * A document's permissions: local and inherited ACEs, blocked inheritance, and each ACE's time
 * frame and status, with add, edit and remove over the server's list for the document type by
 * default. **All permissions**, or `offer` set to `all`, adds Nuxeo's standard permissions and every
 * other permission the server reports to the user.
 *
 * **Every write addresses one ACE.** Changes are staged and applied on Save as one
 * `Document.AddPermission`, `ReplacePermission` or `RemovePermission`-by-id per change, so an
 * entry the user did not touch is never written. Before writing, the ACL is read again and a
 * change that cannot be written faithfully refuses the whole save, naming each entry and why;
 * afterwards it is read once more and any change the server does not show is reported. See
 * `refusalsFor` and `unconfirmedChanges`.
 *
 * **Hiding a control is not a security control.** The panel offers editing when the read says the
 * user holds `WriteSecurity` or `Everything` and the document is not a version, and Nuxeo checks
 * every write regardless.
 *
 * Its chrome is translated through ngx-translate under `satori-components.permissions-panel.*`,
 * and permission names under `permissions.right.*`, both in the application's catalogue.
 * External-user sharing is not shown here; the host owns that flow.
 */
@Component({
  selector: 'nxs-permissions-panel',
  standalone: true,
  templateUrl: './permissions-panel.component.html',
  styleUrl: './permissions-panel.component.scss',
  imports: [
    FormsModule,
    NxsDateInputComponent,
    TranslatePipe,
    MatAutocompleteModule,
    MatButtonModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatRadioModule,
    MatSelectModule,
    MatTableModule,
    MatTooltipModule,
  ],
  providers: [NxsPermissionsService, provideNxsDateAdapter(), provideNxsToast()],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'nxs-permissions-panel',
    '[class.nxs-permissions-panel--screen]': "variant() === 'screen'",
  },
})
export class NxsPermissionsPanelComponent {
  private readonly beginDateControl = viewChild<NgModel>('beginDateControl');
  private readonly endDateControl = viewChild<NgModel>('endDateControl');
  protected datesValid(): boolean {
    return !this.beginDateControl()?.invalid && !this.endDateControl()?.invalid;
  }

  /** The uid of the document whose permissions to show. */
  readonly documentId = input.required<string>();
  /**
   * Called after a write that may have changed the document's ACL, so a host showing other
   * ACL-derived content — the external-user shares this panel leaves to it — can read it again.
   */
  readonly permissionsChanged = input<(() => void) | null>(null);
  /**
   * Called with `true` when a write starts (a save, or blocking or restoring inheritance) and with
   * `false` once it has finished and any `permissionsChanged` has been called, so a host that can
   * close the panel waits for it rather than cutting a batch of writes short.
   */
  readonly busyChanged = input<((busy: boolean) => void) | null>(null);
  /**
   * Which permissions the selects offer. `type`, the default: the type's `userVisiblePermissions`,
   * as Web UI offers them, with All permissions available. `all`: that list, then Nuxeo's standard
   * permissions, then every other permission the server reports, with the All permissions checkbox
   * fixed on. Either way an entry holding a permission outside the list keeps it in its own select,
   * so editing never changes it silently.
   */
  readonly offer = input<'all' | 'type'>('type');
  /**
   * `embedded`, the default, is a panel inside a page's own section: it names itself and the
   * document. `screen` is the panel as a full screen's content, where the screen's header already
   * names both, so the panel draws only its sections, each divided from the next and its tables
   * edge to edge, as the design's Permissions screen has them.
   */
  readonly variant = input<'embedded' | 'screen'>('embedded');
  /** Replaces the sentence about blocking inheritance, for a host that names what it is (a collection). */
  readonly inheritanceNote = input('');
  /**
   * A counter the host raises to ask for the editor to open on a new permission, as its own header's
   * "Add permission" does. Zero asks for nothing, so an unchanged host opens nothing.
   */
  readonly addRequest = input(0);
  /**
   * How Add and Edit open. `inline`, the default, is a form in the section, its change staged until
   * the panel's Save. `dialog` is the design's Add permission and Edit permission dialog: it saves
   * to Nuxeo when its primary button is pressed, and the panel then offers Undo.
   */
  readonly editorMode = input<'inline' | 'dialog'>('inline');
  /** What the document is, for the dialog's sentences. */
  readonly documentNoun = input<NxsPermissionDialogNoun>('collection');
  /**
   * The rights the dialog offers, when they are not the document type's list: a collection offers
   * Read, Edit and Manage everything. Only the dialog reads it.
   */
  readonly dialogRights = input<readonly string[] | null>(null);
  /**
   * The level of the section headings in the page outline. One below the page's own heading: on a
   * full screen whose title is the page's level 1, they are level 2, not 3 (WCAG 1.3.1).
   */
  protected readonly sectionLevel = computed(() => (this.variant() === 'screen' ? 2 : 3));

  private readonly service = inject(NxsPermissionsService);
  private readonly translate = inject(TranslateService);
  private readonly locale = inject(LOCALE_ID);
  private readonly destroyRef = inject(DestroyRef);
  private readonly dialog = inject(MatDialog);
  private readonly toast = inject(NxsToastService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  /** Starts every id the template sets, so two panels on one page never share one. */
  protected readonly idPrefix = `nxs-permissions-${nextId++}`;

  protected readonly localColumns = [
    'principal',
    'permission',
    'timeFrame',
    'grantedBy',
    'actions',
  ];
  protected readonly inheritedColumns = ['principal', 'permission', 'timeFrame', 'grantedBy'];
  protected readonly otherColumns = ['principal', 'permission', 'timeFrame', 'acl'];

  protected readonly snapshot = signal<NxsPermissionsSnapshot | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadError = signal<LoadError | null>(null);
  protected readonly saving = signal(false);
  protected readonly outcome = signal<NxsSaveOutcome | null>(null);
  protected readonly inheritanceBusy = signal(false);
  protected readonly inheritanceError = signal<string | null>(null);

  /** Staged changes: by ACE id for an existing entry, by a generated key for an addition. */
  /**
   * The inherited entries last seen while inheritance was on. Nuxeo lists none once it is blocked,
   * and the design keeps showing what the entries were, dimmed, so the panel remembers them.
   */
  private readonly rememberedInherited = signal<readonly NxsAceRow[]>([]);
  /** What the inherited table lists: the server's entries, or, while blocked, those remembered. */
  protected readonly inheritedRows = computed<readonly NxsAceRow[]>(() => {
    const snapshot = this.snapshot();
    if (!snapshot) return [];
    return snapshot.inheritanceBlocked && snapshot.inherited.length === 0
      ? this.rememberedInherited()
      : snapshot.inherited;
  });

  protected readonly staged = signal<ReadonlyMap<string, NxsPermissionChange>>(new Map());
  private addCounter = 0;
  /** Display names of staged additions, from the search suggestion the user picked. */
  private readonly addedLabels = new Map<string, string>();

  protected readonly editor = signal<EditorState | null>(null);
  /** The last `addRequest` this panel has answered, by opening the editor or by declining. */
  private handledAddRequest = 0;
  protected readonly editorPrincipal = signal<UserGroupSuggestion | null>(null);
  protected readonly editorQuery = signal('');
  protected readonly editorPermission = signal('Read');
  protected readonly editorDated = signal(false);
  /** The time frame's days, at local midnight. */
  protected readonly editorBegin = signal<Date | null>(null);
  protected readonly editorEnd = signal<Date | null>(null);
  protected readonly editorSubmitted = signal(false);
  protected readonly suggestions = signal<UserGroupSuggestion[]>([]);

  private readonly loads = new Subject<string>();
  private readonly searches = new Subject<string>();
  /**
   * Bumped whenever the document changes. A save or inheritance change still in flight finishes on
   * its own document, but its answer is dropped rather than shown on this one.
   */
  private generation = 0;

  protected readonly loadErrorKey = computed(
    () => `satori-components.permissions-panel.load-error.${this.loadError() ?? 'failed'}`,
  );
  protected readonly canManage = computed(() => this.snapshot()?.canManage ?? false);
  /**
   * False while a save or an inheritance change is in flight: a save replaces the staged changes
   * with those it did not send when it answers, so one staged after it started would be lost.
   */
  protected readonly editable = computed(
    () => this.canManage() && !this.saving() && !this.inheritanceBusy(),
  );
  protected readonly trackItem = (_index: number, item: LocalItem) => item.key;
  protected readonly pendingCount = computed(() => this.staged().size);

  /**
   * Whether the All permissions checkbox is ticked: every select offers the whole grantable set, not
   * only the type's list. Off by default, as Web UI offers only its `userVisiblePermissions`.
   */
  protected readonly allPermissions = signal(false);
  /** The whole set is offered when ticked, or when `offer` is `all`. */
  protected readonly offersAll = computed(() => this.offer() === 'all' || this.allPermissions());

  /** The permission groups every select offers, in the server's order. */
  protected readonly permissionGroups = computed(() => {
    const catalogue = this.snapshot()?.catalogue;
    if (!catalogue) return [];
    // With All permissions on, the standard group follows, so the suggestions stay as the server gave
    // them, or the fallback's three rights would be listed twice.
    const groups = [
      {
        label: 'satori-components.permissions-panel.group.suggested',
        permissions: this.offersAll() ? catalogue.suggested : nxsOfferedRights(catalogue.suggested),
      },
    ];
    if (this.offersAll()) {
      groups.push(
        {
          label: 'satori-components.permissions-panel.group.standard',
          permissions: catalogue.standard,
        },
        { label: 'satori-components.permissions-panel.group.other', permissions: catalogue.other },
      );
    }
    return groups.filter((group) => group.permissions.length > 0);
  });

  /**
   * What a select offers without a group of its own. An entry holding a permission outside this
   * set still shows it, as an extra option, so no entry is left with a blank select.
   */
  private readonly offered = computed(() => {
    const catalogue = this.snapshot()?.catalogue;
    if (!catalogue) return new Set<string>();
    return new Set(
      this.offersAll() ? offeredPermissions(catalogue) : nxsOfferedRights(catalogue.suggested),
    );
  });

  protected readonly localItems = computed<LocalItem[]>(() => {
    const snapshot = this.snapshot();
    if (!snapshot) return [];
    const staged = this.staged();
    const extras = (...permissions: (string | undefined)[]) =>
      [...new Set(permissions)].filter((p): p is string => !!p && !this.offered().has(p));
    const items: LocalItem[] = snapshot.local.map((row, index) => {
      const key = row.id || `no-id-${index}`;
      const change = staged.get(key);
      const lockedReason = !row.id ? 'satori-components.permissions-panel.locked.no-id' : null;
      // A staged replacement may name a permission outside the offered set, which needs its option too.
      const replaced = change?.kind === 'replace' ? change.permission : undefined;
      const base = {
        ...this.fromRow(key, row, lockedReason),
        extraPermissions: extras(row.permission, replaced),
      };
      if (change?.kind === 'remove') {
        return { ...base, state: 'removed' };
      }
      if (change?.kind === 'replace') {
        return {
          ...base,
          permission: change.permission,
          begin: change.begin,
          end: change.end,
          state: 'changed',
        };
      }
      return base;
    });
    for (const [key, change] of staged) {
      if (change.kind !== 'add') continue;
      items.push({
        key,
        row: null,
        principal: change.principal,
        principalLabel: this.addedLabels.get(key) ?? '',
        permission: change.permission,
        begin: change.begin,
        end: change.end,
        state: 'added',
        granted: true,
        lockedReason: null,
        extraPermissions: extras(change.permission),
      });
    }
    return items;
  });

  /**
   * Permissions the editor must offer beyond the offered set: the entry's own, and the one the
   * user has picked, which stays selectable if All permissions is unticked under the form.
   */
  protected readonly editorExtraPermissions = computed<readonly string[]>(() => {
    const offered = this.offered();
    // The entry's own grant and its staged one stay offered after All permissions is unticked.
    const item = this.editor()?.item;
    const held = [item?.row?.permission, item?.permission, ...(item?.extraPermissions ?? [])];
    return [...new Set([...held, this.editorPermission()])].filter(
      (p): p is string => !!p && !offered.has(p),
    );
  });

  protected readonly editorInvalidRange = computed(() => {
    const begin = toDay(this.editorBegin());
    const end = toDay(this.editorEnd());
    return this.editorDated() && !!begin && !!end && begin > end;
  });

  constructor() {
    effect(() => {
      const snapshot = this.snapshot();
      if (snapshot && !snapshot.inheritanceBlocked) {
        untracked(() => this.rememberedInherited.set(snapshot.inherited));
      }
    });
    this.loads
      .pipe(
        // `defer`, so even a synchronous throw ends this load rather than the whole stream —
        // after which no later document, reload or retry would ever load again.
        switchMap((uid) =>
          defer(() => this.service.load(uid)).pipe(
            catchError((error: unknown) => {
              this.loadError.set(classifyLoadError(error));
              return of(null);
            }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((snapshot) => {
        if (snapshot) this.snapshot.set(snapshot);
        this.loading.set(false);
      });

    // No `distinctUntilChanged`: the panel outlives a form, so the same term typed into the next
    // Add would be swallowed and its suggestions, cleared when the form opened, never come back.
    this.searches
      .pipe(
        debounceTime(300),
        map((term) => term.trim()),
        switchMap((term) =>
          (term.length >= 1
            ? defer(() => this.service.searchPrincipals(term)).pipe(catchError(() => of([])))
            : of([])
          ).pipe(map((results) => ({ term, results }))),
        ),
        takeUntilDestroyed(),
      )
      // A search can answer after its form closed or its term changed, and must not offer its
      // principals to whatever the editor holds now.
      .subscribe(({ term, results }) => {
        if (this.editor()?.mode === 'add' && this.editorQuery().trim() === term) {
          this.suggestions.set(results);
        }
      });

    // Opens the editor on a request from the host, once per press. A press while the permissions are
    // still loading or a write is in flight waits for the panel to be ready, rather than being lost;
    // one the person cannot act on, or made while an entry is already being typed, is dropped, so it
    // never clears what was entered.
    effect(() => {
      const request = this.addRequest();
      if (request <= this.handledAddRequest) return;
      const loaded = this.snapshot() !== null;
      const open = this.editor() !== null;
      const busy = this.saving() || this.inheritanceBusy();
      // Whether the person may manage at all, apart from a write being in flight, which only waits.
      if (open || (loaded && !this.canManage())) {
        this.handledAddRequest = request;
      } else if (loaded && !busy) {
        this.handledAddRequest = request;
        untracked(() => this.openAdd());
      }
    });

    // Tells the host when a write is in flight. An effect runs after the write's own handler, so
    // `false` arrives after `permissionsChanged`.
    effect(() => {
      const busy = this.saving() || this.inheritanceBusy();
      untracked(() => this.busyChanged()?.(busy));
    });

    // A new document is a new panel: nothing staged, shown or half-edited may carry over.
    effect(() => {
      const uid = this.documentId();
      untracked(() => {
        this.generation += 1;
        this.snapshot.set(null);
        this.rememberedInherited.set([]);
        this.allPermissions.set(false);
        this.clearStaged();
        this.outcome.set(null);
        this.editor.set(null);
        this.saving.set(false);
        this.inheritanceBusy.set(false);
        this.inheritanceError.set(null);
        this.load(uid);
      });
    });
  }

  protected reload(): void {
    this.clearStaged();
    this.outcome.set(null);
    this.editor.set(null);
    this.load(this.documentId());
  }

  // ── Labels ──────────────────────────────────────────────────────────────────────────────────

  protected permissionLabel(permission: string): string {
    return permissionRightLabel(permission, (key) => this.translate.instant(key));
  }

  /** An ACE's time frame, from staged days or the server's instants alike. */
  protected timeFrame(begin: string | null, end: string | null): string {
    return formatAceDateRange(
      instantToDay(begin, 'begin'),
      instantToDay(end, 'end'),
      (key, params) => this.translate.instant(key, params),
      this.locale,
    );
  }

  /** `principal — permission`, for refusal and failure lines. */
  protected entryLabel(principal: string, permission: string): string {
    const who =
      principal || this.translate.instant('satori-components.permissions-panel.unnamed-principal');
    return `${who} — ${this.permissionLabel(permission)} (${permission})`;
  }

  protected serverMessage(error: unknown): string {
    const body = (error as { error?: { message?: unknown } } | null)?.error;
    const message = typeof body?.message === 'string' ? body.message.trim() : '';
    if (message) return message;
    const status = (error as { status?: unknown } | null)?.status;
    return typeof status === 'number' && status > 0
      ? `HTTP ${status}`
      : this.translate.instant('satori-components.permissions-panel.failed.unknown');
  }

  protected isDenied(error: unknown): boolean {
    return isPermissionDeniedError(error);
  }

  // ── Staging ─────────────────────────────────────────────────────────────────────────────────

  protected setPermission(item: LocalItem, permission: string): void {
    if (!this.editable()) return;
    this.outcome.set(null);
    if (item.row) {
      this.stageReplace(item.key, item.row, permission, item.begin, item.end);
    } else {
      this.updateAdd(item.key, { permission });
    }
  }

  protected toggleRemove(item: LocalItem): void {
    if (!this.editable()) return;
    this.outcome.set(null);
    const next = new Map(this.staged());
    if (!item.row || next.get(item.key)?.kind === 'remove') {
      next.delete(item.key);
    } else {
      next.set(item.key, { kind: 'remove', target: item.row });
    }
    this.staged.set(next);
  }

  protected dismissOutcome(): void {
    this.outcome.set(null);
  }

  protected discard(): void {
    this.clearStaged();
    this.outcome.set(null);
    this.editor.set(null);
  }

  // ── Editor ──────────────────────────────────────────────────────────────────────────────────

  protected openAdd(): void {
    if (!this.editable()) return;
    if (this.editorMode() === 'dialog') {
      this.openDialog('add', null);
      return;
    }
    this.outcome.set(null);
    this.editor.set({ mode: 'add', item: null });
    this.editorPrincipal.set(null);
    this.editorQuery.set('');
    this.editorPermission.set(this.snapshot()?.catalogue.suggested[0] ?? 'Read');
    this.editorDated.set(false);
    this.editorBegin.set(null);
    this.editorEnd.set(null);
    this.editorSubmitted.set(false);
    this.suggestions.set([]);
  }

  protected openEdit(item: LocalItem): void {
    if (!this.editable()) return;
    if (this.editorMode() === 'dialog' && item.row) {
      this.openDialog('edit', item.row);
      return;
    }
    this.outcome.set(null);
    this.editor.set({ mode: 'edit', item });
    this.editorPermission.set(item.permission);
    this.editorDated.set(!!item.begin || !!item.end);
    this.editorBegin.set(dateOf(item.begin));
    this.editorEnd.set(dateOf(item.end));
    this.editorSubmitted.set(false);
  }

  protected closeEditor(): void {
    this.editor.set(null);
  }

  protected onPrincipalInput(value: string): void {
    this.editorQuery.set(value);
    this.editorPrincipal.set(null);
    this.searches.next(value);
  }

  protected onPrincipalSelected(suggestion: UserGroupSuggestion): void {
    this.editorPrincipal.set(suggestion);
    this.editorQuery.set(suggestion.displayLabel);
  }

  protected displaySuggestion(suggestion: UserGroupSuggestion | string | null): string {
    if (!suggestion) return '';
    return typeof suggestion === 'string' ? suggestion : suggestion.displayLabel;
  }

  protected applyEditor(): void {
    if (!this.datesValid()) return;
    const editor = this.editor();
    if (!editor || !this.editable()) return;
    this.editorSubmitted.set(true);
    if (this.editorInvalidRange()) return;
    const begin = this.editorDated() ? toDay(this.editorBegin()) : null;
    const end = this.editorDated() ? toDay(this.editorEnd()) : null;
    const permission = this.editorPermission();

    if (editor.mode === 'add') {
      const principal = this.editorPrincipal();
      if (!principal) return;
      const key = `add-${++this.addCounter}`;
      const next = new Map(this.staged());
      next.set(key, { kind: 'add', key, principal: principal.id, permission, begin, end });
      if (principal.displayLabel !== principal.id)
        this.addedLabels.set(key, principal.displayLabel);
      this.staged.set(next);
    } else if (editor.item?.row) {
      this.stageReplace(editor.item.key, editor.item.row, permission, begin, end);
    } else if (editor.item) {
      this.updateAdd(editor.item.key, { permission, begin, end });
    }
    this.editor.set(null);
  }

  // ── Dialog ──────────────────────────────────────────────────────────────────────────────────

  /**
   * Opens the Add or Edit permission dialog. It writes to Nuxeo itself and closes with what it
   * wrote, so the panel only reads the ACL again, says what happened and offers Undo.
   */
  /**
   * The document an asynchronous action belongs to, with a way to ask whether the panel still shows
   * it. A dialog, a snackbar's Undo and a write in flight can all outlive a change of `documentId`
   * on a panel that survives it; each keeps its own document's uid for what it writes, and answers
   * nothing once `live()` is false, so a result is never shown against, or written to, another
   * document's ACL.
   */
  private scope(): { readonly uid: string; readonly live: () => boolean } {
    const uid = this.documentId();
    const generation = this.generation;
    return { uid, live: () => generation === this.generation };
  }

  private openDialog(mode: 'add' | 'edit', row: NxsAceRow | null): void {
    const snapshot = this.snapshot();
    const scope = this.scope();
    const known = new Set((snapshot?.local ?? []).map((entry) => entry.id));
    const base = {
      documentUid: scope.uid,
      noun: this.documentNoun(),
      permissions: this.dialogRights() ?? this.snapshot()?.catalogue.suggested,
    };
    // An edit names its entry, and an add names the people who already hold one, so each is built
    // as the kind it is.
    const data: NxsPermissionDialogData =
      mode === 'edit' && row
        ? { ...base, mode: 'edit', ace: aceOf(row) }
        : {
            ...base,
            mode: 'add',
            // People who already hold a local entry are not offered again; edit that entry instead.
            exclude: (snapshot?.local ?? []).flatMap((entry) => [
              `user:${entry.principal}`,
              `group:${entry.principal}`,
            ]),
          };
    this.dialog
      .open<NxsPermissionDialogComponent, NxsPermissionDialogData, NxsPermissionDialogResult>(
        NxsPermissionDialogComponent,
        {
          data,
          autoFocus: 'first-tabbable',
          width: 'min(480px, calc(100vw - 32px))',
          maxWidth: 'none',
        },
      )
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((result) => {
        // The dialog wrote to its own document; if the panel has moved to another, that result is
        // not this panel's to show, read or undo.
        if (result && scope.live()) this.afterDialog(result, known, scope);
      });
  }

  private afterDialog(
    result: NxsPermissionDialogResult,
    known: ReadonlySet<string>,
    scope: { readonly uid: string; readonly live: () => boolean },
  ): void {
    this.outcome.set(null);
    this.notifyChanged();
    // The panel is not editable until the list has been read again, so a removal or an inheritance
    // change started now cannot be overwritten by this older read when it arrives late.
    this.saving.set(true);
    this.service
      .load(scope.uid)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (fresh) => {
          if (!scope.live()) return;
          this.saving.set(false);
          this.snapshot.set(fresh);
          // An edit the dialog could not read back is shown only if the fresh list holds it.
          const written = this.writtenEntry(result, fresh, known);
          if (result.unverified && !written) {
            this.outcome.set({ kind: 'unverified', count: 1, error: null });
            return;
          }
          this.say(result, fresh, known, scope);
          this.focusEntry(result.principals[0]?.id, written?.id);
        },
        // The write succeeded; only the re-read failed, so say so rather than show a stale list.
        error: () => {
          if (!scope.live()) return;
          this.saving.set(false);
          this.toast.error(
            this.translate.instant('satori-components.permissions-panel.dialog.unread'),
          );
        },
      });
  }

  /** The confirmation under the page, with Undo, as the design's snackbar has it. */
  private say(
    result: NxsPermissionDialogResult,
    fresh: NxsPermissionsSnapshot,
    known: ReadonlySet<string>,
    scope: { readonly uid: string; readonly live: () => boolean },
  ): void {
    const right = this.permissionLabel(result.permission);
    if (result.refused) {
      const partial = this.translate.instant('satori-components.permissions-panel.dialog.partial', {
        right,
        done: result.principals.map((principal) => principal.label).join(', '),
        name: result.refused.label,
        reason: this.serverMessage(result.refused.error),
      });
      this.toast.error(
        result.mailFailureKey
          ? `${partial} ${this.translate.instant(result.mailFailureKey)}`
          : partial,
        { duration: 7000 },
      );
      return;
    }
    const added =
      result.mode === 'add'
        ? result.principals.length === 1
          ? this.translate.instant('satori-components.permissions-panel.dialog.added-one', {
              right,
              name: result.principals[0].label,
            })
          : this.translate.instant('satori-components.permissions-panel.dialog.added-many', {
              right,
              count: result.principals.length,
            })
        : this.translate.instant('satori-components.permissions-panel.dialog.updated', {
            name: result.principals[0]?.label,
          });
    const message = result.mailFailureKey
      ? `${added} ${this.translate.instant(result.mailFailureKey)}`
      : added;
    // An Edit that changed nothing has nothing to undo: putting the entry back would write it as it is.
    const before = result.before;
    const unchangedEdit =
      result.mode === 'edit' &&
      !!before &&
      result.permission === before.permission &&
      windowDay(result.begin, 'begin') === windowDay(before.begin, 'begin') &&
      windowDay(result.end, 'end') === windowDay(before.end, 'end');
    this.toast.show(message, {
      dismissible: false,
      duration: NXS_UNDO_TOAST_DURATION,
      ...(unchangedEdit
        ? {}
        : {
            action: {
              label: this.translate.instant('satori-components.permissions-panel.undo'),
              run: () => this.undo(result, fresh, known, scope),
            },
          }),
    });
  }

  /** Puts the ACL back as it was before the dialog: removes what it added, or restores the entry. */
  private undo(
    result: NxsPermissionDialogResult,
    fresh: NxsPermissionsSnapshot,
    known: ReadonlySet<string>,
    scope: { readonly uid: string; readonly live: () => boolean },
  ): void {
    const failed = () =>
      this.toast.error(
        this.translate.instant('satori-components.permissions-panel.dialog.undo-failed'),
      );
    // An Undo for a document the panel no longer shows must not write to it, or to the new one.
    if (!scope.live() || this.saving() || this.inheritanceBusy()) {
      failed();
      return;
    }
    const names = new Set(result.principals.map((principal) => principal.id));
    // What the dialog wrote is the right, to these people, over this time frame: another manager's
    // entry for the same person and right over another window is not this Undo's to remove.
    const written = fresh.local.filter(
      (entry) =>
        names.has(entry.principal) &&
        entry.granted &&
        entry.permission === result.permission &&
        sameBegin(entry.begin, result.begin) &&
        sameEnd(entry.end, result.end),
    );
    const changes: NxsPermissionChange[] = [];
    // The ids carry who wrote them, and the dialog does not report which entries it wrote. So when
    // more than one entry could be this dialog's (another manager granted the same person the same
    // right over the same time meanwhile), which one is ours cannot be told, and nothing is removed.
    const candidates = (
      mode: 'add' | 'edit',
      before: NxsPermissionDialogResult['before'],
    ): typeof written =>
      written.filter(
        (entry) => !known.has(entry.id) || (mode === 'edit' && entry.id === before?.id),
      );
    const ambiguous = (entries: typeof written): boolean =>
      new Set(entries.map((entry) => entry.principal)).size !== entries.length;
    if (result.mode === 'add') {
      const added = candidates('add', undefined);
      if (ambiguous(added)) {
        failed();
        return;
      }
      for (const target of added) {
        changes.push({ kind: 'remove', target });
      }
    } else if (result.before) {
      const before = result.before;
      const options = candidates('edit', before);
      if (options.length > 1) {
        failed();
        return;
      }
      const target = options[0];
      if (target) {
        changes.push({
          kind: 'replace',
          target,
          permission: before.permission,
          begin: instantToDay(before.begin, 'begin'),
          end: instantToDay(before.end, 'end'),
          // The instants Nuxeo held, not the days they fall on here.
          exactBegin: before.begin,
          exactEnd: before.end,
        });
      }
    }
    if (changes.length === 0) {
      failed();
      return;
    }
    this.saving.set(true);
    // The list is read again and the last-manager rule applied to it first: another session may have
    // removed the other manager since, and putting things back must not leave nobody in charge.
    this.service
      .load(scope.uid)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (current) => {
          if (!scope.live()) return;
          if (leavesNoManager(current, changes)) {
            this.saving.set(false);
            this.snapshot.set(current);
            this.toast.show(
              this.translate.instant('satori-components.permissions-panel.dialog.last-manager'),
              { dismissible: false, duration: NXS_UNDO_TOAST_DURATION },
            );
            return;
          }
          this.performUndo(changes, scope, failed);
        },
        error: () => {
          if (scope.live()) this.saving.set(false);
          failed();
        },
      });
  }

  private performUndo(
    changes: readonly NxsPermissionChange[],
    scope: { readonly uid: string; readonly live: () => boolean },
    failed: () => void,
  ): void {
    this.service
      .save(scope.uid, changes)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (outcome) => {
          if (!scope.live()) return;
          if (outcome.kind === 'saved') {
            this.saving.set(false);
            this.snapshot.set(outcome.snapshot);
            this.notifyChanged();
          } else {
            // The panel stays busy until the recovery has finished.
            this.reconcileAfterUndo(outcome, scope);
            failed();
          }
        },
        error: () => {
          this.reconcileAfterUndo(null, scope);
          failed();
        },
      });
  }

  /** Moves focus to the Edit button of the person just added or changed, as the design does. */
  private focusEntry(principal: string | undefined, entryId?: string): void {
    if (!principal) return;
    setTimeout(() => {
      const buttons = [
        ...this.host.nativeElement.querySelectorAll<HTMLElement>('[data-edit-principal]'),
      ].filter((button) => button.dataset['editPrincipal'] === principal);
      // A person can hold several entries: the one just written, not their first.
      (
        buttons.find((button) => entryId && button.dataset['aceId'] === entryId) ?? buttons[0]
      )?.focus();
    });
  }

  /** The entry a dialog result wrote, as the fresh list holds it: for an add, a new one. */
  private writtenEntry(
    result: NxsPermissionDialogResult,
    fresh: NxsPermissionsSnapshot,
    known: ReadonlySet<string>,
  ): NxsAceRow | undefined {
    const names = new Set(result.principals.map((principal) => principal.id));
    return fresh.local.find(
      (entry) =>
        entry.granted &&
        names.has(entry.principal) &&
        entry.permission === result.permission &&
        sameBegin(entry.begin, result.begin) &&
        sameEnd(entry.end, result.end) &&
        (result.mode === 'edit' || !known.has(entry.id)),
    );
  }

  // ── Writes ──────────────────────────────────────────────────────────────────────────────────

  protected save(): void {
    if (!this.datesValid()) return;
    const entries = [...this.staged().entries()];
    const changes = entries.map(([, change]) => change);
    if (changes.length === 0 || this.saving()) return;
    this.saving.set(true);
    this.outcome.set(null);
    this.editor.set(null);
    const generation = this.generation;
    this.service
      .save(this.documentId(), changes)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (outcome) => {
          if (generation !== this.generation) return;
          this.saving.set(false);
          this.outcome.set(outcome);
          // Neither wrote anything, so the user's staged changes stay for them to adjust.
          if (outcome.kind === 'refused' || outcome.kind === 'unread') return;
          if (outcome.kind !== 'unverified' && outcome.snapshot)
            this.snapshot.set(outcome.snapshot);
          // Writes stop at the refused change, so it and every change after it were never sent.
          if (outcome.kind === 'failed') {
            this.keepStaged(entries.slice(changes.indexOf(outcome.change)));
            if (outcome.applied + outcome.unconfirmed.length > 0) this.notifyChanged();
          } else {
            this.clearStaged();
            this.notifyChanged();
          }
        },
        error: (error: unknown) => {
          if (generation !== this.generation) return;
          // Every failure the service expects is an outcome. Anything else may have struck
          // mid-batch, so what the server holds is unknown.
          this.saving.set(false);
          this.outcome.set({ kind: 'unverified', count: changes.length, error });
          this.clearStaged();
          this.notifyChanged();
        },
      });
  }

  protected toggleInheritance(): void {
    const snapshot = this.snapshot();
    if (snapshot) this.setInheritance(!snapshot.inheritanceBlocked, true);
  }

  /**
   * Blocks or allows inheritance. In dialog mode, as in the design, a snackbar says which it did
   * and offers Undo, and focus stays on the button; the table of inherited entries stays, dimmed.
   */
  private setInheritance(
    block: boolean,
    offerUndo: boolean,
    undoBlockGrants: ReadonlySet<string> = new Set(),
  ): void {
    const snapshot = this.snapshot();
    if (!snapshot || this.inheritanceBusy() || this.saving() || this.pendingCount() > 0) return;
    this.inheritanceBusy.set(true);
    this.inheritanceError.set(null);
    this.outcome.set(null);
    const scope = this.scope();
    // Which entries a block creates is told by reading the list just before it, not by what the
    // panel last showed, which another session may have changed since.
    const baseline$: Observable<ReadonlySet<string> | null> =
      block && this.editorMode() === 'dialog'
        ? this.service.load(scope.uid).pipe(
            map(
              (before): ReadonlySet<string> | null =>
                new Set(before.local.map((entry) => entry.id)),
            ),
            catchError(() => of(null)),
          )
        : of(null);
    baseline$
      .pipe(
        switchMap((baseline) => {
          // Undoing an Allow blocks again, and what that adds can only be taken back if the list
          // before it is known: without it nothing is written.
          if (block && !offerUndo && this.editorMode() === 'dialog' && baseline === null) {
            return of({ updated: null, baseline, refused: true });
          }
          return this.service
            .setInheritanceBlocked(scope.uid, block)
            .pipe(map((updated) => ({ updated, baseline, refused: false })));
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: ({ updated, baseline, refused }) => {
          if (!scope.live()) return;
          if (refused) {
            this.inheritanceBusy.set(false);
            this.undoFailed();
            return;
          }
          if (updated) {
            this.inheritanceBusy.set(false);
            this.snapshot.set(updated);
          } else {
            // The change was written but its re-read failed: the panel stays busy until the list
            // has been read again, so a change started meanwhile is not overwritten by that read.
            this.service
              .load(scope.uid)
              .pipe(takeUntilDestroyed(this.destroyRef))
              .subscribe({
                next: (fresh) => {
                  if (!scope.live()) return;
                  this.inheritanceBusy.set(false);
                  this.snapshot.set(fresh);
                  // An Undo that re-blocked still has the block's own entries to take back, found
                  // now that the list has been read.
                  const found =
                    block && !offerUndo && baseline ? blockCreatedGrants(fresh, baseline) : null;
                  if (found && found.size > 0) this.removeBlockGrants(found, scope, true);
                  // Cleanup waits for this read, so its result is never overwritten by it.
                  if (!block && undoBlockGrants.size > 0 && this.editorMode() === 'dialog') {
                    this.removeBlockGrants(undoBlockGrants, scope);
                  }
                },
                error: () => {
                  if (!scope.live()) return;
                  this.inheritanceBusy.set(false);
                  // The entries could not be found, so they stay: say so.
                  if (block && !offerUndo) this.undoPartial(true);
                  // A change the panel announced, whose result it cannot read back: say so, with
                  // the reload the alert offers, rather than leave the old list as if current.
                  if (offerUndo) this.outcome.set({ kind: 'unverified', count: 1, error: null });
                  if (!block && undoBlockGrants.size > 0 && this.editorMode() === 'dialog') {
                    this.removeBlockGrants(undoBlockGrants, scope);
                  }
                },
              });
          }
          this.notifyChanged();
          if (this.editorMode() !== 'dialog') return;
          // Blocking adds Manage everything for the person who did it and for the administrators,
          // as local entries. Allowing again only lifts the block, so undoing a block also takes
          // back those entries. They are the new ones written by whoever wrote the block marker,
          // and never one that was there before or that someone else added meanwhile.
          const created =
            block && updated && baseline ? blockCreatedGrants(updated, baseline) : null;
          if (!block && updated && undoBlockGrants.size > 0) {
            this.removeBlockGrants(undoBlockGrants, scope);
          }
          // Undoing an Allow blocks again, and a block adds Manage everything for the user and the
          // administrators. The original ACL did not have them, so they are taken back too.
          if (block && !offerUndo && created && created.size > 0) {
            this.removeBlockGrants(created, scope, true);
          }
          setTimeout(() =>
            this.host.nativeElement
              .querySelector<HTMLElement>('[data-inheritance-toggle]')
              ?.focus(),
          );
          if (!offerUndo) return;
          const message = block
            ? this.translate.instant(
                'satori-components.permissions-panel.dialog.inheritance-blocked',
                { name: snapshot.title },
              )
            : this.translate.instant(
                'satori-components.permissions-panel.dialog.inheritance-allowed',
                { name: snapshot.title },
              );
          // A block whose own entries cannot be identified cannot be undone cleanly, so it offers no Undo.
          const undoable = !block || created !== null;
          this.toast.show(message, {
            dismissible: false,
            duration: NXS_UNDO_TOAST_DURATION,
            ...(undoable
              ? {
                  action: {
                    label: this.translate.instant('satori-components.permissions-panel.undo'),
                    run: () => {
                      // Undo belongs to the document it was offered for.
                      if (scope.live() && !this.saving() && !this.inheritanceBusy()) {
                        this.setInheritance(!block, false, created ?? new Set());
                      } else {
                        this.undoFailed();
                      }
                    },
                  },
                }
              : {}),
          });
        },
        error: (error: unknown) => {
          if (!scope.live()) return;
          this.inheritanceBusy.set(false);
          this.inheritanceError.set(this.serverMessage(error));
        },
      });
  }

  /**
   * An Undo that did not finish may still have changed the ACL: a batch can stop after its first
   * removal, or its writes can be answered and the re-read lost. What is known is shown, the host
   * is told, and where nothing is known the list is read again. Nothing is done after a refusal
   * or an unreadable list, since nothing was written.
   */
  private reconcileAfterUndo(
    outcome: NxsSaveOutcome | null,
    scope: { readonly uid: string; readonly live: () => boolean },
  ): void {
    if (!scope.live()) return;
    // Nothing was written after a refusal or an unreadable list: only the busy flag to clear.
    if (outcome && (outcome.kind === 'refused' || outcome.kind === 'unread')) {
      this.saving.set(false);
      return;
    }
    const known =
      outcome && (outcome.kind === 'failed' || outcome.kind === 'unconfirmed')
        ? outcome.snapshot
        : null;
    this.notifyChanged();
    if (known) {
      this.snapshot.set(known);
      this.saving.set(false);
      return;
    }
    // Nothing is known, so the list is read again, and the panel stays busy until that read ends:
    // a removal or inheritance change started meanwhile could otherwise be overwritten by it.
    this.service
      .load(scope.uid)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (fresh) => {
          if (!scope.live()) return;
          this.saving.set(false);
          this.snapshot.set(fresh);
        },
        error: (error: unknown) => {
          if (!scope.live()) return;
          this.saving.set(false);
          // Written, but neither read could confirm it: say so, with the reload the alert offers,
          // rather than leave the list from before the Undo standing as current.
          this.outcome.set({ kind: 'unverified', count: 1, error });
        },
      });
  }

  /** Takes back the entries a block created, once inheritance is allowed again and so supplies managers. */
  private removeBlockGrants(
    ids: ReadonlySet<string>,
    scope: { readonly uid: string; readonly live: () => boolean },
    blocked = false,
  ): void {
    this.saving.set(true);
    this.service
      .load(scope.uid)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (fresh) => {
          if (!scope.live()) return;
          const targets = fresh.local.filter((entry) => ids.has(entry.id));
          const changes: NxsPermissionChange[] = targets.map((target) => ({
            kind: 'remove',
            target,
          }));
          if (changes.length === 0) {
            this.saving.set(false);
            this.snapshot.set(fresh);
            return;
          }
          if (leavesNoManager(fresh, changes)) {
            this.saving.set(false);
            this.snapshot.set(fresh);
            this.undoPartial(blocked);
            return;
          }
          this.service
            .save(scope.uid, changes)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
              next: (outcome) => {
                if (!scope.live()) return;
                if (outcome.kind === 'saved') {
                  this.saving.set(false);
                  this.snapshot.set(outcome.snapshot);
                  this.notifyChanged();
                } else {
                  this.reconcileAfterUndo(outcome, scope);
                  this.undoPartial(blocked);
                }
              },
              error: () => {
                this.reconcileAfterUndo(null, scope);
                this.undoPartial(blocked);
              },
            });
        },
        error: () => {
          if (!scope.live()) return;
          this.saving.set(false);
          this.undoPartial(blocked);
        },
      });
  }

  /** The entries the block added could not be taken back; `blocked` says inheritance is blocked, not allowed. */
  private undoPartial(blocked: boolean): void {
    this.toast.error(
      blocked
        ? this.translate.instant('satori-components.permissions-panel.dialog.undo-partial-blocked')
        : this.translate.instant('satori-components.permissions-panel.dialog.undo-partial'),
    );
  }

  private undoFailed(): void {
    this.toast.error(
      this.translate.instant('satori-components.permissions-panel.dialog.undo-failed'),
    );
  }

  /** The trash button: staged for the panel's Save, or, in dialog mode, done at once with Undo. */
  protected remove(item: LocalItem): void {
    if (this.editorMode() === 'dialog') this.removeNow(item);
    else this.toggleRemove(item);
  }

  private removeNow(item: LocalItem): void {
    const row = item.row;
    const snapshot = this.snapshot();
    if (!row || !snapshot || !this.editable()) return;
    // The last Manage everything cannot go, or nobody could change the permissions again. Only an
    // entry that is itself in force counts, and only those in force are counted: a denial, or a
    // grant that has not started or has ended, protects nobody.
    if (isInForce(row) && row.permission === 'Everything' && inForceManagers(snapshot) <= 1) {
      this.toast.show(
        this.translate.instant('satori-components.permissions-panel.dialog.last-manager'),
        { dismissible: false, duration: NXS_UNDO_TOAST_DURATION },
      );
      return;
    }
    const index = snapshot.local.findIndex((entry) => entry.id === row.id);
    this.saving.set(true);
    this.outcome.set(null);
    const scope = this.scope();
    // The check above used what the panel last read; another session may have removed one of two
    // managers since. The list is read again, and the same rule applied to it, before anything is sent.
    this.service
      .load(scope.uid)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (fresh) => {
          if (!scope.live()) return;
          // The entry as it is now: a pending grant may have started since the panel read it.
          const current = fresh.local.find((entry) => entry.id === row.id) ?? row;
          if (
            isInForce(current) &&
            current.permission === 'Everything' &&
            inForceManagers(fresh) <= 1
          ) {
            this.saving.set(false);
            this.snapshot.set(fresh);
            this.toast.show(
              this.translate.instant('satori-components.permissions-panel.dialog.last-manager'),
              { dismissible: false, duration: NXS_UNDO_TOAST_DURATION },
            );
            return;
          }
          this.performRemoval(row, index, scope);
        },
        error: (error: unknown) => {
          if (!scope.live()) return;
          this.saving.set(false);
          this.outcome.set({ kind: 'unread', error });
        },
      });
  }

  private performRemoval(
    row: NxsAceRow,
    index: number,
    scope: { readonly uid: string; readonly live: () => boolean },
  ): void {
    this.service
      .save(scope.uid, [{ kind: 'remove', target: row }])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (outcome) => {
          if (!scope.live()) return;
          this.saving.set(false);
          if (outcome.kind === 'saved') {
            this.snapshot.set(outcome.snapshot);
            this.notifyChanged();
            const message = this.translate.instant(
              'satori-components.permissions-panel.dialog.removed',
              {
                right: this.permissionLabel(row.permission),
                name: row.principalLabel || row.principal,
              },
            );
            // A removed denial cannot be put back: adding it again would grant the right, not deny
            // it, so no Undo is offered for one.
            this.toast.show(message, {
              dismissible: false,
              duration: NXS_UNDO_TOAST_DURATION,
              ...(row.granted
                ? {
                    action: {
                      label: this.translate.instant('satori-components.permissions-panel.undo'),
                      run: () => this.restore(row, scope),
                    },
                  }
                : {}),
            });
            this.focusAfterRemove(index);
            return;
          }
          // Refused, unread, failed: the panel's own alert says why, as for any other write.
          this.outcome.set(outcome);
          if (outcome.kind === 'unread') return;
          if (outcome.kind !== 'unverified' && outcome.snapshot)
            this.snapshot.set(outcome.snapshot);
          if (outcome.kind !== 'refused') this.notifyChanged();
        },
        error: (error: unknown) => {
          if (!scope.live()) return;
          this.saving.set(false);
          this.outcome.set({ kind: 'unverified', count: 1, error });
          this.notifyChanged();
        },
      });
  }

  /** Undo of a removal: writes the entry back as it was, instants and all. */
  private restore(
    row: NxsAceRow,
    scope: { readonly uid: string; readonly live: () => boolean },
  ): void {
    if (!scope.live() || this.saving() || this.inheritanceBusy()) {
      this.undoFailed();
      return;
    }
    this.saving.set(true);
    this.service
      .save(scope.uid, [
        {
          kind: 'add',
          key: `restore-${++this.addCounter}`,
          principal: row.principal,
          permission: row.permission,
          begin: instantToDay(row.begin, 'begin'),
          end: instantToDay(row.end, 'end'),
          exactBegin: row.begin,
          exactEnd: row.end,
        },
      ])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (outcome) => {
          if (!scope.live()) return;
          if (outcome.kind === 'saved') {
            this.saving.set(false);
            this.snapshot.set(outcome.snapshot);
            this.notifyChanged();
          } else {
            this.reconcileAfterUndo(outcome, scope);
            this.undoFailed();
          }
        },
        error: () => {
          this.reconcileAfterUndo(null, scope);
          this.undoFailed();
        },
      });
  }

  /** After a removal, focus goes to the Edit button that took its place, or to Add. */
  private focusAfterRemove(index: number): void {
    setTimeout(() => {
      const edits = [
        ...this.host.nativeElement.querySelectorAll<HTMLElement>('[data-edit-principal]'),
      ];
      (
        edits[Math.min(index, edits.length - 1)] ??
        this.host.nativeElement.querySelector<HTMLElement>('[data-add-permission]')
      )?.focus();
    });
  }

  protected refusalReasonKey(refusal: NxsPermissionRefusal): string {
    return `satori-components.permissions-panel.refusal.${refusal.reason}`;
  }

  protected failedEntry(outcome: Extract<NxsSaveOutcome, { kind: 'failed' }>): string {
    const change = outcome.change;
    return change.kind === 'add'
      ? this.entryLabel(change.principal, change.permission)
      : this.entryLabel(
          change.target.principal,
          change.kind === 'remove' ? change.target.permission : change.permission,
        );
  }

  // ── Internals ───────────────────────────────────────────────────────────────────────────────

  private clearStaged(): void {
    this.staged.set(new Map());
    this.addedLabels.clear();
  }

  private notifyChanged(): void {
    this.permissionsChanged()?.();
  }

  private keepStaged(entries: readonly (readonly [string, NxsPermissionChange])[]): void {
    const kept = new Map(entries);
    for (const key of [...this.addedLabels.keys()]) {
      if (!kept.has(key)) this.addedLabels.delete(key);
    }
    this.staged.set(kept);
  }

  private load(uid: string): void {
    this.loading.set(true);
    this.loadError.set(null);
    this.loads.next(uid);
  }

  private fromRow(
    key: string,
    row: NxsAceRow,
    lockedReason: string | null,
  ): Omit<LocalItem, 'extraPermissions'> {
    return {
      key,
      row,
      principal: row.principal,
      principalLabel: row.principalLabel,
      permission: row.permission,
      begin: instantToDay(row.begin, 'begin'),
      end: instantToDay(row.end, 'end'),
      state: 'unchanged',
      granted: row.granted,
      lockedReason:
        lockedReason ?? (row.granted ? null : 'satori-components.permissions-panel.locked.deny'),
    };
  }

  /** Stages a replacement, or drops it when it would write the entry back unchanged. */
  private stageReplace(
    key: string,
    row: NxsAceRow,
    permission: string,
    begin: string | null,
    end: string | null,
  ): void {
    const next = new Map(this.staged());
    const unchanged =
      permission === row.permission &&
      begin === instantToDay(row.begin, 'begin') &&
      end === instantToDay(row.end, 'end');
    if (unchanged) next.delete(key);
    else next.set(key, { kind: 'replace', target: row, permission, begin, end });
    this.staged.set(next);
  }

  private updateAdd(
    key: string,
    patch: Partial<Pick<NxsPermissionChange & { kind: 'add' }, 'permission' | 'begin' | 'end'>>,
  ): void {
    const change = this.staged().get(key);
    if (change?.kind !== 'add') return;
    const next = new Map(this.staged());
    next.set(key, { ...change, ...patch });
    this.staged.set(next);
  }
}

/** An entry as the `acls` enricher returns it, for the dialog that edits it. */
function aceOf(row: NxsAceRow): NuxeoAce {
  return {
    id: row.id,
    username: row.principal,
    ...(row.principalLabel ? { usernameLabel: row.principalLabel } : {}),
    externalUser: false,
    permission: row.permission,
    granted: row.granted,
    creator: row.creator,
    begin: row.begin,
    end: row.end,
    status: row.status ?? 'effective',
  };
}

/**
 * A time frame's day for comparing windows: a day as it is, an instant as the day the table shows.
 * A dialog reports the value it wrote, which is either; a row from the server holds instants.
 */
/**
 * Whether an entry's end is the end that was written. An end written as an instant is matched to
 * the second, since two ends on the same day are different grants; a day, to the day.
 */
function sameEnd(rowEnd: string | null, written: string | null): boolean {
  if (written && written.includes('T') && rowEnd) return Date.parse(rowEnd) === Date.parse(written);
  return windowDay(rowEnd, 'end') === windowDay(written, 'end');
}

/** Whether an entry's start is the start that was written: an instant to the second, a day to the day. */
function sameBegin(rowBegin: string | null, written: string | null): boolean {
  if (written && written.includes('T') && rowBegin) {
    return Date.parse(rowBegin) === Date.parse(written);
  }
  return windowDay(rowBegin, 'begin') === windowDay(written, 'begin');
}

function windowDay(value: string | null, field: 'begin' | 'end'): string | null {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : instantToDay(value, field);
}

/**
 * Whether making `changes` would leave nobody in force with Manage everything: it counts the
 * entries a removal takes away, and those a replacement turns into something else.
 */
function leavesNoManager(
  fresh: NxsPermissionsSnapshot,
  changes: readonly NxsPermissionChange[],
): boolean {
  const going = new Set(
    changes
      .filter(
        (change) =>
          change.kind === 'remove' ||
          (change.kind === 'replace' &&
            (change.permission !== 'Everything' || !windowInForce(change))),
      )
      .map((change) => (change.kind === 'add' ? '' : change.target.id)),
  );
  const lost = fresh.local.filter(
    (entry) => going.has(entry.id) && entry.permission === 'Everything' && isInForce(entry),
  ).length;
  return lost > 0 && inForceManagers(fresh) - lost <= 0;
}

/** Whether the time frame a replacement writes is in force now: started, and not yet ended. */
function windowInForce(change: Extract<NxsPermissionChange, { kind: 'replace' }>): boolean {
  const begin = change.exactBegin !== undefined ? change.exactBegin : change.begin;
  const end = change.exactEnd !== undefined ? change.exactEnd : change.end;
  const now = Date.now();
  const at = (value: string, endOfDay: boolean): number => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return Date.parse(value);
    const [year, month, day] = value.split('-').map(Number);
    return endOfDay
      ? new Date(year, month - 1, day, 23, 59, 59).getTime()
      : new Date(year, month - 1, day).getTime();
  };
  return !(begin && at(begin, false) > now) && !(end && at(end, true) < now);
}

/**
 * The entries a block created: the new ones in force that grant Manage everything, against the
 * list read just before blocking, and that a block is what writes. Nuxeo's block adds the user who
 * pressed it, as an entry they wrote themselves (its author is its person), and the administrators
 * group, which has no author. Anyone else's grant has an author who is not the person granted, so
 * a manager another session added meanwhile is never taken for the block's own.
 */
function blockCreatedGrants(
  after: NxsPermissionsSnapshot,
  before: ReadonlySet<string>,
): ReadonlySet<string> | null {
  if (!after.inheritanceBlocked) return null;
  return new Set(
    after.local
      .filter(
        (entry) =>
          !before.has(entry.id) &&
          entry.permission === 'Everything' &&
          isInForce(entry) &&
          !entry.begin &&
          !entry.end &&
          (entry.principal === ADMINISTRATORS_GROUP ||
            (entry.creator !== null && entry.creator === entry.principal)),
      )
      .map((entry) => entry.id),
  );
}

/** The group Nuxeo's block makes a manager. */
const ADMINISTRATORS_GROUP = 'administrators';

function dateOf(day: string | null): Date | null {
  return day ? dayToDate(`${day}T00:00:00.000Z`, 'begin') : null;
}

function classifyLoadError(error: unknown): LoadError {
  if (isPermissionDeniedError(error)) return 'denied';
  return (error as { status?: unknown } | null)?.status === 404 ? 'not-found' : 'failed';
}
