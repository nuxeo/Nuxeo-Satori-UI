import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { catchError, map, of, type Observable } from 'rxjs';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatRadioModule } from '@angular/material/radio';
import { MatSelectModule } from '@angular/material/select';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  DocumentDetailService,
  isMailSendError,
  permissionCreateMailFailureMessage,
  permissionRightLabel,
  permissionUpdateMailFailureMessage,
  type NuxeoAce,
} from '@nuxeo/satori-platform/nuxeo-client';

import { NxsDateInputComponent } from '../date-input/date-input.component';
import { provideNxsDateAdapter } from '../date-input/locale-date';
import { failureKey, nxsOfferedRights, principalLabel } from '../permission-dialog-support';
import {
  beginToWrite,
  dayToDate,
  endToWrite,
  instantToDay,
  leavesNoManager,
  readSnapshot,
  toDay,
  unconfirmedChanges,
  type NxsAceRow,
  type NxsPermissionChange,
} from '../permissions-panel/permissions-model';
import { NxsSpinnerComponent } from '../spinner/spinner.component';
import {
  NxsUserGroupPickerComponent,
  type NxsPrincipal,
} from '../user-group-picker/user-group-picker.component';

/** What a permission is on, for the sentences in the dialog. */
export type NxsPermissionDialogNoun = 'collection' | 'file' | 'folder';

/** What both kinds of opening need from the page that opens the dialog. */
interface NxsPermissionDialogBase {
  /** The document the entry is, or will be, on. */
  readonly documentUid: string;
  /** What the document is, for "Choose who can open this collection…". Defaults to `collection`. */
  readonly noun?: NxsPermissionDialogNoun;
  /**
   * The rights the dialog offers: the document type's `userVisiblePermissions`. Nuxeo's default
   * three (Read, ReadWrite, Everything) when absent. In `edit`, the entry's own right is added.
   */
  readonly permissions?: readonly string[] | null;
}

/** `add` chooses people and grants them a right. */
export interface NxsPermissionDialogAddData extends NxsPermissionDialogBase {
  readonly mode: 'add';
  /** Principals, by `prefixedId`, that already hold a local entry, so they are not offered. */
  readonly exclude?: readonly string[];
  readonly ace?: undefined;
}

/** `edit` changes one entry, its person locked, so the entry is required. */
export interface NxsPermissionDialogEditData extends NxsPermissionDialogBase {
  readonly mode: 'edit';
  /** The entry to change, as the `acls` enricher returned it. */
  readonly ace: NuxeoAce;
  readonly exclude?: undefined;
}

/** What the dialog needs from the page that opens it. */
export type NxsPermissionDialogData = NxsPermissionDialogAddData | NxsPermissionDialogEditData;

/** What the dialog closes with after Nuxeo has saved something. A dismissed dialog closes with nothing. */
export interface NxsPermissionDialogResult {
  readonly mode: 'add' | 'edit';
  /** Who now holds the right: everyone added, or the one entry's person. */
  readonly principals: readonly { readonly id: string; readonly label: string }[];
  readonly permission: string;
  /** The time frame as written, or `null` for Permanent. */
  readonly begin: string | null;
  readonly end: string | null;
  /** `edit`: the entry as it was, so a host can put it back. */
  readonly before?: NuxeoAce;
  /** The key of the message to show when the notification email could not be sent. */
  readonly mailFailureKey?: string;
  /** `edit`: Nuxeo answered the write but the read-back failed, so the host must check the entry. */
  readonly unverified?: boolean;
  /** `add`, when the dialog stopped partway: the person Nuxeo refused, and why. */
  readonly refused?: { readonly label: string; readonly error: unknown };
}

type Field = 'principals' | 'from' | 'to';
interface Problem {
  readonly field: Field;
  readonly key: string;
}

/** The message the host shows when a permission was saved and the email about it was not sent. */
const NOT_NOTIFIED = 'satori-components.permission-dialog.error.not-notified';

let nextId = 0;

