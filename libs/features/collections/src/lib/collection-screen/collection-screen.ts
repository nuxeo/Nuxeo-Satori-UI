import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
  viewChild,
  type TemplateRef,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { map } from 'rxjs';

import {
  NXS_PERMISSIONS_PANEL_ID,
  NxsDocumentHistoryComponent,
  NxsErrorStateComponent,
  NxsPermissionsPanelComponent,
  NxsSpinnerComponent,
  nxsErrorStatus,
  provideNxsToast,
  type NxsErrorStatus,
} from '@nuxeo/satori-platform/components';
import { ExtensionOutletComponent } from '@nuxeo/satori-platform/extensions';
import { DocumentDetailService, type NuxeoDocument } from '@nuxeo/satori-platform/nuxeo-client';
import {
  BackTitleComponent,
  ExternalSharesComponent,
  PageIntroComponent,
  bindPageHeader,
} from '@nuxeo/satori-platform/ui';

/** Which of the collection's screens this is: the route says. */
export type CollectionScreenKind = 'permissions' | 'history';

/** Where the screen was opened from, in the `from` query parameter. */
export const COLLECTION_SCREEN_FROM_CARD = 'card';

/**
 * A full screen of one collection — Permissions or History — as the design draws them, not as
 * dialogs: a back arrow and the screen's name in the app header, the collection's name under it,
 * and one white card that holds the content.
 *
 * The back arrow returns to where the screen was opened from: the collection, or the card grid when
 * it was opened from a card's menu (`?from=card`).
 *
 * Permissions is the `nxs-` panel for the collection's local and inherited entries, rendered by its
 * registered ID so a customer library can replace it, and the shared external-users card under it.
 * History is `nxs-document-history`. The server checks every read and write; this screen only
 * decides what to draw.
 */
@Component({
  selector: 'lib-collection-screen',
  standalone: true,
  imports: [
    BackTitleComponent,
    MatButtonModule,
    ExtensionOutletComponent,
    ExternalSharesComponent,
    NxsDocumentHistoryComponent,
    NxsErrorStateComponent,
    NxsPermissionsPanelComponent,
    NxsSpinnerComponent,
    PageIntroComponent,
    TranslatePipe,
  ],
  providers: [provideNxsToast()],
  templateUrl: './collection-screen.html',
  styleUrl: './collection-screen.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CollectionScreenComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly details = inject(DocumentDetailService);
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly headerTitle = viewChild<TemplateRef<unknown>>('headerTitle');
  private readonly headerActions = viewChild<TemplateRef<unknown>>('headerActions');
  /** Counts presses of Add permission, which the permissions panel answers by opening its editor. */
  protected readonly addRequests = signal(0);

  protected readonly permissionsPanelId = NXS_PERMISSIONS_PANEL_ID;
  /** The rights the design's Add and Edit permission dialogs offer on a collection. */
  protected readonly collectionRights = ['Read', 'ReadWrite', 'Everything'];

  protected readonly collection = signal<NuxeoDocument | null>(null);
  protected readonly error = signal<NxsErrorStatus | null>(null);

  /** The language as a signal, so the titles follow a change of it. */
  private readonly language = toSignal(
    this.translate.onLangChange.pipe(map((event) => event.lang)),
    { initialValue: this.translate.getCurrentLang() ?? 'en' },
  );

  protected readonly kind = toSignal(
    this.route.data.pipe(map((data) => (data['screen'] as CollectionScreenKind) ?? 'permissions')),
    { initialValue: 'permissions' as CollectionScreenKind },
  );
  private readonly uid = toSignal(
    this.route.paramMap.pipe(map((params) => params.get('uid') ?? '')),
    {
      initialValue: '',
    },
  );
  private readonly fromCard = toSignal(
    this.route.queryParamMap.pipe(
      map((params) => params.get('from') === COLLECTION_SCREEN_FROM_CARD),
    ),
    { initialValue: false },
  );

  protected readonly title = computed(() => {
    this.language();
    return this.translate.instant(`collections.collection-screen.${this.kind()}`);
  });

  /** "Back to all collections", or "Back to “Brand assets”" once the collection is known. */
  protected readonly backLabel = computed(() => {
    this.language();
    const name = this.collection()?.title;
    return this.fromCard() || !name
      ? this.translate.instant('collections.collection-screen.back-to-all')
      : this.translate.instant('collections.collection-screen.back-to', { name });
  });

  /** Read again after a share changes. */
  protected readonly reload = (): void => this.load();

  constructor() {
    bindPageHeader({ title: this.headerTitle, actions: this.headerActions });
    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe(() => {
      // Another collection's name must not be shown while this one loads; a refresh of the same
      // collection keeps what it has.
      if (this.collection()?.uid !== this.uid()) this.collection.set(null);
      this.load();
    });
  }

  /** Counts the loads asked for, so only the newest one's answer is used. */
  private loadId = 0;

  protected load(): void {
    const uid = this.uid();
    if (!uid) return;
    const id = ++this.loadId;
    this.error.set(null);
    this.details
      .getFullDocument(uid)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (doc) => {
          if (id === this.loadId) this.collection.set(doc);
        },
        error: (error: unknown) => {
          if (id === this.loadId) this.error.set(nxsErrorStatus(error));
        },
      });
  }

  protected goBack(): void {
    void this.router.navigateByUrl(this.fromCard() ? '/collections' : `/collections/${this.uid()}`);
  }
}
