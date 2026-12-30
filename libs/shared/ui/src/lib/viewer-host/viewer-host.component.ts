import { Clipboard } from '@angular/cdk/clipboard';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Injector,
  afterNextRender,
  effect,
  computed,
  inject,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { NavigationEnd, Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  type Subscription,
  catchError,
  filter,
  map,
  merge,
  of,
  scan,
  startWith,
  switchMap,
} from 'rxjs';

import {
  NxsBannerComponent,
  NxsPropertiesPanelComponent,
  NxsSpinnerComponent,
  NxsViewerComponent,
  NxsViewerLauncher,
  NxsViewerBannerDirective,
  NxsViewerPageThumbnailDirective,
  NxsViewerPropertiesDirective,
  NxsViewerStageDirective,
  NxsViewerTitleBarComponent,
  NxsViewerTitleBarDirective,
  nxsHeaderActionEntries,
  nxsHeaderActionPressed,
  nxsVersionLabel,
  provideNxsToast,
  type NxsBannerAction,
  type NxsPanelSource,
  type NxsToolbarAction,
  type NxsViewerTitleBar,
} from '@nuxeo/satori-platform/components';
import {
  AppExtensionsService,
  EXTENSION_SLOTS,
  ExtensionActionRegistry,
  ExtensionRuleContextService,
  descriptorLabel,
  type ExtensionActionDescriptor,
  type ExtensionRuleContext,
} from '@nuxeo/satori-platform/extensions';
import {
  DocumentChanges,
  DocumentDetailService,
  PERMISSION_DENIED_KEY,
  addClipboardDocs,
  canWriteDocument,
  readClipboardDocs,
  removeClipboardDoc,
  watchClipboard,
  isPermissionDeniedError,
  publishedSourceUid,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';

import { DocumentActionsService, viewLinkUrl } from '../document-actions/document-actions.service';
import { viewerFileKind, viewerMainFile } from '../viewer-file-stage/viewer-file-kind';
import {
  ViewerFileStageComponent,
  type ViewerFileLayout,
} from '../viewer-file-stage/viewer-file-stage.component';
import { ViewerPageThumbnailComponent } from '../viewer-file-stage/viewer-page-thumbnail.component';
import { ViewerPrint, viewerCanPrint } from '../viewer-file-stage/viewer-print';
import { ViewerDialogs } from './viewer-dialogs';
import { ViewerDocumentActions } from './viewer-document-actions.service';
import { ViewerOpenLink } from './viewer-open-link';
import { isViewerDocument, viewerLocation, viewerNeedsFullDocument } from './viewer-document';

/** The open session, its files narrowed to documents. */
interface HostSession {
  readonly id: number;
  readonly files: readonly NuxeoDocument[];
  readonly index: number;
  /** The page a link asked to open the first file at (`NxsViewerOpenRequest.page`). */
  readonly page?: number;
}

/**
 * What is known of the file on screen: `doc`, what the stage shows (`null` while it is read), and
 * `full`, the document read in full with its permissions and its favourite, subscription and lock
 * state (`null` until that read arrives, and when the first one fails). `doc` is the stage's for as
 * long as the file is on screen; `full` is read again after an action changes the document, and
 * the last answer stands meanwhile for the name and location.
 *
 * - `pending`: a read is under way, so the toggles' state may be about to change.
 * - `failed`: the last read failed, so the toggles' state is not known — even when an earlier
 *   `full` is held, as it is from before the action that asked for the read.
 */
interface ShownFile {
  readonly file: NuxeoDocument;
  readonly doc: NuxeoDocument | null;
  readonly full: NuxeoDocument | null;
  readonly pending?: boolean;
  readonly failed?: boolean;
}

/** The More actions menu as resolved for the file on screen. */
interface ViewerMenu {
  /** The context its rules were evaluated, and its handlers are run, against. */
  readonly context: ExtensionRuleContext;
  /** The descriptors offered, in the menu's order. */
  readonly descriptors: readonly ExtensionActionDescriptor[];
  /** The menu's entries, as the title bar draws them. */
  readonly entries: readonly NxsToolbarAction[];
}

/** Where a result is said: the viewer's note, from the title bar's `let-bar` or the viewer itself. */
type ViewerNote = Pick<NxsViewerTitleBar, 'note'>;

/** What the banner under the title bar says about the file on screen, and what it offers. */
interface ViewerNotice {
  readonly message: string;
  readonly actions: readonly NxsBannerAction[];
}
/** The bar's note and the page on screen, which Copy link names. */
type ViewerLinkBar = Pick<NxsViewerTitleBar, 'note' | 'page'>;

/** The title bar's action IDs, in the bar's order. */
export const VIEWER_HOST_ACTION_IDS = {
  fullscreen: 'viewer.fullscreen',
  copyLink: 'viewer.copyLink',
  download: 'viewer.download',
  print: 'viewer.print',
  properties: 'viewer.properties',
  removeFromClipboard: 'viewer.removeFromClipboard',
} as const;

/** What moves into More actions at 720px or narrower, as the title bar's stories list it. */
const OVERFLOW_WHEN_NARROW: readonly string[] = [
  VIEWER_HOST_ACTION_IDS.fullscreen,
  VIEWER_HOST_ACTION_IDS.copyLink,
  VIEWER_HOST_ACTION_IDS.print,
];

/**
 * The header actions the viewer's More actions menu leaves out (NXSAT-872: "the header menu
 * without Download"), each because the viewer has it already or it has no meaning here:
 *
 * - Download and Download zip: the title bar's own Download.
 * - Copy link: the title bar's own Copy link.
 * - Preview: the file is in the viewer.
 * - Show details: a toggle of Browse's details panel, behind the viewer; the viewer's Properties
 *   toggle is the same thing, in its own row.
 *
 * Information stays, and opens the viewer's own Properties panel ({@link VIEWER_PROPERTIES_ACTIONS}).
 *
 * Review AI suggestions, which NXSAT-872 also leaves out, is not a header action at all (NXSAT-868
 * did not add it), so there is nothing to remove for it.
 */
export const VIEWER_MENU_EXCLUDED_ACTIONS: ReadonlySet<string> = new Set([
  'app.headerActions.download',
  'app.headerActions.downloadZip',
  'app.headerActions.copyLink',
  'app.headerActions.preview',
  'app.headerActions.showDetails',
]);

/**
 * The header actions that open the viewer's own Properties panel, its details panel, instead of
 * running their handler: Browse's opens Browse's details panel, which is behind the viewer. Each
 * keeps the header's place, group and rule. It opens the panel when it is closed and leaves it
 * open when it is open: Information is a command, not a toggle, so it never hides what it names.
 */
export const VIEWER_PROPERTIES_ACTIONS: ReadonlySet<string> = new Set([
  'app.headerActions.information',
]);

/**
 * The header's toggles whose state only the full read gives: the favourite and subscription
 * enrichers, and the lock (a listing asks for neither, so its document carries no lock fields).
 * While that read has failed the menu leaves them out — showing Lock on a file someone else has
 * locked, or Favourite unpressed on a favourite, would be a guess. A customer toggle whose state
 * comes from elsewhere is not affected.
 */
const VIEWER_READ_STATE_ACTIONS: ReadonlySet<string> = new Set([
  'app.headerActions.favorite',
  'app.headerActions.subscribe',
  'app.headerActions.lock',
  'app.headerActions.unlock',
]);

/**
 * The handlers the selection bar registers act on `SelectionService.targets()` — the page's checked
 * or active rows — and not on the context's document, so run from the viewer they would act on the
 * row that opened it rather than on the file on screen. An entry that names one through `action`
 * is not offered in the viewer (Compare, Download zip and Add to collection are left out already),
 * unless the viewer does that handler's work itself on the file on screen:
 * {@link VIEWER_DOCUMENT_HANDLERS}.
 */
const SELECTION_HANDLER_PREFIX = 'app.bulkActions.';

/**
 * The selection handlers the viewer does the work of itself, on the file on screen, and says the
 * result of in its note — the header entry stays where the header puts it and is hidden where the
 * header hides it, because it is resolved with the header's rules. The selection bar and Browse's
 * header still run the registered handler.
 *
 * - Add to Clipboard (`app.bulkActions.addToClipboard`): `addClipboardDocs`, the selection bar's
 *   own implementation, with the same messages (NXSAT-868). While the file on screen is on the
 *   clipboard the entry is Remove from Clipboard instead (`viewer.removeFromClipboard`), in the same
 *   place, as the document page's toolbar swaps the two (NXSAT-908).
 */
export const VIEWER_DOCUMENT_HANDLERS: ReadonlySet<string> = new Set([
  'app.bulkActions.addToClipboard',
]);

/**
 * Add to collection's selection handler, whose work the viewer also does itself on the file on
 * screen: the application's picker, opened for that file (`ViewerDocumentActions.addToCollection`).
 * Offered only while the application has registered the picker
 * (`VIEWER_ADD_TO_COLLECTION_DIALOG_ID`); the selection bar and Browse's header still run the
 * registered handler, on their targets.
 */
const VIEWER_COLLECTION_HANDLER = 'app.bulkActions.addToCollection';

/**
 * Entries the viewer answers with a screen over itself, so the file stays on screen under it: the
 * viewer's own handler runs ahead of a page's packaged one, which would leave the viewer (Browse's
 * Permissions and History open the document page). A customer's handler (`ExtensionActionRegistry.register`)
 * still runs instead.
 */
const VIEWER_OWN_SCREEN_HANDLERS: ReadonlySet<string> = new Set([
  'app.headerActions.permissions',
  'app.headerActions.history',
]);

/** The More actions entries' groups, kept apart from the viewer's own `screen`, `file`, `panel`. */
const MENU_GROUP_PREFIX = 'header.';

/** The uids the clipboard holds now. */
function clipboardUidSet(): ReadonlySet<string> {
  return new Set(readClipboardDocs().map((doc) => doc.uid));
}

/** The path of a router URL, without its query or fragment. */
function urlPath(url: string): string {
  return url.split(/[?#]/, 1)[0];
}

/**
 * The full-screen viewer for Nuxeo documents, hosted once at the application shell: it renders
 * `nxs-viewer` while `NxsViewerLauncher` has a session open, so every list page opens it the same
 * way, with `launcher.open()`.
 *
 * - **Title bar**: `nxs-viewer-title-bar`, with the file's location, name and type, Previous and
 *   Next file, Full screen, Copy link, Download, Print, the Properties toggle, More actions and
 *   Close preview. At 720px or narrower Full screen, Copy link and Print move into More actions.
 *   For an external share recipient there is no location, no Previous or Next file, no Copy
 *   link, no More actions and no Close preview (NXSAT-931); the Properties panel is read-only for everyone.
 * - **Print** (`ViewerPrint`): the PDF's pages (an Office file's `pdf` rendition) or the picture,
 *   alone, never the application around it. Disabled, as Download is without a file, for a video, a
 *   file the stage cannot show, and while the file loads. A print still being prepared is cancelled
 *   when the user steps to another file, closes the viewer or presses Print again; once the browser
 *   has been asked to print, it is left to finish.
 * - **More actions**: the page header's `headerActions` for the file on screen, resolved against
 *   it with the same rules, labels, groups and toggle states as Browse's header (`nxsHeaderActionEntries`),
 *   less {@link VIEWER_MENU_EXCLUDED_ACTIONS} and the selection bar's handlers. Each entry runs
 *   through `ExtensionActionRegistry` with the file as the context's document, except Add to
 *   Clipboard, whose handler acts on the selection: the viewer adds the file on screen itself
 *   ({@link VIEWER_DOCUMENT_HANDLERS}) and names it in its note; and Information, which opens the
 *   viewer's Properties panel ({@link VIEWER_PROPERTIES_ACTIONS}). A handler registered for
 *   an entry answers first — a customer's, or the page's own, as Browse registers the packaged
 *   handlers while it is mounted. Without one the viewer runs its own (`ViewerDocumentActions`):
 *   the header's document actions on the file on screen, so the menu is Browse's from every page
 *   that opens the viewer (the dashboard, Search, Favorites, Recently viewed, the Clipboard,
 *   Collections). An entry that nothing would run is not offered.
 * - **After an action**: the viewer listens to `DocumentChanges`. A changed document is read again,
 *   so a new name, lock or favourite shows at once and the menu's toggles follow; a removed one
 *   (moved to the trash) is dropped from the files the viewer steps through, and the viewer shows
 *   the next file, else the previous, else closes. A navigation to another page (Start Process and
 *   Manage Versions open the document page) closes the viewer. Permissions opens the file's
 *   Permissions screen over the viewer, which Back closes, leaving the viewer as it was.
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
    NxsBannerComponent,
    NxsPropertiesPanelComponent,
    NxsSpinnerComponent,
    NxsViewerComponent,
    NxsViewerBannerDirective,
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
  // The viewer's own MatDialog, so the dialogs opened from it close when its session ends.
  providers: [
    provideNxsToast(),
    ViewerDialogs,
    { provide: MatDialog, useExisting: ViewerDialogs },
    ViewerDocumentActions,
  ],
})
export class ViewerHostComponent {
  private readonly launcher = inject(NxsViewerLauncher);
  private readonly detail = inject(DocumentDetailService);
  private readonly fileActions = inject(DocumentActionsService);
  private readonly clipboard = inject(Clipboard);
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly dialogs = inject(ViewerDialogs);
  private readonly extensions = inject(AppExtensionsService);
  private readonly ruleContext = inject(ExtensionRuleContextService);
  private readonly actionRegistry = inject(ExtensionActionRegistry);
  private readonly changes = inject(DocumentChanges);
  private readonly printer = inject(ViewerPrint);
  private readonly documentActions = inject(ViewerDocumentActions);

  /**
   * The uids on the clipboard, read again whenever it changes here (`clipboard-changed`: the
   * viewer, the selection bar, the Clipboard drawer) or in another tab (`storage`), so the menu
   * offers Add or Remove for what the clipboard holds now.
   */
  private readonly clipboardUids = signal<ReadonlySet<string>>(clipboardUidSet());
  private readonly router = inject(Router);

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
    if (index < 0) return null;
    return session.page === undefined
      ? { id: session.id, files, index }
      : { id: session.id, files, index, page: session.page };
  });

  private readonly viewer = viewChild(NxsViewerComponent);
  private readonly injector = inject(Injector);

  /**
   * The page a link asked for, while the file it opened on waits for its page count: taken once the
   * stage has made out the file, and dropped when the user steps to another file first.
   */
  private readonly startPage = linkedSignal<
    HostSession | null,
    { readonly uid: string; readonly page: number } | null
  >({
    source: this.session,
    computation: (session) => {
      const uid = session?.files[session.index]?.uid;
      return session?.page && uid ? { uid, page: session.page } : null;
    },
  });

  /** The session's files that were removed while it was open (moved to the trash, say). */
  private readonly removed = linkedSignal<HostSession | null, ReadonlySet<string>>({
    source: this.session,
    computation: () => new Set<string>(),
  });

  /** The files the viewer steps through: the session's, less those removed since it opened. */
  protected readonly files = computed<readonly NuxeoDocument[]>(() => {
    const session = this.session();
    const removed = this.removed();
    return session ? session.files.filter((file) => !removed.has(file.uid)) : [];
  });

  /** The file on screen; back to the session's own each time a session opens. */
  protected readonly index = linkedSignal(() => this.session()?.index ?? 0);

  /** Open each time a session opens, as the viewer opens with it; then the user's. */
  protected readonly propertiesOpen = linkedSignal(() => {
    this.session();
    return true;
  });

  /** The file at `index`, as the page listed it. */
  protected readonly file = computed<NuxeoDocument | null>(
    () => this.files()[this.index()] ?? null,
  );

  private readonly shown = signal<ShownFile | null>(null);
  /** Bumped when an action changed the file on screen, so it is read again. */
  private readonly reread = signal(0);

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

  /**
   * The file on screen as it stands now: read in full when that has arrived (again after an action
   * changed it), else as listed. The title bar's name and location and the Properties panel follow
   * it, so a rename or a move shows at once; the stage keeps `document`, so it is not reloaded.
   */
  protected readonly current = computed<NuxeoDocument | null>(() => {
    const shown = this.shown();
    const file = this.file();
    if (!file) return null;
    return (shown && shown.file === file ? (shown.full ?? shown.doc) : null) ?? file;
  });

  /**
   * Whether the file on screen is being read in full: the first read, and a read again after an
   * action, whose answer may change the toggles' state. Not once the read has answered or failed.
   */
  private readonly reading = computed(() => {
    const shown = this.shown();
    return !shown || shown.file !== this.file() || !!shown.pending;
  });

  /**
   * The last full read of the file on screen failed — the first, or a read again after an action —
   * so the state the toggles show is not known: an earlier read's is from before the action. The
   * menu leaves {@link VIEWER_READ_STATE_ACTIONS} out rather than show a state it does not know.
   * The read is tried again when an action changes the file, and each time the user steps back
   * onto it.
   */
  private readonly stateUnknown = computed(() => {
    const shown = this.shown();
    return !!shown && shown.file === this.file() && !!shown.failed;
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

  /**
   * An external share recipient, a `transient/` principal (`app.rules.isExternalUser`), sees the one
   * file shared with them (NXSAT-931): no More actions, whose entries (Add to collection, Start
   * Process, Share and the rest) act on a repository the read-only recipient cannot change; no
   * Copy link, as the address carries no token and would open for no one else; no location, as
   * they can open none of its folders; and no Previous or Next file. Nor does it close, from Close preview or Escape: the recipient has no page of the app to
   * go back to, and closing left them on the document page behind it, with its tabs, location and
   * inline preview. Escape still leaves full screen. Presentation only: Nuxeo refuses what the
   * recipient may not do whatever the viewer offers.
   */
  protected readonly external = computed(() =>
    this.extensions.evaluateRule({ type: 'app.rules.isExternalUser' }, this.ruleContext.context()),
  );

  /**
   * The copied link of the file on screen, at its page, for a session expiry to save
   * (`ViewerOpenLink`). None for an external share recipient, whose sign-in is the link's own.
   */
  private readonly openAddress = computed<string | null>(() => {
    if (!this.session() || this.external()) return null;
    // The file stepped to, not the one read in full before it, which lags until the next read.
    const doc = this.file();
    if (!doc) return null;
    // A link's page the viewer has not gone to yet (the file still loading): that page, not page 1.
    const start = this.startPage();
    if (start?.uid === doc.uid) return viewLinkUrl(doc.uid, start.page);
    return viewLinkUrl(doc.uid, this.paged() ? this.viewer()?.currentPage() : null);
  });

  protected readonly location = computed(() => {
    const doc = this.current();
    return doc && !this.external() ? viewerLocation(doc) : [];
  });

  protected readonly versionLabel = computed(() => {
    const doc = this.current();
    return doc ? nxsVersionLabel(doc) : '';
  });

  /** The uid of a Restore from the trash in flight. */
  private readonly restoring = signal<string | null>(null);

  /**
   * Whether the file on screen is one nobody changes from here: a file in the trash (NXSAT-933) or
   * a version (NXSAT-934). The viewer then offers only its own actions, which read the file, and no
   * More actions menu. Presentation only: Nuxeo refuses a change to either, whatever is offered.
   */
  private readonly readOnly = computed(() => {
    const doc = this.current();
    return doc?.isTrashed === true || doc?.isVersion === true;
  });

  /**
   * The banner under the title bar, or `null`: "This file is in the trash", with Restore for a user
   * who may write the file (NXSAT-933), or which version is on screen (NXSAT-934).
   */
  protected readonly notice = computed<ViewerNotice | null>(() => {
    this.strings();
    // The full read once it has arrived, which carries the user's permissions; the listed entry
    // before, which offers no Restore.
    const doc = this.current();
    if (!doc) return null;
    const t = (key: string, params?: Record<string, string>) =>
      this.translate.instant(`shared-ui.viewer-host.${key}`, params) as string;
    if (doc.isTrashed === true) {
      const actions: NxsBannerAction[] =
        canWriteDocument(doc) && !this.external()
          ? [
              {
                label: t('restore'),
                icon: 'restore',
                emphasis: 'outlined',
                // Any restore in flight, as `restore` takes one at a time: another file's included.
                disabled: this.restoring() !== null,
                cssClass: 'lib-viewer-host__restore',
                press: () => this.restore(doc),
              },
            ]
          : [];
      return { message: t('in-trash'), actions };
    }
    if (doc.isVersion === true) {
      return { message: t('viewing-version', { version: nxsVersionLabel(doc) }), actions: [] };
    }
    return null;
  });

  /** On a published copy, the uid of the document it was published from (`publishedSourceUid`). */
  private readonly sourceUid = computed(() => publishedSourceUid(this.current()));

  /**
   * The source of the file on screen as read by the user, with the uid it was read for. Read once
   * per source, not again when the file is re-read; stepping to another file drops a read still
   * on its way.
   */
  private readonly sourceRead = toSignal(
    toObservable(this.sourceUid).pipe(
      switchMap((uid) =>
        uid ? this.detail.getPublishedSource(uid).pipe(map((doc) => ({ uid, doc }))) : of(null),
      ),
    ),
    { initialValue: null },
  );

  /**
   * The Properties panel's Source document link: on a published copy whose source the user can
   * read, and only then. `getPublishedSource` answers `null` for a source the user may not read
   * (or one deleted or in the trash), so no link leads to an error and its name is not shown.
   */
  protected readonly source = computed<NxsPanelSource | null>(() => {
    const read = this.sourceRead();
    if (!read?.doc || read.uid !== this.sourceUid()) return null;
    return { uid: read.doc.uid, title: read.doc.title };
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
      print: t('print'),
      properties: t('properties'),
    };
  });

  /** Whether the file on screen has a main file to download. */
  private readonly canDownload = computed(() => {
    const doc = this.document();
    return doc !== null && viewerMainFile(doc) !== null;
  });

  /** Whether the file on screen can be printed now: see `viewerCanPrint`. */
  private readonly canPrint = computed(() => viewerCanPrint(this.document(), this.layout()));

  /**
   * The rule context the More actions menu is resolved and run against: the shell's, with the file
   * on screen as the one focused document, read in full when that has arrived. Its flags are the
   * ones Browse's header publishes for its target — favourite, subscribed, locked, and
   * `busy.target` until the full read is in, so the toggles are not offered half-known, and while a
   * favourite, lock or subscription change is in flight (`DocumentChanges.inFlight`): Browse's
   * handlers refuse a second one until the first has finished.
   */
  private readonly menuContext = computed<ExtensionRuleContext | null>(() => {
    const doc = this.current();
    if (!doc) return null;
    const subscriptions = doc.contextParameters?.['subscribedNotifications'];
    return {
      ...this.ruleContext.context(),
      document: doc,
      selection: [],
      selectionCount: 1,
      flags: {
        favorite: doc.contextParameters?.favorites?.isFavorite === true,
        subscribed: Array.isArray(subscriptions) && subscriptions.length > 0,
        locked: !!(doc.lockOwner || doc.lockCreated),
        'busy.target': this.reading() || this.changes.inFlight().size > 0,
      },
    };
  });

  /**
   * The More actions menu: the `headerActions` slot resolved for the file on screen and mapped as
   * Browse's header maps it, so a manifest change applies to both, then narrowed to what the viewer
   * offers (`offered`). Every entry goes in the menu, whatever its `overflow`: the viewer's row is
   * its own. The groups keep their dividers, under a prefix that keeps them apart from the row's.
   */
  private readonly menu = computed<ViewerMenu | null>(() => {
    this.strings();
    const context = this.menuContext();
    if (!context) return null;
    const resolved = this.extensions.resolve<ExtensionActionDescriptor>(
      EXTENSION_SLOTS.headerActions,
      context,
    );
    const mapped = nxsHeaderActionEntries(resolved, (action) => {
      const pressed = this.extensions.evaluatePressed(
        action,
        context,
        nxsHeaderActionPressed(action.id, context, false),
      );
      return {
        label: descriptorLabel(action, (key) => this.translate.instant(key) as string),
        disabled: !this.extensions.evaluateRule(action.enabledRule, context),
        ...(pressed === undefined ? {} : { pressed }),
      };
    });
    const descriptors: ExtensionActionDescriptor[] = [];
    const entries: NxsToolbarAction[] = [];
    const stateUnknown = this.stateUnknown();
    const onClipboard = context.document ? this.clipboardUids().has(context.document.uid) : false;
    resolved.forEach((descriptor, at) => {
      if (!this.offered(descriptor)) return;
      const { group, ...entry } = mapped[at];
      if (stateUnknown && VIEWER_READ_STATE_ACTIONS.has(descriptor.id)) return;
      descriptors.push(descriptor);
      // Add to Clipboard's place, group and rule; Remove from Clipboard while the file is on it.
      const removes =
        onClipboard && VIEWER_DOCUMENT_HANDLERS.has(descriptor.action ?? descriptor.id);
      entries.push({
        ...entry,
        ...(removes
          ? {
              id: VIEWER_HOST_ACTION_IDS.removeFromClipboard,
              label: this.translate.instant('action.toolbar-remove-from-clipboard') as string,
              icon: 'content_paste_off',
            }
          : {}),
        overflow: true,
        ...(group ? { group: `${MENU_GROUP_PREFIX}${group}` } : {}),
      });
    });
    return { context, descriptors, entries };
  });

  /**
   * The bar's actions for each full-screen and Properties state, made once per labels, file and
   * menu, so the toolbar is handed the same list from one change detection to the next.
   */
  private readonly actionSets = computed(() => {
    const labels = this.labels();
    const canDownload = this.canDownload();
    const canPrint = this.canPrint();
    const external = this.external();
    // A recipient gets the viewer's own actions only (see `external`), and so does a file in the
    // trash or a version (see `readOnly`).
    const menu = external || this.readOnly() ? [] : (this.menu()?.entries ?? []);
    const make = (fullscreen: boolean, propertiesOpen: boolean): readonly NxsToolbarAction[] => [
      {
        id: VIEWER_HOST_ACTION_IDS.fullscreen,
        label: fullscreen ? labels.exitFullscreen : labels.fullscreen,
        icon: fullscreen ? 'exit_fullscreen' : 'fullscreen',
        group: 'screen',
        pressed: fullscreen,
      },
      ...(external
        ? []
        : [
            {
              id: VIEWER_HOST_ACTION_IDS.copyLink,
              label: labels.copyLink,
              icon: 'url',
              group: 'file',
            },
          ]),
      {
        id: VIEWER_HOST_ACTION_IDS.download,
        label: labels.download,
        icon: 'download',
        group: 'file',
        disabled: !canDownload,
      },
      {
        id: VIEWER_HOST_ACTION_IDS.print,
        label: labels.print,
        icon: 'printer',
        group: 'file',
        disabled: !canPrint,
      },
      {
        id: VIEWER_HOST_ACTION_IDS.properties,
        label: labels.properties,
        icon: 'thumbnails',
        iconRotation: 270,
        group: 'panel',
        pressed: propertiesOpen,
      },
      ...menu,
    ];
    return new Map<string, readonly NxsToolbarAction[]>([
      ['00', make(false, false)],
      ['01', make(false, true)],
      ['10', make(true, false)],
      ['11', make(true, true)],
    ]);
  });

  /** Which file of which session a print is for; a print is cancelled when it changes. */
  private readonly printKey = computed(() => {
    const file = this.file();
    return `${this.session()?.id ?? ''}\u0000${file?.uid ?? ''}`;
  });

  /** The print being prepared, until the browser has been asked to print. */
  private printing: Subscription | null = null;

  /** What is read: the file on screen, again each time an action changed it. */
  private readonly readKey = computed(() => ({ file: this.file(), reread: this.reread() }));

  constructor() {
    this.destroyRef.onDestroy(inject(ViewerOpenLink).provide(this.openAddress));
    // A dialog opened from the viewer belongs to its session: when the session ends or another
    // replaces it (sign-out, session expiry, a menu entry leading to another page), it closes,
    // so none stays over what comes next with the last session's file.
    let sessionId: number | undefined;
    effect(() => {
      const id = this.session()?.id;
      if (id === sessionId) return;
      const ended = sessionId !== undefined;
      sessionId = id;
      if (ended) untracked(() => this.dialogs.closeOwn());
    });
    // Read again for each session too, so a write that told no one is not missed.
    effect(() => {
      if (this.session()?.id === undefined) return;
      untracked(() => this.clipboardUids.set(clipboardUidSet()));
    });
    this.destroyRef.onDestroy(watchClipboard(() => this.clipboardUids.set(clipboardUidSet())));
    toObservable(this.readKey)
      .pipe(
        switchMap(({ file }) => {
          if (!file) return of(null);
          // Read again for the same file: the stage keeps what it shows, and the last full read
          // stands until the new one arrives.
          const held = this.shown();
          const before = held && held.file === file ? held : null;
          // Kept only when it is what the stage needs: a full read, or a listing with the stage's
          // schemas. A listing without them, shown because the first read failed, is replaced by
          // the read that succeeds, or the stage would say "No preview" of it for good.
          const kept =
            before?.doc && (before.doc === before.full || !viewerNeedsFullDocument(before.doc))
              ? before.doc
              : null;
          const stageDoc = kept ?? (viewerNeedsFullDocument(file) ? null : file);
          // With its ancestors' titles, for the title bar's location: the full read replaces the
          // listing, which may have carried them.
          return this.detail.getFullDocument(file.uid, { breadcrumb: true }).pipe(
            map((full): ShownFile => ({ file, doc: stageDoc ?? full, full })),
            // Read as listed: the stage then offers what it can, or its no-preview message.
            catchError(() =>
              of<ShownFile>({
                file,
                doc: stageDoc ?? file,
                full: before?.full ?? null,
                failed: true,
              }),
            ),
            startWith<ShownFile>({
              file,
              doc: stageDoc,
              full: before?.full ?? null,
              pending: true,
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((shown) => this.shown.set(shown));

    // A print still being prepared is for the file on screen in this session: stepping, closing
    // the viewer or a new session cancels it, before the browser is asked to print anything.
    toObservable(this.printKey)
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.cancelPrint());

    this.changes.changes.pipe(takeUntilDestroyed()).subscribe((change) => {
      if (change.kind === 'removed') this.drop(change.uid);
      else if (change.kind === 'updated' && change.uid === this.file()?.uid) {
        this.reread.update((count) => count + 1);
      }
    });

    // A link's page, once the stage knows how many pages the file has: past the last, or for a
    // file without pages, it stays at page 1. After the render that gives the viewer the count,
    // or the viewer would clamp the page to the one it knew before.
    effect(() => {
      const start = this.startPage();
      const file = this.file();
      const layout = this.layout();
      if (!start) return;
      untracked(() => {
        if (file?.uid !== start.uid) {
          this.startPage.set(null);
          return;
        }
        if (!layout || layout.state === 'loading') return;
        this.startPage.set(null);
        if (!layout.paged || start.page < 2 || start.page > layout.pageCount) return;
        const sessionId = this.session()?.id;
        afterNextRender(
          () => {
            if (this.session()?.id !== sessionId || this.file()?.uid !== start.uid) return;
            this.viewer()?.goToPage(start.page);
          },
          { injector: this.injector },
        );
      });
    });

    // Start Process and Manage Versions take the user to the document's page; the
    // viewer does not stay open over it, nor over any other page a menu entry leads to.
    let path = urlPath(this.router.url);
    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe((event) => {
        const next = urlPath(event.urlAfterRedirects);
        const session = this.session();
        if (next !== path && session) this.launcher.close(session.id);
        path = next;
      });
  }

  /**
   * Whether the viewer offers a header action: not one it leaves out, not one that runs a selection
   * handler, and only while something would run it — a handler registered for it (a customer's, or
   * the page's own, as Browse's), or the viewer's own document actions (`ViewerDocumentActions`),
   * which do the header's document actions on the file on screen from any page. An entry that
   * neither answers (a customer's descriptor whose handler is not loaded) is not offered.
   */
  private offered(descriptor: ExtensionActionDescriptor): boolean {
    if (VIEWER_MENU_EXCLUDED_ACTIONS.has(descriptor.id)) return false;
    // The viewer does this itself, whatever the page registers.
    if (VIEWER_PROPERTIES_ACTIONS.has(descriptor.id)) return true;
    const handler = descriptor.action ?? descriptor.id;
    // Add to Clipboard and Add to collection: the viewer does that work itself too.
    if (VIEWER_DOCUMENT_HANDLERS.has(handler)) return true;
    if (handler === VIEWER_COLLECTION_HANDLER) return this.documentActions.canAddToCollection();
    if (handler.startsWith(SELECTION_HANDLER_PREFIX)) return false;
    return this.actionRegistry.has(handler) || this.documentActions.handles(handler);
  }

  /**
   * A file of the session was removed: the viewer no longer steps onto it and, when it was on
   * screen, shows the next file (else the previous), or closes when it was the only one left.
   */
  private drop(uid: string): void {
    const session = this.session();
    const files = this.files();
    const at = files.findIndex((file) => file.uid === uid);
    if (!session || at < 0) return;
    if (files.length === 1) {
      this.launcher.close(session.id);
      return;
    }
    const index = this.index();
    this.removed.update((removed) => new Set([...removed, uid]));
    // The files after it move up one: the one on screen keeps its place unless it was after it, and
    // the last file's removal shows the one before.
    if (at < index || (at === index && index === files.length - 1)) this.index.set(index - 1);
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
      case VIEWER_HOST_ACTION_IDS.print: {
        const doc = this.document();
        if (doc) this.print(doc, bar);
        break;
      }
      case VIEWER_HOST_ACTION_IDS.properties:
        bar.toggleProperties();
        break;
      case VIEWER_HOST_ACTION_IDS.removeFromClipboard: {
        const doc = this.menu()?.context.document;
        if (doc) this.removeFromClipboard(doc, bar);
        break;
      }
      default:
        this.runMenuEntry(action, bar);
    }
  }

  /** A More actions entry: its descriptor's handler, run on the file on screen. */
  private runMenuEntry(action: NxsToolbarAction, bar: NxsViewerTitleBar): void {
    const menu = this.menu();
    const descriptor = menu?.descriptors.find((candidate) => candidate.id === action.id);
    if (!menu || !descriptor) return;
    if (VIEWER_PROPERTIES_ACTIONS.has(descriptor.id)) {
      if (!bar.propertiesOpen) bar.toggleProperties();
      return;
    }
    const handler = descriptor.action ?? descriptor.id;
    if (VIEWER_DOCUMENT_HANDLERS.has(handler)) {
      if (menu.context.document) this.addToClipboard(menu.context.document, bar);
      return;
    }
    if (handler === VIEWER_COLLECTION_HANDLER) {
      const doc = menu.context.document;
      const sessionId = this.session()?.id;
      if (doc) {
        this.documentActions.addToCollection(
          doc,
          () => this.session()?.id === sessionId && this.file()?.uid === doc.uid,
        );
      }
      return;
    }
    // Still the session, and the file, the action was asked for: closing the viewer, stepping to
    // another file or leaving the page ends the session or changes the file, while this host stays.
    const sessionId = this.session()?.id;
    const uid = menu.context.document?.uid;
    // A registered handler answers first, so a customer's (or the page's own) still wins; else the
    // viewer's own, which acts on the file on screen whatever page is behind it. For the entries
    // the viewer opens over itself, the page's packaged handler is passed over: Browse's
    // Permissions opens the document page, which would close the viewer (a customer's still wins).
    const viewerFirst =
      VIEWER_OWN_SCREEN_HANDLERS.has(handler) && !this.actionRegistry.hasOverride(handler);
    if (!viewerFirst && this.actionRegistry.execute(descriptor, menu.context)) return;
    const own = this.documentActions.handler(
      handler,
      () => this.session()?.id === sessionId && this.file()?.uid === uid,
    );
    if (own) {
      own.execute(menu.context);
      return;
    }
    bar.note(this.translate.instant('shared-ui.viewer-host.action-unavailable') as string);
  }

  /**
   * Add to Clipboard for the file on screen, not the page's selection: what the selection bar's
   * handler does with its targets, said in the viewer's note as Copy link is. When the file was
   * added, the note offers Undo (NXSAT-868, NXSAT-908); not when it was there already (added
   * elsewhere after the menu opened: a file on the clipboard is offered Remove instead), since Undo
   * would then take away what the user had put there before.
   */
  private addToClipboard(doc: NuxeoDocument, bar: ViewerNote): void {
    const added = addClipboardDocs([
      { uid: doc.uid, title: doc.title, ...(doc.type ? { type: doc.type } : {}) },
    ]);
    // NXSAT-868's single-file wording, the file named through a translation parameter: the note
    // shows it as text, never as markup. Storage refusing it is said too, not claimed as added.
    const name = { name: doc.title };
    if (added === null || added === 0) {
      const key =
        added === null
          ? 'shared-ui.viewer-host.not-added-to-clipboard'
          : 'shared-ui.viewer-host.already-on-clipboard';
      bar.note(this.translate.instant(key, name) as string);
      return;
    }
    bar.note(this.translate.instant('shared-ui.viewer-host.added-to-clipboard', name) as string, {
      label: this.translate.instant('shared-ui.viewer-host.undo') as string,
      accessibleName: this.translate.instant(
        'shared-ui.viewer-host.undo-add-to-clipboard',
        name,
      ) as string,
      run: () => this.undoAddToClipboard(doc, bar),
    });
  }

  /** Undo after Add to Clipboard: takes that file off the clipboard again and says so. */
  private undoAddToClipboard(doc: NuxeoDocument, bar: ViewerNote): void {
    this.removeFromClipboard(doc, bar);
  }

  /**
   * Remove from Clipboard, from More actions or Undo: takes the file on screen off the clipboard and
   * says so. A file someone took off meanwhile (the Clipboard drawer) is off all the same.
   */
  private removeFromClipboard(doc: NuxeoDocument, bar: ViewerNote): void {
    const removed = removeClipboardDoc(doc.uid);
    const key =
      removed === null
        ? 'shared-ui.viewer-host.not-removed-from-clipboard'
        : 'shared-ui.viewer-host.removed-from-clipboard';
    bar.note(this.translate.instant(key, { name: doc.title }) as string);
  }

  /** Prints the file on screen alone; a failure is said in the viewer's note. */
  protected print(doc: NuxeoDocument, bar: ViewerNote): void {
    const layout = this.layout();
    if (!layout) return;
    this.cancelPrint();
    // Asked again, synchronously, just before the browser is asked to print: the cancellation on a
    // step or a close (below) runs at the next change detection, which a fast print can outrun.
    const key = this.printKey();
    this.printing = this.printer
      .print(doc, layout, () => this.printKey() === key)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        complete: () => (this.printing = null),
        error: () => {
          this.printing = null;
          bar.note(this.translate.instant('shared-ui.viewer-host.print-failed') as string);
        },
      });
  }

  /**
   * Cancels the print being prepared, if any. Once the browser has been asked to print, the print
   * has completed and is no longer held here, so the sheets its dialog uses are not taken away.
   */
  private cancelPrint(): void {
    this.printing?.unsubscribe();
    this.printing = null;
  }

  /**
   * Restores the trashed file on screen. The file is read again once Nuxeo has it back, so the
   * banner goes and the actions come back; the viewer's note says how it went, unless the viewer has
   * moved to another file or session meanwhile, where it would be said of the wrong file. The change
   * is announced either way, so every page showing the file reads it again.
   */
  private restore(doc: NuxeoDocument): void {
    if (this.restoring()) return;
    this.restoring.set(doc.uid);
    const name = doc.title || doc.uid;
    const session = this.session()?.id;
    const stillOnIt = () => this.session()?.id === session && this.file()?.uid === doc.uid;
    this.detail
      .restoreFromTrash(doc.uid)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.restoring.set(null);
          this.changes.updated(doc.uid);
          if (!stillOnIt()) return;
          this.viewer()?.note(
            this.translate.instant('shared-ui.viewer-host.restored', { name }) as string,
          );
        },
        error: () => {
          this.restoring.set(null);
          if (!stillOnIt()) return;
          this.viewer()?.note(
            this.translate.instant('shared-ui.viewer-host.restore-failed', { name }) as string,
          );
        },
      });
  }

  /**
   * The file on screen's address on the clipboard, said in the viewer's note. From the file as
   * read in full: a search result is listed without its properties, and its link depends on them.
   * A file with pages is linked at the page on screen, so the link opens there; not its zoom,
   * rotation or Properties panel.
   */
  protected copyLink(bar: ViewerLinkBar): void {
    const file = this.current();
    if (!file) return;
    const page = this.paged() ? bar.page : null;
    const copied = this.clipboard.copy(this.fileActions.documentLink(file, page));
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
    // An external recipient's viewer is the page (see `external`).
    if (this.external()) return;
    this.launcher.close(sessionId);
  }

  /**
   * Opens a published copy's source on its document page, as Browse opens a document, and closes
   * the viewer. The route listener closes it only when the path changes, so a copy previewed over
   * its own source's page (from the Clipboard drawer, say) is closed here once the navigation ends.
   */
  protected openSource(source: NxsPanelSource): void {
    const session = this.session();
    void this.router.navigate(['/doc', source.uid]).then(() => {
      if (session && this.session()?.id === session.id) this.launcher.close(session.id);
    });
  }
}
