import { ApplicationRef, type EmbeddedViewRef, type TemplateRef } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';

import { PageHeaderService } from '@nuxeo/satori-platform/ui';

/**
 * Browse draws its actions in the app header: it hands the shell a template through
 * `PageHeaderService`. A spec has no shell, so this puts that template in the fixture's element,
 * where `fixture.nativeElement.querySelector(…)` finds the buttons as it did when they were in the
 * page. Call `detect()` after each `fixture.detectChanges()`.
 */
export function mountHeaderActions(fixture: ComponentFixture<unknown>): { detect(): void } {
  const header = TestBed.inject(PageHeaderService);
  const appRef = TestBed.inject(ApplicationRef);
  const host = document.createElement('div');
  host.className = 'header-actions-host';
  (fixture.nativeElement as HTMLElement).appendChild(host);
  let mounted: { template: TemplateRef<unknown>; view: EmbeddedViewRef<unknown> } | null = null;
  fixture.componentRef.onDestroy(() => {
    mounted?.view.destroy();
    host.remove();
  });
  return {
    detect(): void {
      const template = header.actions();
      if (mounted && mounted.template !== template) {
        mounted.view.destroy();
        host.replaceChildren();
        mounted = null;
      }
      if (template && !mounted) {
        const view = template.createEmbeddedView(null);
        appRef.attachView(view);
        host.append(...view.rootNodes);
        mounted = { template, view };
      }
      mounted?.view.detectChanges();
    },
  };
}