/**
 * Adds a permission, or changes one, as the design's single Satori dialog: `dialog.open(
 * NxsPermissionDialogComponent, { data })`.
 *
 * **Add** picks one or more users and groups, each granted the same right and time frame (Web UI's
 * "Create and add another" is dropped: several people can be chosen at once). **Edit** is the same
 * dialog with the person locked and the entry's values filled in. Both save to Nuxeo themselves and
 * close with a `NxsPermissionDialogResult` once it has answered, so the host reads the ACL again
 * and, if it likes, offers Undo.
 *
 * **Errors follow the Satori pattern** (UX guide, "Error handling in forms"): nothing is marked
 * wrong until the primary button is pressed, every problem then shows at once with a banner above
 * the form for two or more, focus goes to the first, and each clears the moment it is fixed. The
 * primary button is never disabled.
 *
 * Notification email: when ticked, the dialog sends the message after the write, and a failure to
 * send is reported through `mailFailureKey`, not as a failure of the permission.
 */
@Component({
  selector: 'nxs-permission-dialog',
  standalone: true,
  templateUrl: './permission-dialog.component.html',
  styleUrl: './permission-dialog.component.scss',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatCheckboxModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatRadioModule,
    MatSelectModule,
    NxsDateInputComponent,
    NxsSpinnerComponent,
    NxsUserGroupPickerComponent,
    TranslatePipe,
  ],
  providers: [provideNxsDateAdapter()],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'nxs-permission-dialog' },
})
export class NxsPermissionDialogComponent {
  private readonly dialogRef =
    inject<MatDialogRef<NxsPermissionDialogComponent, NxsPermissionDialogResult>>(MatDialogRef);
  private readonly data = inject<NxsPermissionDialogData>(MAT_DIALOG_DATA);
  private readonly detail = inject(DocumentDetailService);
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly changeDetector = inject(ChangeDetectorRef);

  protected readonly id = `nxs-permission-dialog-${nextId++}`;
  protected readonly mode = this.data.mode;
  protected readonly editing = this.data.mode === 'edit';
  protected readonly ace = this.data.ace;
  protected readonly noun: string = this.translate.instant(
    `satori-components.permission-dialog.noun.${this.data.noun ?? 'collection'}`,
  );
  protected readonly principalName = this.ace ? principalLabel(this.ace) : '';
  protected readonly rights = nxsOfferedRights(this.data.permissions, this.ace?.permission);
  protected readonly exclude = this.data.exclude ?? [];

  protected readonly principals = signal<readonly NxsPrincipal[]>([]);
  protected readonly right = signal(this.ace?.permission ?? this.rights[0] ?? 'Read');
  protected readonly dated = signal(!!this.ace && (!!this.ace.begin || !!this.ace.end));
  /**
   * From is today until the person chooses another day, as the design has it. An entry being edited
   * keeps what it has: one that had only an end is not given a start it never had.
   */
  protected readonly begin = signal<Date | null>(
    this.ace ? dayToDate(this.ace.begin, 'begin') : today(),
  );
  protected readonly end = signal<Date | null>(this.ace ? dayToDate(this.ace.end, 'end') : null);
  /** The longest message offered. Nuxeo documents no limit for it, so the form keeps it to a short note. */
  protected readonly messageMaxLength = 1000;

  protected readonly notify = signal(false);
  protected readonly comment = signal('');
  protected readonly saving = signal(false);
  /** A failure of the whole action, which is not about one field. */
  protected readonly failure = signal<string | null>(null);

  /**
   * False until the primary button has been pressed: nothing is marked wrong before that. After it,
   * every field is checked again as the person types, so each error goes the moment it is right.
   */
  protected readonly submitted = signal(false);

  /** The days the time frame names: none when the grant is permanent, whatever was typed. */
  private readonly days = computed(() => {
    const dated = this.dated();
    return {
      begin: dated ? toDay(this.begin()) : null,
      end: dated ? toDay(this.end()) : null,
    };
  });

