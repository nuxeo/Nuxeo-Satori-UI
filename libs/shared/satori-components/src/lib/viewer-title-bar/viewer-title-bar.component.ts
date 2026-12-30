import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  booleanAttribute,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { TranslatePipe } from '@ngx-translate/core';

import { NxsBreadcrumbsComponent } from '../breadcrumbs/breadcrumbs.component';
import { NxsDocTypeIconComponent } from '../doc-type-icon/doc-type-icon.component';
import {
  NxsDocumentToolbarComponent,
  type NxsToolbarAction,
} from '../document-toolbar/document-toolbar.component';
import type { NxsBreadcrumbItem } from '../primitives';
import { nxsVisibleText } from '../visible-text';

/**
 * The widest the bar is drawn in its narrow layout, in CSS pixels: the prototype's and the UX
 * guide's phone width ("720px or less"), as the viewer controls bar uses.
 */
const NARROW_MAX_WIDTH = 720;
/**
 * The widest the bar is drawn without the file-type icon. Below this the icon's 28px goes to the
 * name, which would otherwise have next to no room beside Previous, Next and the four actions.
 */
const COMPACT_MAX_WIDTH = 360;

/**
 * The full-screen viewer's title bar: where the file is stored, Previous and Next file around the
 * file's type icon and name, the viewer's actions and Close preview.
 *
 * Presentational. The host passes the file's location, name and type, says whether there is a file
 * before and after this one, resolves the actions (labels translated, `pressed` for the Properties
 * toggle, `overflow` for the More actions menu) and runs what the bar emits — Copy link, Download
 * and Print included. The bar reads nothing from Nuxeo and holds no file data of its own.
 *
 * Left and Right arrow keys are the viewer shell's, not the bar's: it adds no key handling.
 *
 * At 720px wide or narrower — the bar's own width, which in the full-screen viewer is the window's —
 * the location is not shown, the title moves to the left and takes the room, and the actions named
 * in `overflowWhenNarrow` move from the row into the More actions menu, so every action stays
 * reachable and the name keeps room on a phone. The row then draws no dividers; the menu keeps its
 * groups. At 360px or narrower the file-type icon goes too. This is done on the list the toolbar
 * draws rather than with CSS, so the toolbar's dividers are judged on what is left.
 */
@Component({
  selector: 'nxs-viewer-title-bar',
  standalone: true,
  templateUrl: './viewer-title-bar.component.html',
  styleUrl: './viewer-title-bar.component.scss',
  imports: [
    MatButtonModule,
    MatIconModule,
    MatTooltipModule,
    NxsBreadcrumbsComponent,
    NxsDocTypeIconComponent,
    NxsDocumentToolbarComponent,
    TranslatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'nxs-viewer-title-bar',
    '[class.nxs-viewer-title-bar--narrow]': 'narrow()',
    '[class.nxs-viewer-title-bar--compact]': 'compact()',
  },
})
export class NxsViewerTitleBarComponent {
  /**
   * The folders the file is in, outermost first, already as the user should read them. A string is
   * plain text; an item with a `routerLink` or `href` is a link to that folder. A path too long for
   * its space folds into a "…" menu.
   */
  readonly location = input<readonly (string | NxsBreadcrumbItem)[]>([]);
  /** The file's name. Blank, or only whitespace or zero-width characters, shows "Document preview". */
  readonly name = input('');
  /** The file's Nuxeo document type, for its icon. An unknown type gets the generic file icon. */
  readonly docType = input('File');
  /**
   * Whether there is a file before this one to go to. The host also says `false` while the file's
   * properties are being edited.
   */
  readonly canPrevious = input(false, { transform: booleanAttribute });
  /** Whether there is a file after this one to go to; `false` while properties are edited. */
  readonly canNext = input(false, { transform: booleanAttribute });
  /**
   * Whether the bar draws Previous file and Next file at all. `false` for a viewer that only ever
   * shows one file, such as a shared file opened by an external recipient, where the two would sit
   * disabled for good.
   */
  readonly fileSteps = input(true, { transform: booleanAttribute });
  /**
   * Whether the bar draws Close preview. `false` for a viewer that is the whole page, such as a
   * shared file opened by an external recipient, who has no page of the app to go back to.
   */
  readonly closable = input(true, { transform: booleanAttribute });
  /**
   * The viewer's actions, in display order, already resolved by the host: `group` draws the
   * dividers, `pressed` makes a toggle, `overflow` puts an entry in the More actions menu. Close
   * preview is not one of them: it is the bar's own, after the actions.
   */
  readonly actions = input<readonly NxsToolbarAction[]>([]);
  /**
   * The IDs of the actions that move from the row into the More actions menu at 720px wide or
   * narrower, such as Full screen, Copy link and Print. An ID that is not in `actions` does nothing.
   */
  readonly overflowWhenNarrow = input<readonly string[]>([]);
  /** The actions group's accessible name, already translated. Blank names it "Viewer actions". */
  readonly label = input('');

