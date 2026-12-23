import { DestroyRef, Directive, ElementRef, afterNextRender, inject } from '@angular/core';

/** The custom property the header's search reads to keep clear of the page's actions. */
export const PAGE_ACTIONS_WIDTH_PROPERTY = '--shell-page-actions-width';

/**
 * Publishes the width of the page's actions on the app header, as `--shell-page-actions-width`.
 *
 * The header's search is centred on the header, so actions as wide as Browse's (Upload, Create and
 * the item actions) would run under it. The search reads this width and slides left to stay clear of
 * them, as the design's does. The property is taken off again when the actions go.
 */
@Directive({ selector: '[appPageActionsWidth]', standalone: true })
export class PageActionsWidthDirective {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    const element = this.host.nativeElement;
    // Remembered when first found: by the time the actions are destroyed they are off the page.
    let header: HTMLElement | null = null;
    const publish = (): void => {
      header ??= element.closest('sat-app-header');
      header?.style.setProperty(
        PAGE_ACTIONS_WIDTH_PROPERTY,
        `${Math.ceil(element.getBoundingClientRect().width)}px`,
      );
    };
    const observer = new ResizeObserver(publish);
    observer.observe(element);
    // The element is not under the header yet while it is being created.
    afterNextRender(publish);
    inject(DestroyRef).onDestroy(() => {
      observer.disconnect();
      header?.style.removeProperty(PAGE_ACTIONS_WIDTH_PROPERTY);
    });
  }
}