  /** Every problem with the form as it stands now. */
  private readonly problems = computed<readonly Problem[]>(() => {
    const found: Problem[] = [];
    if (!this.editing) {
      // Text typed in the picker and not chosen would be dropped on save, so it is a problem; it
      // is named before the missing choice, since a name typed is the choice half made.
      if (this.picker()?.unmatched())
        found.push({ field: 'principals', key: 'principals-unmatched' });
      else if (this.principals().length === 0)
        found.push({ field: 'principals', key: 'principals' });
    }
    if (this.dated()) {
      const { begin, end } = this.days();
      // An entry that never had a start may stay without one; every other needs it.
      if (!begin && (!this.editing || this.ace?.begin)) found.push({ field: 'from', key: 'from' });
      // An entry that has a start and no end is a valid open-ended range, and keeps it.
      const openEnded = this.editing && !!this.ace?.begin && !this.ace?.end;
      if (!end) {
        if (!openEnded) found.push({ field: 'to', key: 'to' });
      } else if (begin && end < begin) found.push({ field: 'to', key: 'end-before-begin' });
      else if (end < (toDay(today()) ?? '') && end !== this.originalEnd) {
        found.push({ field: 'to', key: 'end-passed' });
      }
    }
    return found;
  });
  /** The ones shown: none before the primary button is pressed, then all of them. */
  protected readonly shown = computed<readonly Problem[]>(() =>
    this.submitted() ? this.problems() : [],
  );
  protected readonly banner = computed(() => (this.shown().length > 1 ? this.shown() : []));
  protected readonly bannerTitle = computed(() =>
    this.translate.instant('satori-components.permission-dialog.banner', {
      count: this.banner().length,
    }),
  );

  /**
   * The dates as form controls, because the date input shows a message for its own refusals and for
   * the form's: a control that is invalid while the dialog has a problem with its field shows it.
   */
  protected readonly beginForm = new FormControl<Date | null>(this.begin(), () =>
    this.errorOf('from') ? { problem: true } : null,
  );
  protected readonly endForm = new FormControl<Date | null>(this.end(), () =>
    this.errorOf('to') ? { problem: true } : null,
  );
  private readonly originalEnd = this.ace ? toDay(dayToDate(this.ace.end, 'end')) : null;

  constructor() {
    this.beginForm.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((date) => this.begin.set(date));
    this.endForm.valueChanges.pipe(takeUntilDestroyed()).subscribe((date) => this.end.set(date));
    // The controls follow the dialog: a problem shown makes its date invalid, and a date being saved
    // is locked.
    effect(() => {
      this.shown();
      const saving = this.saving();
      untracked(() => {
        for (const control of [this.beginForm, this.endForm]) {
          if (this.submitted()) control.markAsTouched();
          control.updateValueAndValidity({ emitEvent: false });
          if (saving && control.enabled) control.disable({ emitEvent: false });
          if (!saving && control.disabled) control.enable({ emitEvent: false });
        }
      });
    });
  }

  /** The message for one field, or an empty string. */
  protected errorOf(field: Field): string {
    const problem = this.shown().find((item) => item.field === field);
    return problem ? this.messageOf(problem) : '';
  }

  protected messageOf(problem: Problem): string {
    return this.translate.instant(`satori-components.permission-dialog.error.${problem.key}`);
  }

  protected label(permission: string): string {
    return permissionRightLabel(permission, (key) => this.translate.instant(key));
  }

  protected setPrincipals(value: NxsPrincipal | readonly NxsPrincipal[] | null): void {
    this.principals.set(Array.isArray(value) ? value : value ? [value as NxsPrincipal] : []);
  }

  private readonly picker = viewChild(NxsUserGroupPickerComponent);
  /** Not offered again: those that already hold an entry, and those already chosen. */
  protected readonly excluded = computed(() => [
    ...this.exclude,
    ...this.principals().map((principal) => principal.prefixedId),
  ]);

