import {
  Component,
  ElementRef,
  HostListener,
  ViewChild,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  ChangeDetectionStrategy,
} from '@angular/core';
import { SafeUrl } from '@angular/platform-browser';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import {
  AppExtensionsService,
  DescriptorLabelPipe,
  EXTENSION_SLOTS,
  ExtensionActionRegistry,
  ExtensionRuleContextService,
  type ExtensionActionDescriptor,
} from '@nuxeo/satori-platform/extensions';
import { TranslatePipe } from '@ngx-translate/core';
import { NxsThumbnailComponent, provideNxsThumbnailCache } from '@nuxeo/satori-platform/components';

/** How many selected items the "Display selection" popup draws at a time. */
const POPUP_PAGE_SIZE = 100;

@Component({
  selector: 'lib-selection-topbar',
  standalone: true,
  imports: [
    DescriptorLabelPipe,
    NxsThumbnailComponent,
    TranslatePipe,
    MatButtonModule,
    MatIconModule,
    MatTooltipModule,
  ],
  providers: [provideNxsThumbnailCache()],
  templateUrl: './selection-topbar.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './selection-topbar.component.scss',
})
export class SelectionTopbarComponent {
  @ViewChild('selectionPopupPanel')
  private selectionPopupPanel?: ElementRef<HTMLElement>;

  private lastFocusedElement: HTMLElement | null = null;

  readonly selectedCount = input.required<number>();
  /**
   * The selected documents. The popup draws each preview itself from `id`, so a `preview` URL
   * whose owner has since revoked it cannot break the popup; the field is kept for existing callers.
   */
  readonly selectedItems = input<
    Array<{ id: string; name: string; preview: SafeUrl | string | null }>
  >([]);
  /** Collapses the bar to its label and Clear button — no bulk actions, no popup. */
  readonly clearOnly = input(false);
  /**
   * What a list of several pages says about the selection, such as "All 124 items selected across 3
   * pages.". Shown in place of the plain count; without it the count shows.
   */
  readonly message = input<string | null>(null);
  /** Chrome, not an action: clearing the selection dismisses the bar itself. */
  readonly cleared = output<void>();
  readonly selectionPopupOpen = signal(false);
  /**
   * How many of the selected items the popup draws. A selection across pages can be thousands, and
   * each item draws a preview, so the popup shows a page of them and offers the rest on request;
   * the selection itself, and what the bulk actions act on, is all of it.
   */
  protected readonly popupLimit = signal(POPUP_PAGE_SIZE);
  protected readonly popupItems = computed(() => this.selectedItems().slice(0, this.popupLimit()));
  protected readonly popupHasMore = computed(() => this.selectedItems().length > this.popupLimit());

  protected showMoreItems(): void {
    this.popupLimit.update((limit) => limit + POPUP_PAGE_SIZE);
    // The last batch removes the button that has focus. Keyboard focus stays in the dialog, on its
    // panel, instead of falling to the page behind it.
    if (!this.popupHasMore()) this.selectionPopupPanel?.nativeElement.focus();
  }

  private readonly closePopupInClearOnlyMode = effect(() => {
    if (this.clearOnly()) {
      this.selectionPopupOpen.set(false);
    }
  });

  private readonly extensions = inject(AppExtensionsService);
  private readonly actions = inject(ExtensionActionRegistry);
  private readonly ruleContext = inject(ExtensionRuleContextService);

  /**
   * The bulk actions to offer, resolved from the registry.
   *
   * There is no `@Output()` per action any more. Each of the six used to be a
   * fixed button here, a named output, and a handler threaded through the app
   * shell — three files across two projects to add one action. A registration
   * now does it, and the shell owns the behaviour as an action service.
   */
  readonly bulkActions = computed(() =>
    this.extensions.resolve<ExtensionActionDescriptor>(
      EXTENSION_SLOTS['bulk-actions'],
      this.ruleContext.context(),
    ),
  );

  /** `enabledRule` renders the control disabled rather than hiding it. */
  isEnabled(action: ExtensionActionDescriptor): boolean {
    return this.extensions.evaluateRule(action.enabledRule, this.ruleContext.context());
  }

  run(action: ExtensionActionDescriptor): void {
    this.actions.execute(action, this.ruleContext.context());
  }

  openSelectionPopup(): void {
    this.lastFocusedElement = document.activeElement as HTMLElement | null;
    this.popupLimit.set(POPUP_PAGE_SIZE);
    this.selectionPopupOpen.set(true);
    queueMicrotask(() => {
      this.selectionPopupPanel?.nativeElement.focus();
    });
  }

  closeSelectionPopup(): void {
    this.selectionPopupOpen.set(false);
    const elementToFocus = this.lastFocusedElement;
    this.lastFocusedElement = null;
    if (elementToFocus) {
      queueMicrotask(() => elementToFocus.focus());
    }
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.selectionPopupOpen()) {
      this.closeSelectionPopup();
    }
  }
}
