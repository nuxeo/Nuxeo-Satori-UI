import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  LOCALE_ID,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';

import { AppConfigService } from '@nuxeo/satori-platform/app-config';
import {
  NxsDeletePermissionDialogComponent,
  NxsShareExternalDialogComponent,
  NxsToastService,
  NxsUpdatePermissionDialogComponent,
  nxsAceTimeFrame,
  type NxsDeletePermissionDialogData,
  type NxsShareExternalDialogData,
  type NxsUpdatePermissionDialogData,
} from '@nuxeo/satori-platform/components';
import {
  DocumentDetailService,
  canManageDocumentPermissions,
  isMailSendError,
  mailSendFailureMessage,
  permissionRightLabel,
  resolveAcePrincipal,
  type NuxeoAce,
  type NuxeoAcl,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';

/** One external share, with the ACL that holds it. */
export type ExternalShare = NuxeoAce & { aclName: string };

/**
 * "Permissions assigned to external users": the document's own pending and effective shares, with
 * New, Edit, Send notification and Delete for a user who may manage its permissions.
 *
 * It is the one place this card is drawn. A page shows it under the document's local and inherited
 * permissions and gives it the document; the card opens its own dialogs, runs the writes, and says
 * `changed` after one so the page can read the document again. Hiding its controls is not a security
 * control: the server checks every write.
 *
 * The page provides `NxsToastService` (`provideNxsToast()`), which the card reports through.
 */
/**
 * The levels `lib-external-shares`' heading can take. Named so the published declaration prints
 * this name rather than the bare union, whose member order TypeScript prints by the order it met
 * each literal: that changed with unrelated edits and failed the API snapshot.
 */
export type ExternalSharesHeadingLevel = 2 | 3 | 4;

@Component({
  selector: 'lib-external-shares',
  standalone: true,
  imports: [MatButtonModule, MatIconModule, MatTooltipModule, TranslatePipe],
  templateUrl: './external-shares.component.html',
  styleUrl: './external-shares.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ExternalSharesComponent {
  private readonly dialog = inject(MatDialog);
  private readonly details = inject(DocumentDetailService);
  private readonly toast = inject(NxsToastService);
  private readonly translate = inject(TranslateService);
  private readonly locale = inject(LOCALE_ID);
  private readonly appConfig = inject(AppConfigService);
  private readonly destroyRef = inject(DestroyRef);

  /** The document whose shares these are, with its ACLs and permissions. */
  readonly document = input.required<NuxeoDocument | null>();
  /**
   * The note under the title, already translated, when the page can say more than the library does
   * — "…a link to open this collection". Blank, the library's own wording for an item.
   */
  readonly note = input('');
  /** What is shown when nothing is shared, already translated. Blank, the library's own wording. */
  readonly emptyText = input('');
  /** The heading's level in the page outline: one below the page's own heading. */
  readonly headingLevel = input<ExternalSharesHeadingLevel>(3);
  /** A share was added, changed or removed: read the document again. */
  readonly changed = output<void>();

  /** The one action running, so two cannot overlap: `notify-<id>`. */
  protected readonly busy = signal<string | null>(null);

  /** Web UI's `org.nuxeo.web.ui.permissions.externalUsers`, on unless a package turns it off. */
  readonly enabled = computed(() =>
    this.appConfig.featureToggle('permissions.externalUsers', true),
  );
  /**
   * Whether shares may be added, changed or removed. Not on a version: its `permissions` enricher
   * repeats the live document's while the server refuses to change it, as the permissions panel
   * says too. Its shares stay listed, read-only.
   */
  readonly canManage = computed(() => {
    const doc = this.document();
    return doc?.isVersion !== true && canManageDocumentPermissions(doc);
  });

  /**
   * Web UI's external-user card: the document's own pending and effective shares. An inherited share
   * is the parent's to edit, and an archived one has expired.
   */
  readonly shares = computed<ExternalShare[]>(() => {
    const acls = this.document()?.contextParameters?.['acls'] as NuxeoAcl[] | undefined;
    if (!acls) return [];
    return acls
      .filter((acl) => acl.name !== 'inherited')
      .flatMap((acl) => acl.aces.map((ace) => ({ ...ace, aclName: acl.name })))
      .filter(
        (ace) =>
          ace.externalUser &&
          ace.granted &&
          (ace.status === 'pending' || ace.status === 'effective'),
      );
  });

  protected user(ace: NuxeoAce): string {
    return ace.username.replace(/^transient\//, '');
  }

  protected right(ace: NuxeoAce): string {
    return permissionRightLabel(ace.permission, (key) => this.translate.instant(key));
  }

  protected timeFrame(ace: NuxeoAce): string {
    return nxsAceTimeFrame(ace, (key, params) => this.translate.instant(key, params), this.locale);
  }

  protected grantedBy(ace: NuxeoAce): string {
    return (ace.creator ? resolveAcePrincipal(ace.creator) : '') || '—';
  }

  /** New: the share dialog, offering the rights this document type offers. */
  protected share(): void {
    this.withVisiblePermissions((permissions) =>
      this.dialog
        .open(NxsShareExternalDialogComponent, {
          maxWidth: '95vw',
          data: { documentUid: this.uid(), permissions } satisfies NxsShareExternalDialogData,
        })
        .afterClosed()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((shared: boolean | undefined) => {
          if (shared) this.changed.emit();
        }),
    );
  }

  protected edit(ace: NuxeoAce): void {
    this.withVisiblePermissions((permissions) =>
      this.dialog
        .open(NxsUpdatePermissionDialogComponent, {
          maxWidth: '95vw',
          data: {
            documentUid: this.uid(),
            ace,
            permissions,
          } satisfies NxsUpdatePermissionDialogData,
        })
        .afterClosed()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((updated: boolean | undefined) => {
          if (updated) this.changed.emit();
        }),
    );
  }

  protected remove(ace: ExternalShare): void {
    this.dialog
      .open(NxsDeletePermissionDialogComponent, {
        width: '560px',
        maxWidth: '95vw',
        role: 'alertdialog',
        data: {
          documentUid: this.uid(),
          ace,
          acl: ace.aclName,
        } satisfies NxsDeletePermissionDialogData,
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((deleted: boolean | undefined) => {
        if (!deleted) return;
        this.changed.emit();
        this.toast.show(this.translate.instant('shared-ui.external-shares.deleted'));
      });
  }

  protected notify(ace: NuxeoAce): void {
    if (this.busy()) return;
    this.busy.set('notify-' + ace.id);
    this.details
      .sendNotificationEmailForPermission(this.uid(), ace.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.busy.set(null);
          this.toast.show(this.translate.instant('shared-ui.external-shares.email-sent'));
        },
        error: (err: unknown) => {
          this.busy.set(null);
          this.toast.error(
            isMailSendError(err)
              ? mailSendFailureMessage('send', (key) => this.translate.instant(key))
              : this.translate.instant('shared-ui.external-shares.email-failed'),
          );
        },
      });
  }

  private uid(): string {
    return this.document()?.uid ?? '';
  }

  /**
   * The rights the document offers, from the `userVisiblePermissions` enricher — Read, ReadCanCollect,
   * ReadWrite and Everything on a stock Collection — rather than a fixed list. A failed read leaves
   * the dialogs to their own default.
   */
  private withVisiblePermissions(open: (permissions: readonly string[] | null) => void): void {
    const uid = this.uid();
    this.details
      .getDocumentPermissions(uid)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (doc) => {
          if (uid !== this.uid()) return;
          const visible = doc.contextParameters?.['userVisiblePermissions'];
          open(Array.isArray(visible) ? (visible as string[]) : null);
        },
        error: () => {
          if (uid === this.uid()) open(null);
        },
      });
  }
}