  /**
   * The picker found someone: add them below the field and empty it for the next. The picker's
   * value is set back to nothing directly; binding it would not do, because it goes from empty to
   * the person and back before the page is next checked, so a binding never sees it change.
   */
  protected pick(value: NxsPrincipal | readonly NxsPrincipal[] | null): void {
    const principal = value && !Array.isArray(value) ? (value as NxsPrincipal) : null;
    if (!principal) return;
    if (!this.principals().some((chosen) => chosen.prefixedId === principal.prefixedId)) {
      this.principals.set([...this.principals(), principal]);
    }
    this.picker()?.value.set(null);
    // The picker works out its red outline when the page is checked, which is before the text it
    // has just been cleared of is read again; check once more so a stale red outline goes.
    setTimeout(() => this.changeDetector.markForCheck());
  }

  /** Takes a chip off, and puts focus back in the field, as the design does. */
  protected unpick(principal: NxsPrincipal): void {
    this.principals.set(
      this.principals().filter((chosen) => chosen.prefixedId !== principal.prefixedId),
    );
    this.focusField('principals');
  }

  /** Focuses the field a banner link names. */
  protected focusField(field: Field): void {
    const root = this.host.nativeElement.querySelector<HTMLElement>(`[data-field="${field}"]`);
    root?.querySelector<HTMLElement>('input, textarea')?.focus();
  }

  protected submit(): void {
    if (this.saving()) return;
    // An edit with no entry has nothing to change; refuse before the dialog is made unclosable.
    if (this.editing && !this.ace) return;
    // Nuxeo's replacement writes a grant, so saving a denial would turn it into a grant.
    if (this.editing && this.ace && !this.ace.granted) {
      this.failure.set(this.translate.instant('satori-components.permission-dialog.error.denied'));
      return;
    }
    this.submitted.set(true);
    this.failure.set(null);
    // A date the picker could not read is its own error, shown on the field once touched.
    for (const control of [this.beginForm, this.endForm]) {
      control.markAsTouched();
      control.updateValueAndValidity({ emitEvent: false });
    }
    const problems = this.problems();
    if (problems.length > 0) {
      this.focusField(problems[0].field);
      return;
    }
    if (this.dated() && (this.beginForm.invalid || this.endForm.invalid)) {
      this.focusField(this.beginForm.invalid ? 'from' : 'to');
      return;
    }
    this.saving.set(true);
    this.dialogRef.disableClose = true;
    if (this.editing) this.update();
    else this.beforeAdd();
  }

  /**
   * The people who already hold what is about to be added, read just before the first write. A
   * matching entry seen after a failed request proves the request committed only when it was not
   * there before: another manager may have granted the same meanwhile. When the list cannot be
   * read, nobody can be told apart, so a failed request is a failure.
   */
  private beforeAdd(): void {
    const people = this.principals();
    this.detail
      .getDocumentPermissions(this.data.documentUid)
      .pipe(
        map((doc) => readSnapshot(doc)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (snapshot) =>
          this.add(
            0,
            [],
            new Set(
              people
                .filter(
                  (person) => unconfirmedChanges(snapshot, [this.addChange(person)]).length === 0,
                )
                .map((person) => person.id),
            ),
          ),
        error: () => this.add(0, [], new Set(people.map((person) => person.id))),
      });
  }

  protected cancel(): void {
    this.dialogRef.close();
  }

  /**
   * What is written, and the days it names for checking it afterwards. A newly chosen end is the
   * last second of its day, so access lasts through the day the person picked; an unchanged one is
   * written back exactly as Nuxeo holds it.
   */
  private written() {
    const dated = this.dated();
    const { begin: beginDay, end: endDay } = this.days();
    return {
      begin: dated ? beginToWrite(beginDay, this.ace?.begin ?? null) : null,
      end: dated ? endToWrite(endDay, this.ace?.end ?? null) : null,
      beginDay,
      endDay,
      comment: this.notify() ? this.comment().trim() : '',
    };
  }

  /** The change that adds `person` as the form describes it, to write or to read back. */
  private addChange(person: NxsPrincipal): NxsPermissionChange {
    const { begin, end } = this.days();
    const written = this.written();
    return {
      kind: 'add',
      key: `add-${person.id}`,
      principal: person.id,
      permission: this.right(),
      begin,
      end,
      // Read back to the second, so a shorter window another session granted the same day is not ours.
      exactBegin: written.begin,
      exactEnd: written.end,
    };
  }

