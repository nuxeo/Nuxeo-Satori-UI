import {
  DestroyRef,
  Injectable,
  computed,
  effect,
  inject,
  signal,
  type TemplateRef,
} from '@angular/core';

/**
 * Lets a page put its own title in the app header, in place of the section name the header shows
 * by default: the collection page puts the collection's name there, between a back arrow and a
 * pencil, as the design prototype does.
 *
 * The page hands over a template and takes it back when it goes. The header draws the template in
 * the page's own context, so what it binds to keeps updating, and falls back to the section name
 * whenever there is none.
 */
@Injectable({ providedIn: 'root' })
export class PageHeaderService {
  private readonly current = signal<TemplateRef<unknown> | null>(null);

  /** The template to show in the header's title, or `null` for the section's name. */
  readonly template = this.current.asReadonly();

  private readonly currentActions = signal<TemplateRef<unknown> | null>(null);
  private readonly selectionClaims = signal(0);

  /**
   * Whether the page on screen presents the selection itself — Clear selection in its intro row and
   * the item actions in the header — so the shell leaves its own selection bar out. A page that has
   * not taken it over keeps the bar.
   */
  readonly ownsSelection = computed(() => this.selectionClaims() > 0);

  /**
   * The template to show among the header's actions, or `null` for none. The design keeps a page's
   * own actions — New collection, Add items, the collection's icons — in the header, not in a row
   * under it.
   */
  readonly actions = this.currentActions.asReadonly();

  /** Shows `template` in the header's title. */
  show(template: TemplateRef<unknown>): void {
    this.current.set(template);
  }

  /**
   * Takes `template` back out. Only the template that is showing is removed, so a page that is
   * leaving cannot clear the title of the page that has already replaced it.
   */
  clear(template: TemplateRef<unknown>): void {
    if (this.current() === template) this.current.set(null);
  }

  /** A page takes over the selection's presentation. Returns what gives it back. */
  claimSelection(): () => void {
    this.selectionClaims.update((count) => count + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.selectionClaims.update((count) => count - 1);
    };
  }

  /** Shows `template` among the header's actions. */
  showActions(template: TemplateRef<unknown>): void {
    this.currentActions.set(template);
  }

  /** Takes `template` back out of the actions; as with `clear`, only the one that is showing. */
  clearActions(template: TemplateRef<unknown>): void {
    if (this.currentActions() === template) this.currentActions.set(null);
  }
}

/** The page's templates for the app header, each read from a signal such as `viewChild`. */
export interface PageHeaderSlots {
  /** The title, in place of the section's name. */
  readonly title?: () => TemplateRef<unknown> | undefined;
  /** The page's actions, among the header's. */
  readonly actions?: () => TemplateRef<unknown> | undefined;
  /**
   * The page shows the selection itself (`lib-selection-clear`, `lib-selection-actions`), so the
   * shell's selection bar stays out while the page is on screen.
   */
  readonly ownsSelection?: boolean;
}

/**
 * Puts a page's templates in the app header while the page is on screen, and takes them back when it
 * goes or when a template goes (a collection that did not load has no title and no actions). Call it
 * once from the page's constructor, so every page that draws in the header does it the same way:
 *
 * ```ts
 * private readonly headerTitle = viewChild<TemplateRef<unknown>>('headerTitle');
 * private readonly headerActions = viewChild<TemplateRef<unknown>>('headerActions');
 * constructor() {
 *   bindPageHeader({ title: this.headerTitle, actions: this.headerActions });
 * }
 * ```
 */
export function bindPageHeader(slots: PageHeaderSlots): void {
  const header = inject(PageHeaderService);
  const { title, actions } = slots;
  if (slots.ownsSelection) {
    const release = header.claimSelection();
    inject(DestroyRef).onDestroy(release);
  }
  if (title) {
    effect((onCleanup) => {
      const template = title();
      if (!template) return;
      header.show(template);
      onCleanup(() => header.clear(template));
    });
  }
  if (actions) {
    effect((onCleanup) => {
      const template = actions();
      if (!template) return;
      header.showActions(template);
      onCleanup(() => header.clearActions(template));
    });
  }
}
