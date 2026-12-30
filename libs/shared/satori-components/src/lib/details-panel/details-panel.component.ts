import {
  afterNextRender,
  ChangeDetectionStrategy,
  booleanAttribute,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  Injector,
  input,
  model,
  output,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { TranslatePipe } from '@ngx-translate/core';

/** One view of a details panel — Properties, Comments, Activity — already resolved by the host. */
export interface NxsDetailsPanelTab {
  readonly id: string;
  /** What the tab says, already translated. */
  readonly label: string;
}

let nextId = 0;

/**
 * The side panel of a document page — Web UI's `nuxeo-document-page` side pane, with its
 * Comments and Activity tabs, here with Properties beside them.
 *
 * It owns the frame: a header naming the document with a close button, a strip of ARIA tabs, and
 * one tab panel holding whatever the host projects for the selected view. Which views exist (Web
 * UI offers Comments only on a `Commentable` document) and what each shows are the host's.
 *
 * Two more slots stay pinned with the header and tabs while only the tab panel scrolls:
 * `[nxsDetailsPanelIcon]` before the heading (the item's type icon) and `[nxsDetailsPanelActions]`
 * under the tabs (an Edit button, or Cancel and Save). Both collapse when nothing is projected.
 *
 * The header's type and the surface are custom properties a host may set on the element:
 * `--nxs-details-panel-surface`, `--nxs-details-panel-title-size`,
 * `--nxs-details-panel-title-line-height`, `--nxs-details-panel-title-weight` and
 * `--nxs-details-panel-title-wrap` (`nowrap` by default; `normal` lets a long name wrap). To let it
 * wrap but stop at a few lines, set `titleLines`. The full name is the title's tooltip.
 */
@Component({
  selector: 'nxs-details-panel',
  standalone: true,
  templateUrl: './details-panel.component.html',
  styleUrl: './details-panel.component.scss',
  imports: [CdkScrollable, MatButtonModule, MatIconModule, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'nxs-details-panel',
    '[attr.aria-label]': 'regionLabel()',
    '[class.nxs-details-panel--scrolled]': 'scrolled()',
    role: 'complementary',
  },
})
export class NxsDetailsPanelComponent {
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly uid = `nxs-details-panel-${nextId++}`;
  private readonly tabButtons = viewChildren<ElementRef<HTMLButtonElement>>('tabButton');
  private readonly body = viewChild.required<ElementRef<HTMLElement>>('body');
  private readonly injector = inject(Injector);

  /**
   * Whether the body has scrolled under the pinned block (header, tabs, action row), which then
   * casts a soft shadow, as the prototype's `.is-scrolled > .props-sticky`. Read again after a view
   * change, because the new view's height can move the body back to the top without a scroll event.
   */
  protected readonly scrolled = signal(false);

  /** The header text — usually the document's title or file name. */
  readonly heading = input('');
  /** The panel's accessible name, already translated. Blank falls back to `heading`. */
  readonly label = input('');
  /** The views, in order. */
  readonly tabs = input.required<readonly NxsDetailsPanelTab[]>();
  /** The selected view's ID. Two-way; one that is not in `tabs` selects the first. */
  readonly selected = model('');
  /** The close button's accessible name. Blank falls back to "Close details". */
  readonly closeLabel = input('');
  /** Whether the header has a close button. Off where the host has its own toggle. */
  readonly closable = input(true, { transform: booleanAttribute });
  /**
   * Lets the heading wrap, up to this many lines, then end in an ellipsis; the full name is its
   * tooltip. `null` (the default) keeps `--nxs-details-panel-title-wrap`'s behaviour: one line with an
   * ellipsis, or unlimited lines with `normal`.
   */
  readonly titleLines = input<number | null>(null);
  /** Disables every tab, as while the selected view is being edited. The selection stays. */
  readonly tabsDisabled = input(false, { transform: booleanAttribute });

  /** The close button was pressed. The host decides what closing means. */
  readonly closed = output<void>();

  protected readonly regionLabel = computed(
    () => this.label().trim() || this.heading().trim() || null,
  );
  protected readonly ownCloseLabel = computed(() => this.closeLabel().trim());
  protected readonly activeId = computed(() => {
    const tabs = this.tabs();
    return tabs.some((tab) => tab.id === this.selected()) ? this.selected() : (tabs[0]?.id ?? '');
  });
  protected readonly panelId = `${this.uid}-panel`;

  protected tabId(id: string): string {
    return `${this.uid}-tab-${id}`;
  }

  constructor() {
    effect(() => {
      this.activeId();
      afterNextRender(() => this.syncScrolled(), { injector: this.injector });
    });
  }

  protected syncScrolled(): void {
    this.scrolled.set(this.body().nativeElement.scrollTop > 0);
  }

  protected select(tab: NxsDetailsPanelTab): void {
    this.selected.set(tab.id);
  }

  /** The ARIA tabs pattern: arrows move and select (automatic activation), Home and End jump. */
  protected onKeydown(event: KeyboardEvent, index: number): void {
    if (this.tabsDisabled()) return;
    const tabs = this.tabs();
    const last = tabs.length - 1;
    const rtl = getComputedStyle(this.element.nativeElement).direction === 'rtl';
    const forward = rtl ? 'ArrowLeft' : 'ArrowRight';
    const back = rtl ? 'ArrowRight' : 'ArrowLeft';
    const target =
      event.key === forward
        ? index === last
          ? 0
          : index + 1
        : event.key === back
          ? index === 0
            ? last
            : index - 1
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : null;
    if (target === null || !tabs[target]) return;
    event.preventDefault();
    this.select(tabs[target]);
    this.tabButtons()[target]?.nativeElement.focus();
  }
}