  /** `held`: the people who already held the grant before the first write; see `beforeAdd`. */
  private add(
    index: number,
    done: readonly NxsPrincipal[],
    held: ReadonlySet<string>,
    mailFailureKey?: string,
  ): void {
    const principals = this.principals();
    const principal = principals[index];
    const { begin, end, comment } = this.written();
    const advance = (failedMail: string | undefined) => {
      const added = [...done, principal];
      if (index + 1 < principals.length) this.add(index + 1, added, held, failedMail);
      else this.finish(added, begin, end, failedMail);
    };
    this.detail
      .addPermissionWithNotification(this.data.documentUid, {
        username: principal.id,
        permission: this.right(),
        notify: this.notify(),
        comment,
        begin,
        end,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => advance(mailFailureKey ?? result.notificationErrorKey),
        error: (error: unknown) => {
          // The email goes after the write, so an error may come from a permission that was
          // committed; the ACL says which, and a committed one is not lost from the result.
          (held.has(principal.id) ? of(false) : this.applied(this.addChange(principal)))
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe((committed) => {
              if (committed) {
                advance(mailFailureKey ?? (this.notify() ? NOT_NOTIFIED : undefined));
                return;
              }
              // Nothing saved: stay open and keep what was typed. Some saved: the host must read
              // the ACL again, so close and say who was refused.
              if (done.length === 0) {
                this.fail(error, 'satori-components.permission-dialog.error.add');
                return;
              }
              this.dialogRef.close({
                mode: 'add',
                principals: done.map((item) => ({ id: item.id, label: item.label })),
                permission: this.right(),
                begin,
                end,
                ...(mailFailureKey ? { mailFailureKey } : {}),
                refused: { label: principal.label, error },
              });
            });
        },
      });
  }

  /** Whether the ACL, read now, shows `change`; false when it cannot be read. */
  private applied(change: NxsPermissionChange): Observable<boolean> {
    return this.detail.getDocumentPermissions(this.data.documentUid).pipe(
      map((doc) => unconfirmedChanges(readSnapshot(doc), [change]).length === 0),
      catchError(() => of(false)),
    );
  }

  private update(): void {
    const ace = this.ace;
    if (!ace) return;
    // Taking Manage everything from the only manager in force, or moving it out of force, would
    // lock everyone out of changing permissions, so the rule that stops its removal applies here too.
    this.detail
      .getDocumentPermissions(this.data.documentUid)
      // Parsed here, so an answer that cannot be read takes the error path below, not a throw.
      .pipe(
        map((doc) => readSnapshot(doc)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (snapshot) => {
          // Another manager may have replaced or removed this entry while the dialog was open. A
          // replacement of an id that is gone does nothing, and a matching entry that is there now
          // would be mistaken for this change's own, so nothing is written.
          if (!snapshot.local.some((entry) => entry.id === ace.id)) {
            this.fail(null, 'satori-components.permission-dialog.error.not-applied');
            return;
          }
          // The same rule, over the same instants, as the panel's: one in permissions-model.
          if (leavesNoManager(snapshot, [this.editChange(ace).change])) {
            this.fail(null, 'satori-components.permission-dialog.error.last-manager');
            return;
          }
          this.write(ace);
        },
        error: () => {
          // Only an entry that holds Manage everything can be the last manager, so only for that
          // one is the list needed: without it the change is not made, and the person can try again.
          if (ace.permission === 'Everything') {
            this.fail(null, 'satori-components.permission-dialog.error.not-checked');
            return;
          }
          this.write(ace);
        },
      });
  }

