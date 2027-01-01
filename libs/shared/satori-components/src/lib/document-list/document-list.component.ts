import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Directionality } from '@angular/cdk/bidi';
import { Overlay, type OverlayRef } from '@angular/cdk/overlay';
import { ComponentPortal } from '@angular/cdk/portal';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterEveryRender,
  booleanAttribute,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  model,
  numberAttribute,
  output,
  signal,
  untracked,
  viewChild,
  type TemplateRef,
} from '@angular/core';
import { outputToObservable, takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule, type MatCheckboxChange } from '@angular/material/checkbox';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule, MatMenuTrigger } from '@angular/material/menu';
import { MatSortModule, type Sort } from '@angular/material/sort';
import { MatTableModule } from '@angular/material/table';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { merge, Subject, takeUntil, type Observable, type Subscription } from 'rxjs';
import { ExtensionOutletComponent } from '@nuxeo/satori-platform/extensions';
import {
  DocTypeLabelPipe,
  NON_CONTENT_DOCUMENT_TYPES,
  SelectionMessageService,
  avatarColor,
  docTypeIcon,
  documentFileIcon,
  isFolderishDocument,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';

import { NxsActionMenuComponent, type NxsMenuAction } from '../action-menu/action-menu.component';
import { NxsAvatarComponent } from '../avatar/avatar.component';
import { NxsColumnFilterComponent } from '../column-filter/column-filter.component';
import {
  nxsColumnFilterActive,
  type NxsColumnFilterDefinition,
  type NxsColumnFilterOption,
  type NxsColumnFilterValue,
} from '../column-filter/column-filter.model';
import {
  NxsColumnPickerComponent,
  type NxsPickableColumn,
} from '../column-picker/column-picker.component';
import { NxsEmptyStateComponent } from '../empty-state/empty-state.component';
import { NxsErrorStateComponent } from '../error-state/error-state.component';
import type { NxsErrorStatus } from '../error-state/error-status';
import { NxsFileDropTracker } from '../file-drop';
import type { NxsHeadingLevel } from '../heading-level';
import { NxsPagerComponent } from '../pager/pager.component';
import { NXS_PRIMITIVE_IDS, type NxsAvatarColor } from '../primitives';
import { NxsSpinnerComponent } from '../spinner/spinner.component';
import { NxsTagComponent } from '../tag/tag.component';
import { NxsToastService, provideNxsToast } from '../toast/toast.service';
import { NxsThumbnailComponent } from '../thumbnail/thumbnail.component';
import { nxsDocumentName, nxsVisibleText } from '../visible-text';

/** One column of a document list. */
export interface NxsDocumentListColumn {
  /**
   * What the column shows. `title`, `type`, `modified`, `lastContributor`, `created`, `author`,
   * `state`, `version`, `nature`, `coverage` and `subjects` are the packaged columns; any other key
   * is read as a Nuxeo property of that name, such as `dc:source`.
   */
  readonly key: string;
  /** The header, already translated. */
  readonly label: string;
  /**
   * Whether the header sorts. Only set it for a key the listing's source can sort by on the server:
   * the list never sorts a page itself. A column that cannot sort has a plain header.
   */
  readonly sortable?: boolean;
  /**
   * The filters the column's header offers, each a funnel beside the label. The table shows the box
   * and reports the values in `filters`; the host filters the rows, because the table holds one
   * page of them and does not know the endpoint they come from.
   */
  readonly filters?: readonly NxsColumnFilterDefinition[];
}

/** The server-side order a list is in: a column's key and a direction. */
export interface NxsDocumentListSort {
  readonly key: string;
  readonly direction: 'asc' | 'desc';
}

/** What a page's cell template for a column is given: the row's document, the column and the row. */
export interface NxsDocumentListCellContext {
  /** The row's document. Bind it with `let-doc`. */
  readonly $implicit: NuxeoDocument;
  /** The column's key. */
  readonly key: string;
  /** The row's position on the page, from zero. */
  readonly index: number;
}

/** What a page's template for the content under a row's name is given. */
export interface NxsDocumentListNameDetailContext {
  /** The row's document. Bind it with `let-doc`. */
  readonly $implicit: NuxeoDocument;
  /** The row's position on the page, from zero. */
  readonly index: number;
}

/** A row's action, chosen from that row's menu. */
export interface NxsDocumentListRowAction {
  readonly action: NxsMenuAction;
  readonly document: NuxeoDocument;
}

/** The types that hold a file, whose icon goes by the file's extension. */
/** The `name` of the error a "Select all items" callback throws when there are more items than it will read. */
export const SELECT_ALL_LIMIT_ERROR = 'SelectAllLimitError';
/** The `name` of the error a "Select all items" callback throws when the results changed while it read them. */
export const SELECT_ALL_STALE_ERROR = 'SelectAllStaleError';

/**
 * How wide each column is in the design's grid (prototype `.list-row`): the name takes what is left,
 * a date 140px, a size 96px. A column it does not know shares the room, never narrower than 96px.
 */
const COLUMN_WIDTHS: Readonly<Record<string, string>> = {
  __select: '40px',
  // Never narrower than the name's header holds: the label, a funnel and the Type button (UX guide
  // v130, 144px) and the sort arrow, which the guide has no room for (16px and a 4px gap). Without
  // those 20px the Type button is cut off. When the columns do not fit, the list scrolls sideways
  // rather than squeeze it.
  title: 'minmax(164px, 1fr)',
  type: '120px',
  modified: '140px',
  created: '140px',
  size: '96px',
  lastContributor: '180px',
  author: '160px',
  __actions: '40px',
};
const OTHER_COLUMN_WIDTH = 'minmax(96px, 1fr)';
/** The smallest a grid track gets: `40px` is 40, `minmax(164px, 1fr)` is 164. */
function trackMinimum(track: string): number {
  const match = /^(?:minmax\()?(\d+(?:\.\d+)?)px/.exec(track);
  return match ? Number(match[1]) : 0;
}
/** The columns a narrow list drops first: every one but the checkbox, the name, the size and the row menu. */
const DROPPED_FIRST = (key: string): boolean =>
  key !== '__select' && key !== 'title' && key !== 'size' && key !== '__actions';

const SELECT_COLUMN = '__select';
const ACTIONS_COLUMN = '__actions';
/** What a row's controls are found by, to keep them out of the Tab sequence. */
const FOCUSABLE = 'a[href], button, input, select, textarea, [tabindex]';
/** The same, scoped to the body rows: each alternative on its own, or the header is caught too. */
const ROW_CONTROLS = FOCUSABLE.split(',')
  .map((selector) => `tr.nxs-document-list__row ${selector.trim()}`)
  .join(', ');

let nextId = 0;

/**
 * One page of documents as a table: sortable headers, selection, keyboard navigation and a pager,
 * with the loading, empty and error states in place of the rows.
 *
 * The server pages and sorts it. The list never sorts or slices what it is given: it shows the
 * page in `documents`, and asks for another order with `sortChange` and another page with
 * `pageChange`. A Material table with `MatSort`, not virtualised —
 * `docs/satori-components/decision-table-primitive.md`.
 *
 * One row is in the Tab sequence at a time. Arrow keys move between rows, Home and End go to the
 * first and last, Space selects, Shift extends a selection from the last row selected, Ctrl or
 * Cmd+A selects the page, and Enter opens. Inside a row, Right and Left move between its controls,
 * which never take a Tab stop of their own.
 */
@Component({
  selector: 'nxs-document-list',
  standalone: true,
  templateUrl: './document-list.component.html',
  styleUrl: './document-list.component.scss',
  imports: [
    DatePipe,
    DocTypeLabelPipe,
    ExtensionOutletComponent,
    MatButtonModule,
    MatCheckboxModule,
    MatIconModule,
    MatMenuModule,
    MatSortModule,
    MatTableModule,
    NgTemplateOutlet,
    NxsActionMenuComponent,
    NxsAvatarComponent,
    NxsColumnPickerComponent,
    NxsEmptyStateComponent,
    NxsErrorStateComponent,
    NxsPagerComponent,
    NxsSpinnerComponent,
    NxsTagComponent,
    NxsThumbnailComponent,
    TranslatePipe,
  ],
  providers: [provideNxsToast()],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'nxs-document-list',
    '[class.nxs-document-list--drag-over]': 'drop.over()',
    '(dragenter)': 'drop.enter($event)',
    '(dragover)': 'drop.overTarget($event)',
    '(dragleave)': 'drop.leave($event)',
    '(drop)': 'onDrop($event)',
    '(click)': 'onHostClick($event)',
  },
})
export class NxsDocumentListComponent {
  /** The page on screen, in the server's order. */
  readonly documents = input.required<readonly NuxeoDocument[]>();
  /** The columns, in order. The `title` column is the one that names each row. */
  readonly columns = input.required<readonly NxsDocumentListColumn[]>();
  /** The table's accessible name, already translated, such as "Contents of Invoices". */
  readonly label = input.required<string>();
  /**
   * What the list is showing: a folder's path, a collection's id. When it changes the list is
   * another one in the same component, so an open filter box or column chooser is closed and the
   * Undo a "Filters cleared" message offers no longer applies. Left empty, the list assumes it
   * keeps showing the same thing.
   */
  readonly contextKey = input('');
  /**
   * The filters applied, by filter key (a column's `filters[].key`). Two-way: Apply and Clear in a
   * header's box change it, and the host reads it to narrow the rows. A host that changes folders
   * or lists sets it back to `{}`, because filters belong to the list on screen.
   */
  readonly filters = model<Readonly<Record<string, NxsColumnFilterValue>>>({});
  /**
   * Fetches the choices of a checkbox-list filter, by the filter's key. It is a function the host
   * supplies, so the table never names an endpoint and every host asks its own. Without it a
   * checkbox-list filter shows no options.
   */
  readonly loadFilterOptions = input<
    ((key: string) => Observable<readonly NxsColumnFilterOption[]>) | null
  >(null);
  /**
   * Every column the user may show, with whether each is shown now. When set, the header ends with
   * a Choose visible columns button; without it there is none. The host decides what `columns`
   * holds from the keys {@link columnsChange} reports, and where the choice is kept.
   */
  readonly pickableColumns = input<readonly NxsPickableColumn[] | null>(null);
  /** The columns that cannot be switched off: the name, so no row is left unlabelled. */
  readonly requiredColumns = input<readonly string[]>(['title']);
  /** The keys Reset in the column chooser returns to. */
  readonly defaultColumns = input<readonly string[]>([]);
  /** Apply in the column chooser: the keys to show, in the columns' own order. */
  readonly columnsChange = output<readonly string[]>();
  /** The order the page is in, or `null` for the source's own order. */
  readonly sort = input<NxsDocumentListSort | null>(null);
  /** The selected documents' ids, on every page. Two-way: `[(selectedIds)]`. */
  readonly selectedIds = model<readonly string[]>([]);
  /** Shows the selection checkboxes. Accepts a bare attribute. */
  readonly selectable = input(true, { transform: booleanAttribute });
  /** The page on screen, from zero, as a number. Two-way: `[(pageIndex)]`. */
  readonly pageIndex = input(0, { transform: numberAttribute });
  /**
   * How many documents a full page holds, as a number. Two-way: `[(pageSize)]`; `pageSizeChange`
   * fires when the user picks another size in the pager.
   */
  readonly pageSize = input(50, { transform: numberAttribute });
  /** The user moved to this page. Half of `[(pageIndex)]`. */
  readonly pageIndexChange = output<number>();
  /** The user chose this page size. Half of `[(pageSize)]`. */
  readonly pageSizeChange = output<number>();
  /** What the list shows: the host's value until the user moves, then where they moved to. */
  protected readonly page = linkedSignal(() => this.pageIndex());
  protected readonly size = linkedSignal(() => this.pageSize());
  /**
   * The page sizes the pager's "Items per page" select offers, such as `[25, 50, 100]`. None, the
   * default, shows no select. The host loads on `pageChange`.
   */
  readonly pageSizeOptions = input<readonly number[]>([]);
  /** Every document across every page, or negative when the server did not count them. */
  readonly totalSize = input(-1, { transform: numberAttribute });
  /** Whether the server has another page. */
  readonly hasNextPage = input(false, { transform: booleanAttribute });
  /** Shows the loader in place of the rows. */
  readonly loading = input(false, { transform: booleanAttribute });
  /**
   * New rows are on their way and the ones shown stay: the list dims them and marks the table busy
   * for assistive technology. For a reload that should not take the table away (a new order or
   * page), where `loading` would replace it with the loader.
   */
  readonly busy = input(false, { transform: booleanAttribute });
  /** The status of the request that failed, mapped with `nxsErrorStatus()`, or `null`. */
  readonly error = input<NxsErrorStatus | null>(null);
  /**
   * What failed, already translated — "The folder could not be loaded". Shown for a server error
   * only: a 401, 403 or 404 keeps its own heading, so a refusal never reads as a breakage.
   */
  readonly errorHeading = input('');
  /** The empty state's heading, already translated. Blank says "Nothing here yet". */
  readonly emptyHeading = input('');
  /** An optional second line for the empty state, already translated. */
  readonly emptyMessage = input('');
  /** The level of the empty and error states' headings in the page outline. */
  readonly stateHeadingLevel = input<NxsHeadingLevel>(2);
  /** Each row's menu entries, by document id. A row with none has no menu. */
  readonly rowActions = input<Readonly<Record<string, readonly NxsMenuAction[]>>>({});
  /**
   * Cell content a page draws itself, by column key, for a column the packaged cells do not cover —
   * a size, say — or to replace one that they do. A column with no template here shows its packaged
   * cell, so a list given none renders exactly as it always has. A template for `title` replaces the
   * whole name cell, icon and button included.
   */
  readonly cellTemplates = input<Readonly<Record<string, TemplateRef<NxsDocumentListCellContext>>>>(
    {},
  );
  /**
   * Content drawn under each row's name, inside the name cell, such as the folder a file is in. The
   * name keeps its icon and its button; this sits beneath it. Its controls, like every control in a
   * row, are reached with the arrow keys and not with Tab. Blank, the default, adds nothing.
   */
  readonly nameDetail = input<TemplateRef<NxsDocumentListNameDetailContext> | null>(null);
  /**
   * Turns on the active row (design prototype). Clicking a row with nothing checked makes it the
   * active row instead of opening it (its name still opens it); focus moving to another row carries
   * the mark along; checking a row, clicking blank space or Escape clears it. Off, a click anywhere
   * on a row opens it.
   */
  readonly activeRow = input(false, { transform: booleanAttribute });
  /**
   * Tells whether a folder's name can open it. A folder the page cannot open (not in the Browse
   * tree) shows its name as plain text; a file's name always opens its preview. Without it, every
   * name is a link.
   */
  readonly folderOpens = input<((document: NuxeoDocument) => boolean) | null>(null);
  /**
   * How many AI suggestions a row's file has waiting for review. A row with some shows a sparkle
   * saying so. Without it, no sparkle.
   */
  readonly aiSuggestions = input<((document: NuxeoDocument) => number) | null>(null);
  /**
   * Gives the ids of every item across every page, which "Select all items" selects. Without it the
   * Selection scope menu offers this page only. The page knows how to ask for them: the list only
   * ever holds one page.
   */
  readonly selectAllItems = input<(() => Observable<readonly string[]>) | null>(null);
  /**
   * Shows the selection message ("N items selected on this page (Page X of Y).") and Clear
   * selection above the rows. A page whose app already shows the message elsewhere, as the app's
   * selection bar does, turns it off; the words are published either way to `SelectionMessageService`.
   */
  readonly showSelectionMessage = input(true, { transform: booleanAttribute });
  /** Accepts files dragged onto the list. Accepts a bare attribute. */
  readonly dropEnabled = input(false, { transform: booleanAttribute });
  /** What the list says while files are dragged over it, already translated. */
  readonly dropLabel = input('');

  /** The order asked for, or `null` when the user cleared it. The host fetches it. */
  readonly sortChange = output<NxsDocumentListSort | null>();
  /**
   * The user asked for another page, or another size, which starts again at page 0. `pageIndex` and
   * `pageSize` already hold the new values. The host fetches them.
   */
  readonly pageChange = output<number>();
  /** A row was opened: clicked, or Enter on it. */
  readonly open = output<NuxeoDocument>();
  /**
   * The row marked as the one the page acts on, or `null` when it was cleared. Only with
   * `activeRow`.
   */
  readonly activeRowChange = output<NuxeoDocument | null>();
  /**
   * A row, or a control in it, took keyboard focus. The page can show that file in its preview.
   * Hovering does not fire it.
   */
  readonly rowFocused = output<NuxeoDocument>();
  /** An entry of a row's menu was chosen. */
  readonly rowAction = output<NxsDocumentListRowAction>();
  /** Files were dropped on the list. Only while `dropEnabled`. */
  readonly filesDropped = output<readonly File[]>();
  /** Retry was pressed on a server error. */
  readonly retry = output<void>();

  protected readonly tagId = NXS_PRIMITIVE_IDS.tag;
  protected readonly avatarId = NXS_PRIMITIVE_IDS.avatar;
  protected readonly hintId = `nxs-document-list-hint-${nextId++}`;
  protected readonly selectColumn = SELECT_COLUMN;
  protected readonly actionsColumn = ACTIONS_COLUMN;
  protected readonly drop = new NxsFileDropTracker(() => this.dropEnabled());

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly announcer = inject(LiveAnnouncer);
  private readonly translate = inject(TranslateService);
  private readonly direction = inject(Directionality, { optional: true });
  private readonly translations = toSignal(
    merge(this.translate.onLangChange, this.translate.onTranslationChange),
    { initialValue: null },
  );

  /**
   * Each row's accessible name, for the row, its checkbox and its menu: its title, and, where
   * another document on the page has the same title, its place among them — so no two rows on a
   * page share a name. Titles that differ only in case or surrounding space read the same aloud,
   * so they count as the same.
   */
  private readonly accessibleNames = computed(() => {
    this.translations();
    const documents = this.documents();
    const same = (doc: NuxeoDocument) => this.rowName(doc).toLocaleLowerCase();
    const counts = new Map<string, number>();
    for (const doc of documents) counts.set(same(doc), (counts.get(same(doc)) ?? 0) + 1);
    const seen = new Map<string, number>();
    const names = new Map<string, string>();
    for (const doc of documents) {
      const name = this.rowName(doc);
      const count = counts.get(same(doc)) ?? 1;
      if (count === 1) {
        names.set(doc.uid, name);
        continue;
      }
      const index = (seen.get(same(doc)) ?? 0) + 1;
      seen.set(same(doc), index);
      names.set(
        doc.uid,
        this.translate.instant('satori-components.document-list.row-name-repeated', {
          name,
          index,
          count,
        }),
      );
    }
    return names;
  });

  /** The row in the Tab sequence. */
  protected readonly activeIndex = signal(0);
  /** The id of the row marked as active (`activeRow`), or `null`. */
  private readonly activeId = signal<string | null>(null);
  /** "Select all items" is fetching the ids of every page. */
  protected readonly selectingAll = signal(false);
  private readonly destroyRef = inject(DestroyRef);
  private pendingAll: Subscription | null = null;
  /** How many items "Select all items" selected, to see when the page changed the selection since. */
  private allCount = 0;
  private readonly scopeMenu = viewChild(MatMenuTrigger);
  private readonly selectionMessages = inject(SelectionMessageService);
  private readonly toast = inject(NxsToastService);
  /**
   * How the selection was made: `'page'` by Select this page, `'all'` by Select all items, `null`
   * for rows picked one by one. It picks the wording of the message, as in the design.
   */
  private readonly scope = signal<'page' | 'all' | null>(null);

  /** How many pages there are, or `null` when the server did not count the items. */
  protected readonly pageCount = computed((): number | null => {
    const total = this.totalSize();
    return total >= 0 ? Math.max(1, Math.ceil(total / this.size())) : null;
  });
  /** Whether there is more than one page: with a count, from it; without, from what is known. */
  protected readonly multiPage = computed(() => {
    const pages = this.pageCount();
    return pages !== null ? pages > 1 : this.page() > 0 || this.hasNextPage();
  });
  /** The header's Selection scope menu: with more than one page and something to select. */
  protected readonly hasScopeMenu = computed(() => this.selectable() && this.multiPage());
  protected readonly selectedCount = computed(() => this.selectedIds().length);
  /** How many of the selected rows are on the page on screen. */
  private readonly selectedOnThisPage = computed(() => {
    const onPage = new Set(this.pageIds());
    return this.selectedIds().filter((id) => onPage.has(id)).length;
  });
  /** The words beside a list of several pages: what is selected, and where. */
  protected readonly selectionMessage = computed(() => {
    // "Select all items" reads every page, which can take a while: say so, or it looks as if the
    // menu did nothing.
    if (this.selectingAll()) {
      return { key: 'satori-components.document-list.selecting-all', params: {} };
    }
    const count = this.selectedCount();
    if (!this.hasScopeMenu() || count === 0) return null;
    const pages = this.pageCount();
    const scope = this.scope();
    if (pages !== null && scope === 'all') {
      return { key: 'satori-components.document-list.selected-all', params: { count, pages } };
    }
    const onPage = this.selectedOnThisPage();
    // The page's own wording only while every selected row is on this page: a selection that also
    // holds rows from other pages says its full count, as that is what an action will act on.
    if (pages !== null && scope === 'page' && onPage > 0 && onPage === count) {
      return {
        key:
          onPage === 1
            ? 'satori-components.document-list.selected-page-one'
            : 'satori-components.document-list.selected-page-other',
        params: { count: onPage, page: this.page() + 1, pages },
      };
    }
    return {
      key:
        count === 1
          ? 'satori-components.document-list.selected-n-one'
          : 'satori-components.document-list.selected-n-other',
      params: { count },
    };
  });
  /** Where a Shift selection extends from, and what was selected before it began. */
  private anchor = 0;
  private rangeBase: ReadonlySet<string> = new Set();
  /** Whether Shift was held for the checkbox change that follows. */
  private shiftHeld = false;

  protected readonly selected = computed(() => new Set(this.selectedIds()));
  /** Sorted by Material's own header. A header with filters sorts through a button of its own, below. */
  protected readonly sortableColumns = computed(() =>
    this.columns().filter((c) => c.sortable && !c.filters?.length),
  );
  /** Sortable and filterable: the sort control and the funnels are siblings, not nested buttons. */
  protected readonly filteredSortableColumns = computed(() =>
    this.columns().filter((c) => c.sortable && !!c.filters?.length),
  );
  protected readonly plainColumns = computed(() => this.columns().filter((c) => !c.sortable));
  protected readonly filtersActive = computed(() =>
    Object.values(this.filters()).some((value) => nxsColumnFilterActive(value)),
  );
  protected readonly hasRowActions = computed(() =>
    this.documents().some((doc) => this.actionsFor(doc).length > 0),
  );
  protected readonly displayedColumns = computed(() => [
    ...(this.selectable() ? [SELECT_COLUMN] : []),
    ...this.columns().map((column) => column.key),
    ...(this.hasRowActions() || this.pickableColumns() !== null ? [ACTIONS_COLUMN] : []),
  ]);
  /** The grid the header and every row share: one track per column shown. */
  protected readonly gridTemplate = computed(() => this.gridFor(this.displayedColumns()));
  /**
   * The same grid on a narrow list (design `@container doclist (max-width: 520px)`): Modified goes
   * first, with every column but the name and the size, so the names keep their room.
   */
  protected readonly gridTemplateNarrow = computed(() =>
    this.gridFor(this.displayedColumns().filter((key) => !DROPPED_FIRST(key))),
  );
  /** At 340px only the checkbox, the name and the row menu are left (design `max-width: 340px`). */
  protected readonly gridTemplateNarrowest = computed(() =>
    this.gridFor(this.displayedColumns().filter((key) => !DROPPED_FIRST(key) && key !== 'size')),
  );

  /**
   * The width the columns need, so the rows keep it and the list scrolls sideways when the room
   * runs out: each track's smallest width, 16px between them and 20px at both ends.
   */
  protected readonly gridMinWidth = computed(() => {
    const keys = this.displayedColumns();
    const tracks = keys.reduce(
      (sum, key) => sum + trackMinimum(COLUMN_WIDTHS[key] ?? OTHER_COLUMN_WIDTH),
      0,
    );
    return `${tracks + 16 * Math.max(keys.length - 1, 0) + 40}px`;
  });

  private gridFor(keys: readonly string[]): string {
    return keys.map((key) => COLUMN_WIDTHS[key] ?? OTHER_COLUMN_WIDTH).join(' ');
  }
  protected readonly pageIds = computed(() => this.documents().map((doc) => doc.uid));
  protected readonly allOnPageSelected = computed(() => {
    const ids = this.pageIds();
    const selected = this.selected();
    return ids.length > 0 && ids.every((id) => selected.has(id));
  });
  protected readonly someOnPageSelected = computed(
    () => !this.allOnPageSelected() && this.pageIds().some((id) => this.selected().has(id)),
  );
  /** The header row counts as one. Unknown is `-1`, which ARIA reads as "not known". */
  protected readonly rowCount = computed(() => {
    const total = this.totalSize();
    return total >= 0 ? total + 1 : -1;
  });
  protected readonly matSortActive = computed(() => this.sort()?.key ?? '');
  protected readonly matSortDirection = computed(() => this.sort()?.direction ?? '');

  constructor() {
    // The words about the selection go to whatever bar shows them, in the language of the moment.
    effect(() => {
      // Read the catalogue signal too, so a language switch re-words a selection that did not change.
      this.translations();
      const message = this.selectionMessage();
      const text = message ? this.translate.instant(message.key, message.params) : null;
      untracked(() => this.selectionMessages.message.set(text));
    });
    this.destroyRef.onDestroy(() => this.selectionMessages.message.set(null));
    this.destroyRef.onDestroy(() => this.filterOverlay?.dispose());
    // Another folder or collection: nothing opened, or offered to be undone, for the last one
    // reaches the next. `undoGeneration` is what the Undo checks.
    effect(() => {
      this.contextKey();
      untracked(() => {
        this.undoGeneration += 1;
        this.closeFilter(false);
        this.chooserOpen.set(false);
      });
    });
    // The loader or an error replaces the whole table, and with it the funnel an open filter box
    // hangs from and the button the chooser hangs from: close both rather than leave a box over
    // rows it no longer describes. (A reload that keeps the rows, `busy`, leaves them open.)
    effect(() => {
      if (!this.loading() && !this.error()) return;
      untracked(() => {
        this.closeFilter(false);
        this.chooserOpen.set(false);
      });
    });
    // Nothing selected, however it was cleared, leaves no scope behind, and no answer still on its
    // way is allowed to select into the new context (the page clears the selection when it moves).
    effect(() => {
      if (this.selectedIds().length === 0) {
        untracked(() => {
          this.scope.set(null);
          this.cancelSelectAll();
          // However it was cleared, the page's Clear included, a Shift range starts again from
          // nothing; it must not bring back what "Select all items" had selected.
          this.rangeBase = new Set();
        });
      }
    });
    // The wording "All N items selected" holds only while the selection is what Select all made it:
    // when the page edits it (an action removes the ones it handled), the plain count says so.
    effect(() => {
      const count = this.selectedIds().length;
      untracked(() => {
        if (this.scope() === 'all' && count !== this.allCount) this.scope.set(null);
      });
    });
    // A different result set (another folder, a new search) makes a pending "all items" stale.
    effect(() => {
      this.totalSize();
      untracked(() => this.cancelSelectAll());
    });

    // A new page starts at its first row, so the Tab stop is never left past the end of a shorter
    // one, and a Shift selection never extends from a row of the previous page.
    effect(() => {
      const documents = this.documents();
      untracked(() => {
        this.activeIndex.set(0);
        this.anchor = 0;
        this.rangeBase = new Set(this.selectedIds());
        // The active row left with its page (another folder, another search): a host that cleared
        // its own target must not find the row still marked here, nor a click on it ignored as the
        // row already active, when the same rows come back.
        const active = this.activeId();
        if (active !== null && !documents.some((doc) => doc.uid === active)) this.setActive(null);
      });
    });

    // Turning activation off ends the active row, so turning it back on finds no old mark, and a
    // click on that row is news again rather than ignored as the row already active.
    effect(() => {
      if (!this.activeRow()) untracked(() => this.setActive(null));
    });

    // Every control inside a row leaves the Tab sequence, including the ones a resolved component
    // or a menu renders, so a page of fifty rows is one Tab stop, not a hundred and fifty. After
    // every render, because a component resolved by ID can arrive in a later one than its row.
    afterEveryRender({
      write: () => {
        for (const control of this.host.nativeElement.querySelectorAll<HTMLElement>(ROW_CONTROLS)) {
          if (control.getAttribute('tabindex') !== '-1') control.setAttribute('tabindex', '-1');
        }
      },
    });
  }

  /** The page's own template for a column, or `null` to show the packaged cell. */
  protected customCell(key: string): TemplateRef<NxsDocumentListCellContext> | null {
    const templates: Partial<Record<string, TemplateRef<NxsDocumentListCellContext>>> =
      this.cellTemplates();
    return templates[key] ?? null;
  }

  protected actionsFor(doc: NuxeoDocument): readonly NxsMenuAction[] {
    const actions: Partial<Record<string, readonly NxsMenuAction[]>> = this.rowActions();
    return actions[doc.uid] ?? [];
  }

  protected isActive(doc: NuxeoDocument): boolean {
    return this.activeRow() && this.activeId() === doc.uid;
  }

  /** Whether a row's name is a link: every name but a folder the page cannot open. */
  protected nameOpens(doc: NuxeoDocument): boolean {
    const rule = this.folderOpens();
    return !rule || !this.isFolder(doc) || rule(doc);
  }

  protected aiCount(doc: NuxeoDocument): number {
    return Math.max(0, Math.floor(this.aiSuggestions()?.(doc) ?? 0));
  }

  /** Marks a row as the active one, or clears the mark, and says so once. */
  private setActive(doc: NuxeoDocument | null): void {
    const id = doc?.uid ?? null;
    if (this.activeId() === id) return;
    this.activeId.set(id);
    this.activeRowChange.emit(doc);
  }

  /** A click on blank space, outside any row, the header or the pager, clears the active row. */
  protected onHostClick(event: MouseEvent): void {
    if (!this.activeRow() || this.activeId() === null) return;
    const target = event.target as Element | null;
    if (target?.closest('tr.nxs-document-list__row, th, nxs-pager, button, a')) return;
    this.setActive(null);
  }

  /** Moves focus to the pager, the target of the "Skip to pagination" button. */
  protected skipToPagination(): void {
    const target = this.host.nativeElement.querySelector<HTMLElement>(
      'nxs-pager button:not([disabled]), nxs-pager mat-select, nxs-pager button[aria-disabled="true"]',
    );
    if (target) {
      target.focus();
      return;
    }
    // A one-page list without a size select has only disabled buttons, so the pager itself takes
    // focus, or the skip link would do nothing.
    const pager = this.host.nativeElement.querySelector<HTMLElement>('nxs-pager');
    if (pager) {
      pager.setAttribute('tabindex', '-1');
      pager.focus();
    }
  }

  protected isSelected(doc: NuxeoDocument): boolean {
    return this.selected().has(doc.uid);
  }

  protected isFolder(doc: NuxeoDocument): boolean {
    return doc.type === 'Favorites' || isFolderishDocument(doc);
  }

  /** A container's rendition is only Nuxeo's generic icon, so it is not fetched; the type icon shows. */
  protected hasThumbnail(doc: NuxeoDocument): boolean {
    const type = doc.type?.trim().toLowerCase() ?? '';
    return type.length > 0 && !NON_CONTENT_DOCUMENT_TYPES.has(type);
  }

  protected icon(doc: NuxeoDocument): string {
    return this.isFolder(doc) ? docTypeIcon(doc.type) : documentFileIcon(doc).icon;
  }

  /** A file type Satori has no icon for: a dashed page in the error colour, so the gap is noticed. */
  protected iconMissing(doc: NuxeoDocument): boolean {
    return !this.isFolder(doc) && documentFileIcon(doc).missing;
  }

  protected rowName(doc: NuxeoDocument): string {
    return nxsDocumentName(doc);
  }

  protected accessibleName(doc: NuxeoDocument): string {
    return this.accessibleNames().get(doc.uid) ?? this.rowName(doc);
  }

  protected onPageIndex(index: number): void {
    this.page.set(index);
    this.pageIndexChange.emit(index);
  }

  protected onPageSize(size: number): void {
    this.size.set(size);
    this.pageSizeChange.emit(size);
  }

  protected rowIndex(index: number): number {
    return this.page() * this.size() + index + 2;
  }

  protected contributor(doc: NuxeoDocument): string {
    return text(doc.properties?.['dc:lastContributor']);
  }

  /** Never empty: an empty string crashes Satori's avatar inside change detection. */
  protected initials(name: string): string {
    return nxsVisibleText(name) || '?';
  }

  protected avatarColor(name: string): NxsAvatarColor {
    return avatarColor(name) as NxsAvatarColor;
  }

  /** The text of a column that is neither the title, the type, a date nor a person. */
  protected cellText(doc: NuxeoDocument, key: string): string {
    const properties = doc.properties ?? {};
    switch (key) {
      case 'size': {
        const content = properties['file:content'];
        const length =
          typeof content === 'object' && content !== null
            ? Number((content as { length?: unknown }).length)
            : NaN;
        return fileSizeText(length);
      }
      case 'author':
        return text(properties['dc:creator']);
      case 'state':
        return this.stateText(doc.state);
      case 'flags':
        return this.flagsText(doc);
      case 'nature':
        return text(properties['dc:nature']);
      case 'coverage':
        return text(properties['dc:coverage']);
      case 'subjects':
        return text(properties['dc:subjects']);
      case 'version': {
        const major = properties['uid:major_version'];
        return major === undefined || major === null
          ? ''
          : `${major}.${properties['uid:minor_version'] ?? 0}`;
      }
      default:
        return key.includes(':') ? text(properties[key]) : '';
    }
  }

  /** The lifecycle state in words (project, approved, ...); a state with no wording reads as it is. */
  private stateText(state: string | undefined): string {
    if (!state) return '';
    const key = LIFECYCLE_STATE_KEYS[state];
    return key ? this.translate.instant(key) : state;
  }

  /** What is set on the document: locked, favorite, or both. Needs the lock and favorites on the row. */
  private flagsText(doc: NuxeoDocument): string {
    const flags: string[] = [];
    if (doc.lockOwner || doc.lockCreated) {
      flags.push(this.translate.instant('satori-components.document-list.flag-locked'));
    }
    if (doc.contextParameters?.favorites?.isFavorite === true) {
      flags.push(this.translate.instant('satori-components.document-list.flag-favorite'));
    }
    return flags.join(', ');
  }

  protected createdDate(doc: NuxeoDocument): string | null {
    const value = doc.properties?.['dc:created'];
    return typeof value === 'string' && value ? value : null;
  }

  protected onSortChange(sort: Sort): void {
    const next: NxsDocumentListSort | null =
      sort.direction === 'asc' || sort.direction === 'desc'
        ? { key: sort.active, direction: sort.direction }
        : null;
    this.sortChange.emit(next);
    const column = this.columns().find((candidate) => candidate.key === sort.active)?.label ?? '';
    const key = !next
      ? 'satori-components.document-list.sort-cleared'
      : next.direction === 'asc'
        ? 'satori-components.document-list.sorted-ascending'
        : 'satori-components.document-list.sorted-descending';
    void this.announcer.announce(this.translate.instant(key, { column }), 'polite');
  }

  private readonly overlay = inject(Overlay);
  private filterOverlay: OverlayRef | null = null;
  /** Bumped by anything that makes an Undo stale: another list, or filters changed since. */
  private undoGeneration = 0;
  private filterOpener: HTMLElement | null = null;
  private readonly filterClosed = new Subject<void>();
  /** The key of the filter whose box is open. */
  protected readonly openFilterKey = signal<string | null>(null);
  protected readonly chooserOpen = signal(false);

  /**
   * Whether a header's filter is also offered on a column of its own that is shown: Type has a
   * button beside the name and a funnel on its own column. Only one is drawn at a time, the column's
   * own while there is room for the column, and the name's once a narrow list drops it.
   */
  protected isFallbackFilter(
    column: NxsDocumentListColumn,
    definition: NxsColumnFilterDefinition,
  ): boolean {
    // The column that carries the filter by its own key (Type's) is the one that is not held back.
    return (
      column.key !== definition.key &&
      this.columns().some(
        (other) =>
          other.key === definition.key &&
          other.filters?.some((filter) => filter.key === definition.key),
      )
    );
  }

  protected filterOn(key: string): boolean {
    return nxsColumnFilterActive(this.filters()[key]);
  }

  /** A column's label is underlined while its first filter is on (design `.head-label.is-filtered`). */
  protected labelFiltered(column: NxsDocumentListColumn): boolean {
    const first = column.filters?.[0];
    return !!first && this.filterOn(first.key);
  }

  protected filterLabel(
    column: NxsDocumentListColumn,
    definition: NxsColumnFilterDefinition,
  ): string {
    return this.translate.instant(
      this.filterOn(definition.key)
        ? 'satori-components.document-list.filter-by-on'
        : 'satori-components.document-list.filter-by',
      { column: definition.buttonLabel ?? column.label },
    );
  }

  protected ariaSort(column: NxsDocumentListColumn): 'ascending' | 'descending' | 'none' {
    const sort = this.sort();
    if (sort?.key !== column.key) return 'none';
    return sort.direction === 'asc' ? 'ascending' : 'descending';
  }

  /** The cycle Material's header runs: ascending, then descending, then the source's own order. */
  protected sortBy(column: NxsDocumentListColumn): void {
    const sort = this.sort();
    const direction = sort?.key !== column.key ? 'asc' : sort.direction === 'asc' ? 'desc' : '';
    this.onSortChange({ active: column.key, direction });
  }

  protected openFilter(
    event: Event,
    column: NxsDocumentListColumn,
    definition: NxsColumnFilterDefinition,
  ): void {
    event.stopPropagation();
    const opener = event.currentTarget as HTMLElement;
    const same = this.openFilterKey() === definition.key;
    this.closeFilter(false);
    this.chooserOpen.set(false);
    if (same) return;

    this.filterOpener = opener;
    this.openFilterKey.set(definition.key);
    const reference = this.overlay.create({
      positionStrategy: this.overlay
        .position()
        .flexibleConnectedTo(opener)
        .withPositions([
          { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: 4 },
          { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom', offsetY: -4 },
          { originX: 'end', originY: 'bottom', overlayX: 'end', overlayY: 'top', offsetY: 4 },
        ])
        // The box shrinks to the room under (or over) its funnel and scrolls inside, as the design's
        // `maxHeight` does, rather than being pushed over the header or off the window.
        .withViewportMargin(16)
        .withFlexibleDimensions(true)
        .withPush(false),
      scrollStrategy: this.overlay.scrollStrategies.reposition(),
      hasBackdrop: true,
      backdropClass: 'cdk-overlay-transparent-backdrop',
      maxHeight: 'calc(100vh - 16px)',
    });
    this.filterOverlay = reference;
    const box = reference.attach(new ComponentPortal(NxsColumnFilterComponent));
    box.setInput('definition', definition);
    box.setInput('value', this.filters()[definition.key] ?? null);

    outputToObservable(box.instance.apply)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => this.applyFilter(definition.key, value));
    outputToObservable(box.instance.clear)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.applyFilter(definition.key, null));
    outputToObservable(box.instance.dismiss)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.closeFilter(true));
    reference
      .backdropClick()
      .pipe(takeUntil(this.filterClosed), takeUntilDestroyed(this.destroyRef))
      // The backdrop took the click, so no control under it got the focus: put it back on the funnel
      // the box hangs from, as Escape and the close button do.
      .subscribe(() => this.closeFilter(true));

    const load = this.loadFilterOptions();
    if (definition.kind === 'options' && load) {
      box.setInput('loading', true);
      load(definition.key)
        .pipe(takeUntil(this.filterClosed), takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (options) => {
            box.setInput('options', options);
            box.setInput('loading', false);
          },
          error: () => {
            box.setInput('failed', true);
            box.setInput('loading', false);
          },
        });
    }
  }

  protected closeFilter(restoreFocus: boolean): void {
    this.filterClosed.next();
    this.filterOverlay?.dispose();
    this.filterOverlay = null;
    this.openFilterKey.set(null);
    const opener = this.filterOpener;
    this.filterOpener = null;
    if (restoreFocus && opener?.isConnected) opener.focus();
  }

  private applyFilter(key: string, value: NxsColumnFilterValue | null): void {
    this.undoGeneration += 1;
    const next = { ...this.filters() };
    const active = value !== null && nxsColumnFilterActive(value);
    if (active) next[key] = value;
    else delete next[key];
    this.filters.set(next);
    this.closeFilter(true);
    this.toast.show(
      this.translate.instant(
        active
          ? 'satori-components.document-list.filter-applied'
          : 'satori-components.document-list.filter-cleared',
      ),
    );
  }

  protected clearAllFilters(): void {
    // The button that asked for this is in the no-match message, which goes as soon as the host
    // reads the unfiltered rows. Take focus to the first control of the header, which stays, so a
    // keyboard user is not left on the page body.
    this.host.nativeElement
      .querySelector<HTMLElement>(
        'th button.nxs-document-list__sort, th button.nxs-document-list__filter',
      )
      ?.focus();
    const before = this.filters();
    this.filters.set({});
    this.closeFilter(false);
    // Undo puts these filters back only while nothing has changed since: the message stays until it
    // is dismissed, and by then the list may be another folder's, or its filters edited.
    const generation = ++this.undoGeneration;
    this.toast.show(this.translate.instant('satori-components.document-list.filters-cleared'), {
      action: {
        label: this.translate.instant('satori-components.document-list.undo'),
        run: () => {
          if (generation === this.undoGeneration) this.filters.set(before);
        },
      },
    });
  }

  protected toggleChooser(): void {
    this.closeFilter(false);
    this.chooserOpen.update((open) => !open);
  }

  protected onColumnsApplied(keys: readonly string[]): void {
    this.chooserOpen.set(false);
    this.columnsChange.emit(keys);
  }

  protected onRowAction(action: NxsMenuAction, document: NuxeoDocument): void {
    this.rowAction.emit({ action, document });
  }

  protected onDrop(event: DragEvent): void {
    const files = this.drop.drop(event);
    if (files.length > 0) this.filesDropped.emit(files);
  }

  /** Records Shift for the checkbox change it precedes, from the pointer or the keyboard. */
  protected noteModifiers(event: MouseEvent | KeyboardEvent): void {
    this.shiftHeld = event.shiftKey;
  }

  protected onCheckboxChange(change: MatCheckboxChange, index: number): void {
    const shift = this.shiftHeld;
    this.shiftHeld = false;
    this.activeIndex.set(index);
    if (shift) this.selectRange(index);
    else this.toggleAt(index);
    // The checkbox flips itself; put it back to what the selection says, which a range may not be.
    change.source.checked = this.selected().has(this.pageIds()[index]);
  }

  protected onSelectPage(change: MatCheckboxChange): void {
    if (this.hasScopeMenu()) {
      // Several pages: with nothing selected the checkbox asks which scope, and with a selection it
      // clears it, so one click always undoes what the last did.
      if (this.selectedCount() > 0) this.clearSelection();
      else this.scopeMenu()?.openMenu();
      change.source.checked = this.allOnPageSelected();
      return;
    }
    if (this.allOnPageSelected()) this.deselectPage();
    else this.selectPage();
    change.source.checked = this.allOnPageSelected();
  }

  /** The menu's "Select this page". */
  protected selectThisPage(): void {
    this.selectPage();
    this.scope.set('page');
  }

  /** The menu's "Select all items": every id across every page, from the page that knows them. */
  protected selectEveryItem(): void {
    const fetch = this.selectAllItems();
    if (!fetch || this.selectingAll()) return;
    this.selectingAll.set(true);
    this.pendingAll = fetch()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (ids) => {
          this.rangeBase = new Set(ids);
          this.commit(new Set(ids), true);
          this.allCount = this.selectedIds().length;
          this.scope.set('all');
          this.selectingAll.set(false);
        },
        error: (error: unknown) => {
          this.selectingAll.set(false);
          // The results changed under it (another folder, a new search): nothing to say, the
          // answer was for a list that is no longer there.
          if (error instanceof Error && error.name === SELECT_ALL_STALE_ERROR) return;
          // Said aloud and on screen: the selection is as it was, and "all" was not reached.
          this.toast.error(
            this.translate.instant(
              error instanceof Error && error.name === SELECT_ALL_LIMIT_ERROR
                ? 'satori-components.document-list.select-all-too-many'
                : 'satori-components.document-list.select-all-failed',
            ),
          );
        },
      });
  }

  /** Drops a "Select all items" request still in flight, so a late answer selects nothing. */
  private cancelSelectAll(): void {
    this.pendingAll?.unsubscribe();
    this.pendingAll = null;
    this.selectingAll.set(false);
  }

  /** Clears the whole selection, on every page. */
  protected clearSelection(): void {
    this.cancelSelectAll();
    this.rangeBase = new Set();
    this.commit(new Set());
    this.scope.set(null);
  }

  protected onRowClick(event: MouseEvent, doc: NuxeoDocument, index: number): void {
    this.activeIndex.set(index);
    if (isInsideControl(event.target, event.currentTarget)) return;
    if (this.activeRow() && !event.shiftKey && !event.ctrlKey && !event.metaKey) {
      // With the active row on, a click on the row itself marks it, and opening is the name's job.
      if (this.selectedIds().length === 0) this.setActive(doc);
      return;
    }
    if (this.selectable() && event.shiftKey) {
      this.selectRange(index);
      return;
    }
    if (this.selectable() && (event.ctrlKey || event.metaKey)) {
      this.toggleAt(index);
      return;
    }
    // A folder the page cannot open has a plain name, and no other way to open it either.
    if (this.nameOpens(doc)) this.open.emit(doc);
  }

  protected onOpenClick(event: MouseEvent, doc: NuxeoDocument, index: number): void {
    event.stopPropagation();
    this.activeIndex.set(index);
    this.open.emit(doc);
  }

  protected onRowFocusIn(index: number): void {
    this.activeIndex.set(index);
    const doc = this.documents()[index];
    if (!doc) return;
    // Moving focus carries the active mark along.
    if (this.activeRow() && this.activeId() !== null) this.setActive(doc);
    this.rowFocused.emit(doc);
  }

  protected onRowKeydown(event: KeyboardEvent, doc: NuxeoDocument, index: number): void {
    const row = event.currentTarget as HTMLElement;
    const onRow = event.target === row;
    const last = this.documents().length - 1;
    const { forward, backward } = this.inlineKeys();

    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        event.preventDefault();
        const next = clamp(index + (event.key === 'ArrowDown' ? 1 : -1), 0, last);
        this.moveTo(next, event.shiftKey);
        return;
      }
      case 'Home':
      case 'End': {
        if (!onRow) return;
        event.preventDefault();
        this.moveTo(event.key === 'Home' ? 0 : last, event.shiftKey);
        return;
      }
      case ' ':
        if (!onRow || !this.selectable()) return;
        event.preventDefault();
        if (event.shiftKey) this.selectRange(index);
        else this.toggleAt(index);
        return;
      case 'Enter':
        if (!onRow) return;
        event.preventDefault();
        if (this.nameOpens(doc)) this.open.emit(doc);
        return;
      case 'a':
      case 'A':
        if (!onRow || !this.selectable() || !(event.ctrlKey || event.metaKey)) return;
        event.preventDefault();
        this.selectPage();
        return;
      case 'Escape':
        // One press clears the active mark wherever focus is in the row; a control then also hands
        // focus back to its row, as before.
        if (onRow) {
          if (this.activeRow() && this.activeId() !== null) {
            event.preventDefault();
            this.setActive(null);
          }
          return;
        }
        if (this.activeRow() && this.activeId() !== null) this.setActive(null);
        event.preventDefault();
        row.focus();
        return;
    }
    if (event.key === forward || event.key === backward) {
      const controls = Array.from(row.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (control) => !control.hasAttribute('disabled'),
      );
      if (controls.length === 0) return;
      event.preventDefault();
      const at = onRow
        ? -1
        : controls.findIndex((control) => control.contains(event.target as Node));
      const target = event.key === forward ? at + 1 : at - 1;
      if (target < 0) row.focus();
      else controls[Math.min(target, controls.length - 1)].focus();
    }
  }

  private inlineKeys(): { forward: string; backward: string } {
    return this.direction?.value === 'rtl'
      ? { forward: 'ArrowLeft', backward: 'ArrowRight' }
      : { forward: 'ArrowRight', backward: 'ArrowLeft' };
  }

  private moveTo(index: number, extend: boolean): void {
    if (index < 0) return;
    this.activeIndex.set(index);
    if (extend && this.selectable()) this.selectRange(index);
    this.focusRow(index);
  }

  private focusRow(index: number): void {
    this.host.nativeElement
      .querySelector<HTMLElement>(`tr.nxs-document-list__row[data-row="${index}"]`)
      ?.focus();
  }

  private toggleAt(index: number): void {
    const id = this.pageIds()[index];
    if (id === undefined) return;
    const next = new Set(this.selected());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.anchor = index;
    this.rangeBase = next;
    this.scope.set(null);
    this.commit(next);
  }

  /** Everything selected before the range began, plus every row from the anchor to `index`. */
  private selectRange(index: number): void {
    const ids = this.pageIds();
    const [from, to] = this.anchor <= index ? [this.anchor, index] : [index, this.anchor];
    const next = new Set(this.rangeBase);
    for (const id of ids.slice(from, to + 1)) next.add(id);
    this.scope.set(null);
    this.commit(next);
  }

  private selectPage(): void {
    const next = new Set(this.selected());
    for (const id of this.pageIds()) next.add(id);
    this.rangeBase = next;
    this.commit(next);
  }

  private deselectPage(): void {
    const next = new Set(this.selected());
    for (const id of this.pageIds()) next.delete(id);
    this.rangeBase = next;
    this.commit(next);
  }

  /** Keeps the order ids were selected in, so the host's own list does not reshuffle. */
  private commit(next: ReadonlySet<string>, fromSelectAll = false): void {
    // Any other change to the selection while "Select all items" is on its way wins over it: a row
    // the user unchecked meanwhile must not be checked again by the late answer.
    if (!fromSelectAll) this.cancelSelectAll();
    const current = this.selectedIds();
    // A Set for the membership test: the selection can be thousands, and `includes` on an array
    // made every change quadratic.
    const have = this.selected();
    const kept = current.filter((id) => next.has(id));
    const added = [...next].filter((id) => !have.has(id));
    this.selectedIds.set([...kept, ...added]);
    // Checking any row clears the active one: the selection is what the page acts on now.
    if (next.size > 0) this.setActive(null);
  }
}

