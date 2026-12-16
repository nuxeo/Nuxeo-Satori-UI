import {
  Component,
  DestroyRef,
  inject,
  signal,
  ChangeDetectionStrategy,
  type WritableSignal,
} from '@angular/core';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { Router } from '@angular/router';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import { CdkAriaLive } from '@angular/cdk/a11y';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { type Observable, type Subscription, catchError, of } from 'rxjs';
import {
  DocumentOpener,
  WidgetContainerComponent,
  WidgetGridComponent,
} from '@nuxeo/satori-platform/ui';
import type { CreateImportDialogResult } from '@agentic-ui/feature-browse';

import {
  NuxeoDocument,
  NuxeoTask,
  DocumentService,
  DocumentChanges,
  DocumentDetailService,
  TaskService,
  CollectionService,
  DOC_TYPE_ICONS,
  MISSING_FILE_ICON,
  isFolderishDocument,
  docTypeIcon,
  docTypeLabel,
  fileExtensionIcon,
  avatarColor,
  formatRelativeTime,
  type AvatarColor,
} from '@nuxeo/satori-platform/nuxeo-client';
import { AuthService } from '../auth/auth.service';
import { SatTagModule } from '@hylandsoftware/satori-ui/tag';
import type { SatAvatarCategory } from '@hylandsoftware/satori-ui/avatar';
import { ExtensionOutletComponent } from '@nuxeo/satori-platform/extensions';
import { NXS_PRIMITIVE_IDS, NxsAvatarComponent } from '@nuxeo/satori-platform/components';
import {
  AiGatewayService,
  AiFeatureFlagService,
  aiErrorMessage,
  type Insight,
} from '@agentic-ui/shared/ai-client';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';

/**
 * `AvatarColor` is nuxeo-client's own copy of `SatAvatarCategory`, because that library may not
 * import a design system. It must stay exactly upstream's, since `avatarColor()` feeds
 * `nxs.primitives.avatar`, whose Satori implementation hands it to `<sat-avatar [category]>`, so
 * the check lives here: both types are in scope and CI's build compiles it. A colour missing on
 * either side is TS2344.
 *
 * Two details are load-bearing. The else branch is `false`, because `never` satisfies
 * `extends true`. The conditions are tuple-wrapped, because a bare union distributes and
 * collapses to `true`.
 */
type Assert<T extends true> = T;
type _AvatarColorFitsUpstream = Assert<[AvatarColor] extends [SatAvatarCategory] ? true : false>;
type _AvatarColorCoversUpstream = Assert<[SatAvatarCategory] extends [AvatarColor] ? true : false>;

