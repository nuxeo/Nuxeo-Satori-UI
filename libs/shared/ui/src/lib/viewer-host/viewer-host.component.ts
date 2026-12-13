import { Clipboard } from '@angular/cdk/clipboard';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  linkedSignal,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { catchError, map, merge, of, scan, startWith, switchMap } from 'rxjs';

import {
  NxsPropertiesPanelComponent,
  NxsSpinnerComponent,
  NxsViewerComponent,
  NxsViewerLauncher,
  NxsViewerPageThumbnailDirective,
  NxsViewerPropertiesDirective,
  NxsViewerStageDirective,
  NxsViewerTitleBarComponent,
  NxsViewerTitleBarDirective,
  nxsVersionLabel,
  type NxsToolbarAction,
  type NxsViewerTitleBar,
} from '@nuxeo/satori-platform/components';
import {
  DocumentDetailService,
  PERMISSION_DENIED_KEY,
  isPermissionDeniedError,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';

import { DocumentFileActions } from '../document-file-actions/document-file-actions.service';
import { viewerFileKind, viewerMainFile } from '../viewer-file-stage/viewer-file-kind';
import {
  ViewerFileStageComponent,
  type ViewerFileLayout,
} from '../viewer-file-stage/viewer-file-stage.component';
import { ViewerPageThumbnailComponent } from '../viewer-file-stage/viewer-page-thumbnail.component';
import { isViewerDocument, viewerLocation, viewerNeedsFullDocument } from './viewer-document';

/** The open session, its files narrowed to documents. */
interface HostSession {
  readonly id: number;
  readonly files: readonly NuxeoDocument[];
  readonly index: number;
}

/** The document the stage and the Properties panel show for a file: `null` while it is read. */
interface ShownFile {
  readonly file: NuxeoDocument;
  readonly doc: NuxeoDocument | null;
}

/** Where a result is said: the viewer's note, from the title bar's `let-bar` or the viewer itself. */
type ViewerNote = Pick<NxsViewerTitleBar, 'note'>;

/** The title bar's action IDs, in the bar's order. */
export const VIEWER_HOST_ACTION_IDS = {
  fullscreen: 'viewer.fullscreen',
  copyLink: 'viewer.copyLink',
  download: 'viewer.download',
  properties: 'viewer.properties',
} as const;

/** What moves into More actions at 720px or narrower, as the title bar's stories list it. */
const OVERFLOW_WHEN_NARROW: readonly string[] = [
  VIEWER_HOST_ACTION_IDS.fullscreen,
  VIEWER_HOST_ACTION_IDS.copyLink,
];

/**
 * The full-screen viewer for Nuxeo documents, hosted once at the application shell: it renders
 * `nxs-viewer` while `NxsViewerLauncher` has a session open, so every list page opens it the same
 * way, with `launcher.open()`.
 *
 * - **Title bar**: `nxs-viewer-title-bar`, with the file's location, name and type, Previous and
 *   Next file, Full screen, Copy link, Download, the Properties toggle and Close preview. Print and
 *   the More actions menu of document actions are not offered yet.
 * - **File**: `lib-viewer-file-stage`. Its `layoutChange` gives the viewer `paged` and `pageCount`
 *   and the Pages column its thumbnails, and marks a shown picture `zoomable`; all go back to a
 *   single unpaged page each time the file changes, so a page count never outlives its file.
 * - **Properties**: `nxs-properties-panel`.
 *
 * A document read without the stage's schemas (`file:content`, a picture's views, a video's
 * transcodings) is read again in full first, with a spinner meanwhile; an answer for a file
 * stepped past is dropped.
 */
@Component({
  selector: 'lib-viewer-host',
  standalone: true,
  imports: [
    NxsPropertiesPanelComponent,
    NxsSpinnerComponent,
    NxsViewerComponent,
    NxsViewerPageThumbnailDirective,
    NxsViewerPropertiesDirective,
    NxsViewerStageDirective,
    NxsViewerTitleBarComponent,
    NxsViewerTitleBarDirective,
    TranslatePipe,
    ViewerFileStageComponent,
    ViewerPageThumbnailComponent,
  ],
  templateUrl: './viewer-host.component.html',
  styleUrl: './viewer-host.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'lib-viewer-host' },
})
export class ViewerHostComponent {
  private readonly launcher = inject(NxsViewerLauncher);
  private readonly detail = inject(DocumentDetailService);
  private readonly fileActions = inject(DocumentFileActions);
  private readonly clipboard = inject(Clipboard);
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly overflowWhenNarrow = OVERFLOW_WHEN_NARROW;

  /**
   * The launcher's session, its files narrowed to documents. `null` while it is closed, and when the
   * file it opened on is not a document, as there is nothing this host can show.
   */
  protected readonly session = computed<HostSession | null>(() => {
    const session = this.launcher.session();
    if (!session) return null;
    const opened = session.files[session.index];
    const files = session.files.filter(isViewerDocument);
    const index = files.findIndex((file) => file === opened);
    return index < 0 ? null : { id: session.id, files, index };
  });

  /** The file on screen; back to the session's own each time a session opens. */
  protected readonly index = linkedSignal(() => this.session()?.index ?? 0);

  /** Open each time a session opens, as the viewer opens with it; then the user's. */
  protected readonly propertiesOpen = linkedSignal(() => {
    this.session();
    return true;
  });

  /** The file at `index`, as the page listed it. */
  protected readonly file = computed<NuxeoDocument | null>(() => {
    const session = this.session();
    return session?.files[this.index()] ?? null;
  });

  private readonly shown = signal<ShownFile | null>(null);

  /**
   * The document the stage and the Properties panel show: the listed file when it carries what the
   * stage needs, else the file read in full; `null` while that is read, and while an answer is for
   * another file.
   */
  protected readonly document = computed<NuxeoDocument | null>(() => {
    const shown = this.shown();
    const file = this.file();
    return shown && file && shown.file === file ? shown.doc : null;
  });

  /** The stage's last `layoutChange` for the document on screen: `null` again on each new one. */
  protected readonly layout = linkedSignal<NuxeoDocument | null, ViewerFileLayout | null>({
    source: this.document,
    computation: () => null,
  });
  protected readonly paged = computed(() => this.layout()?.paged ?? false);
  protected readonly pageCount = computed(() => this.layout()?.pageCount ?? 1);
  /**
   * A picture on screen: the viewer's controls bar then offers zoom and rotate for it, which the
   * stage applies as its page 1. Not before the stage has shown it, not for a picture it fell back
   * on, and never for a video, whose player has its own controls.
   */
  protected readonly zoomable = computed(() => {
    const layout = this.layout();
    const doc = this.document();
    return (
      layout !== null &&
      doc !== null &&
      layout.state === 'ready' &&
      !layout.paged &&
      viewerFileKind(doc) === 'picture'
    );
  });

  protected readonly location = computed(() => {
    const file = this.file();
    return file ? viewerLocation(file) : [];
  });

  protected readonly versionLabel = computed(() => {
    const doc = this.document();
    return doc ? nxsVersionLabel(doc) : '';
  });

  /** Bumped when the language or its strings change, so the action labels are read again. */
  private readonly strings = toSignal(
    merge(this.translate.onLangChange, this.translate.onTranslationChange).pipe(
      scan((count) => count + 1, 0),
    ),
    { initialValue: 0 },
  );

  /** The translated labels of the bar's actions. */
  private readonly labels = computed(() => {
    this.strings();
    const t = (key: string) => this.translate.instant(`shared-ui.viewer-host.${key}`) as string;
    return {
      fullscreen: t('full-screen'),
      exitFullscreen: t('exit-full-screen'),
      copyLink: t('copy-link'),
      download: t('download'),
      properties: t('properties'),
    };
  });

  /** Whether the file on screen has a main file to download. */
  private readonly canDownload = computed(() => {
    const doc = this.document();
    return doc !== null && viewerMainFile(doc) !== null;
  });

  /**
   * The bar's actions for each full-screen and Properties state, made once per labels and file, so
   * the toolbar is handed the same list from one change detection to the next.
   */
  private readonly actionSets = computed(() => {
    const labels = this.labels();
    const canDownload = this.canDownload();
    const make = (fullscreen: boolean, propertiesOpen: boolean): readonly NxsToolbarAction[] => [
      {
        id: VIEWER_HOST_ACTION_IDS.fullscreen,
        label: fullscreen ? labels.exitFullscreen : labels.fullscreen,
        icon: fullscreen ? 'exit_fullscreen' : 'fullscreen',
        group: 'screen',
        pressed: fullscreen,
      },
      { id: VIEWER_HOST_ACTION_IDS.copyLink, label: labels.copyLink, icon: 'url', group: 'file' },
      {
        id: VIEWER_HOST_ACTION_IDS.download,
        label: labels.download,
        icon: 'download',
        group: 'file',
        disabled: !canDownload,
      },
      {
        id: VIEWER_HOST_ACTION_IDS.properties,
        label: labels.properties,
        icon: 'thumbnails',
        iconRotation: 270,
        group: 'panel',
        pressed: propertiesOpen,
      },
    ];
    return new Map<string, readonly NxsToolbarAction[]>([
      ['00', make(false, false)],
      ['01', make(false, true)],
      ['10', make(true, false)],
      ['11', make(true, true)],
    ]);
  });

  constructor() {
    toObservable(this.file)
      .pipe(
        switchMap((file) => {
          if (!file) return of(null);
          if (!viewerNeedsFullDocument(file)) return of<ShownFile>({ file, doc: file });
          return this.detail.getFullDocument(file.uid).pipe(
            map((doc): ShownFile => ({ file, doc })),
            // Read as listed: the stage then offers what it can, or its no-preview message.
            catchError(() => of<ShownFile>({ file, doc: file })),
            startWith<ShownFile>({ file, doc: null }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((shown) => this.shown.set(shown));
  }

  /** The bar's actions as the viewer's state stands. */
  protected actions(bar: NxsViewerTitleBar): readonly NxsToolbarAction[] {
    return this.actionSets().get(`${+bar.fullscreen}${+bar.propertiesOpen}`) ?? [];
  }

  protected run(action: NxsToolbarAction, bar: NxsViewerTitleBar): void {
    switch (action.id) {
      case VIEWER_HOST_ACTION_IDS.fullscreen:
        bar.toggleFullscreen();
        break;
      case VIEWER_HOST_ACTION_IDS.copyLink:
        this.copyLink(bar);
        break;
      case VIEWER_HOST_ACTION_IDS.download: {
        const doc = this.document();
        if (doc) this.download(doc, bar);
        break;
      }
      case VIEWER_HOST_ACTION_IDS.properties:
        bar.toggleProperties();
        break;
    }
  }

  /** The file on screen's address on the clipboard, said in the viewer's note. */
  protected copyLink(bar: ViewerNote): void {
    const file = this.file();
    if (!file) return;
    const copied = this.clipboard.copy(this.fileActions.link(file));
    bar.note(
      this.translate.instant(
        copied ? 'shared-ui.viewer-host.link-copied' : 'shared-ui.viewer-host.link-copy-failed',
      ) as string,
    );
  }

  /**
   * Saves the document's main file; a failure is said in the viewer's note, unless the viewer has
   * moved to another file or session meanwhile, where it would be said of the wrong file.
   */
  protected download(doc: NuxeoDocument, bar: ViewerNote): void {
    const file = this.file();
    const session = this.session()?.id;
    this.fileActions
      .download(doc)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        error: (error: unknown) => {
          if (this.file() !== file || this.session()?.id !== session) return;
          bar.note(
            this.translate.instant(
              isPermissionDeniedError(error)
                ? PERMISSION_DENIED_KEY
                : 'shared-ui.viewer-host.download-failed',
            ) as string,
          );
        },
      });
  }

  /**
   * The viewer asked to close the session it names: a close that ends after another file was
   * opened over it names the old session, and the launcher leaves the new one open.
   */
  protected close(sessionId: number | string | null): void {
    this.launcher.close(sessionId);
  }
}