  /** Asks the host to show the file before this one. Never while `canPrevious` is `false`. */
  readonly previousFile = output<void>();
  /** Asks the host to show the file after this one. Never while `canNext` is `false`. */
  readonly nextFile = output<void>();
  /** The action the user ran, as the host gave it. Never a disabled one. */
  readonly selected = output<NxsToolbarAction>();
  /** Asks the host to close the viewer. */
  readonly closePreview = output<void>();
  /**
   * The user followed a link in the location, in the trail or its "…" menu, in this tab. The router
   * goes there; the host closes the viewer, which a link to the folder already behind it would
   * otherwise leave open. A click that opens the folder in another tab or window is not one.
   */
  readonly locationFollowed = output<void>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);
  /** Whether the bar is in its narrow layout, from its own width. */
  protected readonly narrow = signal(false);
  /** Whether the bar is so narrow that the file-type icon gives its room to the name. */
  protected readonly compact = signal(false);

  protected readonly crumbs = computed<readonly NxsBreadcrumbItem[]>(() =>
    this.location()
      .map((entry) => (typeof entry === 'string' ? { label: entry } : entry))
      .map((item) => ({ ...item, label: nxsVisibleText(item.label) }))
      .filter((item) => item.label !== ''),
  );

  protected readonly ownName = computed(() => nxsVisibleText(this.name()));
  protected readonly ownLabel = computed(() => nxsVisibleText(this.label()));
  /**
   * The actions the toolbar draws: as given, or, when narrow, with the listed ones moved into the
   * More actions menu and the row's entries ungrouped, so the row draws no dividers.
   */
  protected readonly shownActions = computed<readonly NxsToolbarAction[]>(() => {
    const actions = this.actions();
    if (!this.narrow()) return actions;
    const moved = new Set(this.overflowWhenNarrow());
    return actions.map((action) => {
      if (moved.has(action.id)) return { ...action, overflow: true };
      if (action.overflow) return action;
      return { ...action, group: undefined };
    });
  });

  /**
   * Emits the host's own entry for what the toolbar ran: while narrow the toolbar draws copies
   * (moved into the menu, or ungrouped in the row), and `selected` promises the host's object
   * whatever the bar's width.
   */
  protected select(shown: NxsToolbarAction): void {
    this.selected.emit(this.actions().find((action) => action.id === shown.id) ?? shown);
  }

  constructor() {
    // The bar's own width rather than a media query, so the bar lays itself out for the box it is
    // given; in the full-screen viewer that box is the window, as the prototype's media query is.
    afterNextRender(() => {
      const element = this.host.nativeElement;
      const update = (width: number) => {
        this.narrow.set(width > 0 && width <= NARROW_MAX_WIDTH);
        this.compact.set(width > 0 && width <= COMPACT_MAX_WIDTH);
      };
      update(element.getBoundingClientRect().width);
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver((entries) =>
        update(entries.at(-1)?.contentRect.width ?? element.getBoundingClientRect().width),
      );
      observer.observe(element);
      this.destroyRef.onDestroy(() => observer.disconnect());
    });
  }

  protected goPrevious(): void {
    if (this.canPrevious()) this.previousFile.emit();
  }

  protected goNext(): void {
    if (this.canNext()) this.nextFile.emit();
  }
}
