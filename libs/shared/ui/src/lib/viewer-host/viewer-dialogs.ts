import type { ComponentType } from '@angular/cdk/portal';
import { Injectable, Injector, inject, type TemplateRef } from '@angular/core';
import { MatDialog, type MatDialogConfig, type MatDialogRef } from '@angular/material/dialog';

/**
 * The viewer's own `MatDialog`, provided by the viewer host. It opens dialogs as the app's does,
 * and keeps the ones opened through it: from the viewer's actions (Permissions, History, the
 * collection picker, Share…) and from inside them. A dialog's content is given the viewer's
 * injector unless the caller names one: the CDK would otherwise parent it to the root injector,
 * so a dialog opened from inside one (the external shares' New, Edit or Delete) would reach the
 * app's `MatDialog` and escape. When the viewer's session
 * ends, as on sign-out, the host closes them, so none stays over the next page with the last
 * user's file, and closes them too when the host itself is destroyed. Material's own
 * `ngOnDestroy` would not: a child `MatDialog` lists its dialogs in its parent's list.
 */
@Injectable()
export class ViewerDialogs extends MatDialog {
  private readonly own = new Set<MatDialogRef<unknown, unknown>>();
  private readonly viewerInjector = inject(Injector);

  override open<T, D = unknown, R = unknown>(
    component: ComponentType<T> | TemplateRef<T>,
    config?: MatDialogConfig<D>,
  ): MatDialogRef<T, R> {
    const ref = super.open<T, D, R>(component as ComponentType<T>, {
      ...config,
      injector: config?.injector ?? config?.viewContainerRef?.injector ?? this.viewerInjector,
    });
    this.own.add(ref as MatDialogRef<unknown, unknown>);
    ref.afterClosed().subscribe(() => this.own.delete(ref as MatDialogRef<unknown, unknown>));
    return ref;
  }

  /** Closes every dialog opened through the viewer that is still open, the last opened first. */
  closeOwn(): void {
    for (const ref of [...this.own].reverse()) ref.close();
  }

  override ngOnDestroy(): void {
    this.closeOwn();
    super.ngOnDestroy();
  }
}