@Component({
  selector: 'app-dashboard-page',
  standalone: true,
  imports: [
    TranslatePipe,
    DatePipe,
    MatDialogModule,
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatTooltipModule,
    CdkAriaLive,
    WidgetGridComponent,
    WidgetContainerComponent,
    SatTagModule,
    ExtensionOutletComponent,
    NgTemplateOutlet,
    NxsAvatarComponent,
  ],
  templateUrl: './dashboard-page.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './dashboard-page.component.scss',
})
export class DashboardPageComponent {
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);
  private readonly opener = inject(DocumentOpener);
  private readonly dialog = inject(MatDialog);
  private readonly docService = inject(DocumentService);
  private readonly taskService = inject(TaskService);
  private readonly collectionService = inject(CollectionService);
  private readonly detailService = inject(DocumentDetailService);
  private readonly documentChanges = inject(DocumentChanges);
  private readonly auth = inject(AuthService);
  private readonly aiGateway = inject(AiGatewayService);
  readonly featureFlags = inject(AiFeatureFlagService);

  readonly thumbnailMap = signal<Record<string, string | null>>({});

  readonly recentlyEdited = signal<NuxeoDocument[]>([]);
  readonly recentlyEditedLoading = signal(true);
  readonly recentlyEditedError = signal<string | null>(null);

  readonly tasks = signal<NuxeoTask[]>([]);
  readonly tasksLoading = signal(true);
  readonly tasksError = signal<string | null>(null);

  readonly recentlyViewed = signal<NuxeoDocument[]>([]);
  readonly recentlyViewedLoading = signal(true);
  readonly recentlyViewedError = signal<string | null>(null);

  readonly favorites = signal<NuxeoDocument[]>([]);
  readonly favoritesLoading = signal(true);
  readonly favoritesError = signal<string | null>(null);

  readonly aiInsights = signal<Insight[]>([]);
  readonly aiInsightsLoading = signal(true);
  readonly aiInsightsError = signal<string | null>(null);

  constructor() {
    this.destroyRef.onDestroy(() => this.revokeThumbnails());

    const userId = this.auth.username() ?? 'Administrator';

    this.loadRecentlyEdited();
    this.taskService.getUserTasks(userId, 10).subscribe({
      next: (entries) => {
        this.tasks.set(entries);
        this.tasksLoading.set(false);
      },
      error: () => {
        this.tasksError.set(this.translate.instant('tasks.message.failed-to-load-tasks'));
        this.tasksLoading.set(false);
      },
    });

    this.loadRecentlyViewed(userId);
    this.loadFavorites(userId);

    // A document changed by an action somewhere else — the full-screen viewer opened from a widget,
    // most often: its new name, or its absence once in the trash, shows in the widgets at once.
    this.documentChanges.changes.pipe(takeUntilDestroyed()).subscribe(() => {
      this.loadRecentlyEdited();
      this.loadRecentlyViewed(userId);
      this.loadFavorites(userId);
    });

    // The banner is already hidden by the same flag, but hiding it never stopped the request:
    // an opted-out user still had their dashboard sent to `AI.Insights` on every load.
    if (!this.featureFlags.aiEnabled()) {
      this.aiInsightsLoading.set(false);
      return;
    }

    this.aiGateway.getInsights(userId).subscribe({
      next: (res) => {
        this.aiInsights.set(res.insights);
        this.aiInsightsLoading.set(false);
      },
      error: (err) => {
        this.aiInsightsError.set(
          aiErrorMessage(err, this.translate.instant('app.message.ai-insights-unavailable')),
        );
        this.aiInsightsLoading.set(false);
      },
    });
  }

  /** Each widget's read under way, so a reload drops an answer it has overtaken. */
  private readonly reads: Partial<Record<'edited' | 'viewed' | 'favorites', Subscription>> = {};

  /**
   * Reads a widget's rows, dropping any read of it still under way. On a reload the rows shown stay
   * until the answer arrives, and an earlier error is cleared by a read that succeeds.
   */
  private loadWidget(
    widget: 'edited' | 'viewed' | 'favorites',
    request: Observable<{ entries: NuxeoDocument[] }>,
    rows: WritableSignal<NuxeoDocument[]>,
    loading: WritableSignal<boolean>,
    error: WritableSignal<string | null>,
    errorKey: string,
  ): void {
    this.reads[widget]?.unsubscribe();
    this.reads[widget] = request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (res) => {
        rows.set(res.entries);
        error.set(null);
        loading.set(false);
        this.pruneThumbnails();
        this.loadThumbnails(res.entries);
      },
      error: () => {
        error.set(this.translate.instant(errorKey));
        loading.set(false);
      },
    });
  }

  private loadRecentlyEdited(): void {
    this.loadWidget(
      'edited',
      this.docService.getRecentlyEdited(10),
      this.recentlyEdited,
      this.recentlyEditedLoading,
      this.recentlyEditedError,
      'app.message.failed-to-load-recently-edited-documents',
    );
  }

  private loadRecentlyViewed(userId: string): void {
    this.loadWidget(
      'viewed',
      this.docService.getRecentlyViewed(userId, 10),
      this.recentlyViewed,
      this.recentlyViewedLoading,
      this.recentlyViewedError,
      'app.message.failed-to-load-recently-viewed-documents',
    );
  }

  private loadFavorites(userId: string): void {
    this.loadWidget(
      'favorites',
      this.collectionService.getFavorites(userId, 10),
      this.favorites,
      this.favoritesLoading,
      this.favoritesError,
      'app.message.failed-to-load-favorite-items',
    );
  }

  /**
   * A collection in Collections, a folder in Browse, a file in the full-screen viewer among the
   * widget's rows (`among`), anything else on its document page.
   */
  navigateToDoc(doc: NuxeoDocument, among: readonly NuxeoDocument[] = []): void {
    this.opener.open(doc, { among });
  }

  openCreateImport(): void {
    void import('@agentic-ui/feature-browse').then((m) => {
      this.dialog
        .open(m.CreateImportDialogComponent, {
          width: '960px',
          height: '680px',
          maxWidth: '95vw',
          maxHeight: '95vh',
          data: {},
        })
        .afterClosed()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((result: CreateImportDialogResult | undefined) => {
          if (result?.navigateToUrl) {
            if (result.navigateToUrl.startsWith('/doc/')) {
              const uid = result.navigateToUrl.slice('/doc/'.length);
              void this.router.navigate(['/doc', uid], {
                queryParams: { fresh: '1' },
                state: {
                  freshBlobDocument: true,
                  freshNote: result.freshNote === true,
                },
              });
            } else {
              void this.router.navigateByUrl(result.navigateToUrl);
            }
            return;
          }
          const browsePath = result?.navigateToPath?.replace(/\/+$/, '');
          if (browsePath && browsePath !== '/') {
            void this.router.navigateByUrl(`/browse${browsePath}`);
            return;
          }
          if (result?.navigateToUid) {
            void this.router.navigate(['/doc', result.navigateToUid], {
              queryParams: { fresh: '1' },
              state: {
                freshBlobDocument: true,
                freshNote: result.freshNote === true,
              },
            });
            return;
          }
          if (result?.refreshed && result.path) {
            const parts = result.path.replace(/^\/+/, '').split('/').filter(Boolean);
            void this.router.navigate(['/browse', ...parts]);
          }
        });
    });
  }

  /**
   * The icon by the file's own name where the type holds a file and Satori has an icon for it, the
   * type's icon otherwise. A title is a label, not a filename, so the blob's name is read first; a
   * folder or a type with an icon of its own (a Note, a Collection) keeps that icon.
   */
  docIcon(doc: NuxeoDocument): string {
    const holdsFile = ['File', 'Picture', 'Video', 'Audio'].includes(doc.type);
    if (isFolderishDocument(doc) || (!holdsFile && doc.type in DOC_TYPE_ICONS)) {
      return docTypeIcon(doc.type);
    }
    const blob = doc.properties?.['file:content'];
    const blobName =
      typeof blob === 'object' && blob !== null ? (blob as { name?: unknown }).name : undefined;
    const byExtension = fileExtensionIcon(
      typeof blobName === 'string' && blobName ? blobName : doc.title,
    );
    return byExtension && byExtension !== MISSING_FILE_ICON ? byExtension : docTypeIcon(doc.type);
  }

  docTypeLabel(doc: NuxeoDocument): string {
    return docTypeLabel(doc.type ?? 'File', (key) => this.translate.instant(key));
  }

  lastContributor(doc: NuxeoDocument): string {
    return (doc.properties['dc:lastContributor'] as string) ?? '';
  }

  avatarColor(name: string) {
    return avatarColor(name);
  }

  /** A contributor's avatar renders by ID, so an override of `nxs.primitives.avatar` reaches it. */
  protected readonly avatarId = NXS_PRIMITIVE_IDS.avatar;

  taskLabel(task: NuxeoTask): string {
    const key = task.name.replace(/^wf\.\w+\./, '').replace(/\.(title|directive)$/i, '');
    return key
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/\./g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());
  }

  taskDocTitle(task: NuxeoTask): string {
    return task.targetDocTitle ?? '';
  }

  taskWorkflow(task: NuxeoTask): string {
    const raw = task.workflowTitle || task.workflowModelName;
    const key = raw.replace(/^wf\.\w+\./, '');
    return key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\b\w/g, (c) => c.toUpperCase());
  }

  isOverdue(task: NuxeoTask): boolean {
    return !!task.dueDate && new Date(task.dueDate) < new Date();
  }

  /**
   * Localised by `Intl.RelativeTimeFormat`, which also covers the future case this used to
   * spell as `in ${label}` — a positive offset produces "in 3 days" in each language's own
   * word order. See `formatRelativeTime`.
   */
  relativeTime(dateStr: string): string {
    return formatRelativeTime(dateStr, this.translate.currentLang() ?? 'en');
  }

  goToTask(task: NuxeoTask): void {
    this.router.navigate(['/tasks', task.id]);
  }

  insightIcon(icon: string): string {
    const map: Record<string, string> = {
      task: 'tasks',
      document: 'page',
      warning: 'warning',
      info: 'info',
      workflow: 'processes',
    };
    return map[icon] ?? 'info';
  }

  insightPriorityColor(priority: string): string {
    return priority === 'high' ? '#d32f2f' : priority === 'medium' ? '#ed6c02' : '#2e7d32';
  }

  navigateToInsight(link: string): void {
    if (link) void this.router.navigateByUrl(link);
  }

  private loadThumbnails(docs: NuxeoDocument[]): void {
    for (const doc of docs) {
      if (this.thumbnailMap()[doc.uid]) continue;
      this.detailService
        .fetchThumbnail(doc.uid)
        // Both operators are load-bearing and both were missing. Without
        // `takeUntilDestroyed` the subscription outlives the component and writes to a
        // dead signal; without tracking the url for `revokeObjectURL` the blob is pinned
        // in memory for the life of the document. `loadThumbnails` is called from three
        // separate responses here, so a dashboard left open accumulated one un-revoked
        // blob per document per refresh.
        .pipe(
          catchError(() => of(null)),
          takeUntilDestroyed(this.destroyRef),
        )
        .subscribe((blob) => {
          // A widget read again while this was on its way may no longer list the document.
          if (!blob || !this.shownIds().has(doc.uid)) return;
          const url = URL.createObjectURL(blob);
          this.thumbnailMap.update((m) => {
            const previous = m[doc.uid];
            if (previous && previous !== url) URL.revokeObjectURL(previous);
            return {
              ...m,
              [doc.uid]: url,
            };
          });
        });
    }
  }

  /** The documents some widget lists now. */
  private shownIds(): ReadonlySet<string> {
    return new Set(
      [...this.recentlyEdited(), ...this.recentlyViewed(), ...this.favorites()].map(
        (doc) => doc.uid,
      ),
    );
  }

  /**
   * Revokes the thumbnails of documents no widget lists any more. The widgets are read again after
   * every document change, so without this a dashboard left open would keep one blob for every
   * document it ever listed.
   */
  private pruneThumbnails(): void {
    const shown = this.shownIds();
    const map = this.thumbnailMap();
    const gone = Object.keys(map).filter((uid) => !shown.has(uid));
    if (gone.length === 0) return;
    const next = { ...map };
    for (const uid of gone) {
      const url = next[uid];
      if (url) URL.revokeObjectURL(url);
      delete next[uid];
    }
    this.thumbnailMap.set(next);
  }

  /**
   * Every blob URL currently owned by this page.
   *
   * `thumbnailMap` now stores the raw object-URL strings directly, so teardown derives from the map
   * itself and revokes each current entry on destroy.
   */
  private revokeThumbnails(): void {
    for (const url of Object.values(this.thumbnailMap())) if (url) URL.revokeObjectURL(url);
  }
}