/** A byte count as the list shows it: "12 KB", "3.4 MB", or nothing when there is no content. */
export function fileSizeText(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const shown = unit > 0 && value < 10 ? value.toFixed(1) : String(Math.round(value));
  return `${shown} ${units[unit]}`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * The wording for each lifecycle state Nuxeo's default lifecycle has. Written out, not built from
 * the state, so the catalogue checks can see that each key is used.
 */
const LIFECYCLE_STATE_KEYS: Readonly<Record<string, string>> = {
  project: 'satori-components.document-list.state-project',
  approved: 'satori-components.document-list.state-approved',
  obsolete: 'satori-components.document-list.state-obsolete',
  deleted: 'satori-components.document-list.state-deleted',
};

/** A cell value as text: a list joined, anything not a string or a number left blank. */
function text(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value)) {
    return value.filter((item) => typeof item === 'string' || typeof item === 'number').join(', ');
  }
  return '';
}

/** Whether a click landed on a control inside the row, which handles it itself. */
function isInsideControl(target: EventTarget | null, row: EventTarget | null): boolean {
  if (!(target instanceof Element) || !(row instanceof Element)) return false;
  const control = target.closest('a, button, input, label, mat-checkbox, [role="menuitem"]');
  return control !== null && row.contains(control);
}