  private write(ace: NuxeoAce): void {
    const { begin, end, comment } = this.written();
    this.detail
      .replacePermissionWithNotification(this.data.documentUid, {
        id: ace.id,
        username: ace.username,
        permission: this.right(),
        begin,
        end,
        notify: this.notify(),
        comment: this.notify() ? comment || null : null,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          const done = (unverified = false) =>
            this.dialogRef.close({
              mode: 'edit',
              principals: [{ id: ace.username, label: this.principalName }],
              permission: this.right(),
              begin,
              end,
              before: ace,
              ...(result.notificationErrorKey
                ? { mailFailureKey: result.notificationErrorKey }
                : {}),
              ...(unverified ? { unverified: true } : {}),
            });
          this.confirmEdit(ace, done);
        },
        error: (error: unknown) => {
          // As for an add, the email goes after the write, so the error may follow a change that
          // was committed. An unchanged entry shows nothing to tell by, and is a failure.
          const { change, unchanged } = this.editChange(ace);
          (unchanged ? of(false) : this.applied(change))
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe((committed) => {
              if (!committed) {
                this.fail(error, 'satori-components.permission-dialog.error.update');
                return;
              }
              this.dialogRef.close({
                mode: 'edit',
                principals: [{ id: ace.username, label: this.principalName }],
                permission: this.right(),
                begin,
                end,
                before: ace,
                ...(this.notify() ? { mailFailureKey: NOT_NOTIFIED } : {}),
              });
            });
        },
      });
  }

  /** The replacement the form describes, and whether it changes nothing. */
  private editChange(ace: NuxeoAce): { change: NxsPermissionChange; unchanged: boolean } {
    const { begin, end } = this.days();
    const written = this.written();
    const target: NxsAceRow = {
      id: ace.id,
      principal: ace.username,
      principalLabel: ace.usernameLabel ?? '',
      permission: ace.permission,
      granted: ace.granted,
      begin: ace.begin,
      end: ace.end,
      status: ace.status,
      creator: ace.creator,
      acl: 'local',
    };
    return {
      change: {
        kind: 'replace',
        target,
        permission: this.right(),
        begin,
        end,
        // Confirmed to the second: another session may have left an entry ending the same day.
        exactBegin: written.begin,
        exactEnd: written.end,
      },
      unchanged:
        this.right() === ace.permission &&
        begin === instantToDay(ace.begin, 'begin') &&
        end === instantToDay(ace.end, 'end'),
    };
  }

  /**
   * Nuxeo answers 200 to a replacement of an entry that someone else changed or removed meanwhile,
   * and does nothing. So a change is read back before the dialog says it is done: when the entry is
   * not as it was set, the dialog stays open with what was entered. An unchanged entry has nothing to
   * confirm, and when the read itself fails the panel, which reads again, reports what it finds.
   */
  private confirmEdit(ace: NuxeoAce, done: (unverified?: boolean) => void): void {
    const { change, unchanged } = this.editChange(ace);
    if (unchanged) {
      done();
      return;
    }
    this.detail
      .getDocumentPermissions(this.data.documentUid)
      .pipe(
        map((doc) => unconfirmedChanges(readSnapshot(doc), [change]).length === 0),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (confirmed) => {
          if (confirmed) {
            done();
            return;
          }
          this.saving.set(false);
          this.dialogRef.disableClose = false;
          this.failure.set(
            this.translate.instant('satori-components.permission-dialog.error.not-applied'),
          );
        },
        // The write was answered but cannot be confirmed: the host checks its own fresh read.
        error: () => done(true),
      });
  }

  private finish(
    added: readonly NxsPrincipal[],
    begin: string | null,
    end: string | null,
    mailFailureKey?: string,
  ): void {
    this.dialogRef.close({
      mode: 'add',
      principals: added.map((item) => ({ id: item.id, label: item.label })),
      permission: this.right(),
      begin,
      end,
      ...(mailFailureKey ? { mailFailureKey } : {}),
    });
  }

  private fail(error: unknown, fallback: string): void {
    this.saving.set(false);
    this.dialogRef.disableClose = false;
    const mailFailure = isMailSendError(error)
      ? this.editing
        ? permissionUpdateMailFailureMessage((key) => this.translate.instant(key))
        : permissionCreateMailFailureMessage((key) => this.translate.instant(key))
      : null;
    this.failure.set(mailFailure ?? this.translate.instant(failureKey(error, fallback)));
  }
}

/** Today at local midnight. */
function today(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}
