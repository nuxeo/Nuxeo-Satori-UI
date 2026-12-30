import {
  Component,
  EnvironmentInjector,
  Injector,
  provideZonelessChangeDetection,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ViewerDialogs } from './viewer-dialogs';

@Component({ selector: 'lib-test-dialog-content', standalone: true, template: '' })
class DialogContentComponent {}

/**
 * NXSAT-932: when the session expires, `SessionTimeoutService` closes every open dialog with the
 * app's root `MatDialog.closeAll()`, so none stays over the sign-in page and blocks Log in. A dialog
 * opened from the full-screen viewer goes through `ViewerDialogs` instead, so that call only
 * reaches it while `ViewerDialogs` keeps listing its dialogs in the root's list.
 */
describe('ViewerDialogs and the root closeAll (NXSAT-932)', () => {
  let root: MatDialog;
  let viewer: ViewerDialogs;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideNoopAnimations()],
    });
    root = TestBed.inject(MatDialog);
    // As the viewer host provides it: in a child injector, below the app's `MatDialog`.
    const host = Injector.create({
      providers: [ViewerDialogs],
      parent: TestBed.inject(EnvironmentInjector),
    });
    viewer = host.get(ViewerDialogs);
  });

  afterEach(() => root.closeAll());

  it('closes dialogs opened from the viewer, and from inside them', async () => {
    const fromViewer = viewer.open(DialogContentComponent);
    const nested = viewer.open(DialogContentComponent);
    const fromApp = root.open(DialogContentComponent);
    const closed: string[] = [];
    fromViewer.afterClosed().subscribe(() => closed.push('viewer'));
    nested.afterClosed().subscribe(() => closed.push('nested'));
    fromApp.afterClosed().subscribe(() => closed.push('app'));

    expect(root.openDialogs.length).toBe(3);
    root.closeAll();
    // `afterClosed` fires once the (no-op) close animation has run.
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(root.openDialogs.length).toBe(0);
    expect(viewer.openDialogs.length).toBe(0);
    expect(closed.sort()).toEqual(['app', 'nested', 'viewer']);
  });
});
