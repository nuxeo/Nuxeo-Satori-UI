import { Component, input, provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { Subject, of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { testTranslateModule } from '@agentic-ui/testing/i18n';
import {
  NXS_PERMISSIONS_PANEL_ID,
  NxsDocumentHistoryComponent,
  NxsPermissionsPanelComponent,
} from '@nuxeo/satori-platform/components';
import { ExtensionOutletComponent } from '@nuxeo/satori-platform/extensions';
import {
  DirectoryService,
  DocumentDetailService,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';

import { ExternalSharesComponent } from '../external-shares/external-shares.component';
import { ViewerPermissionsScreenComponent } from './viewer-permissions-screen.component';

/** What the screen hands the registered permissions panel. */
interface PanelInputs {
  readonly documentId: string;
  readonly permissionsChanged: () => void;
  readonly busyChanged: (busy: boolean) => void;
  readonly addRequest: number;
  readonly variant: string;
  readonly inheritanceNote: string;
}
@Component({ selector: 'lib-external-shares', standalone: true, template: 'shares' })
class SharesStub {
  readonly document = input<NuxeoDocument | null>(null);
  readonly note = input('');
  readonly emptyText = input('');
  readonly headingLevel = input(3);
}
/**
 * The registered panel resolves, as it does in the app (satori-components registers
 * NXS_PERMISSIONS_PANEL_ID), so the screen's fallback `<nxs-permissions-panel>` is never drawn and
 * the panel's inputs are the outlet's.
 */
@Component({ selector: 'lib-extension-outlet', standalone: true, template: '' })
class OutletStub {
  readonly componentId = input('');
  readonly componentInputs = input<PanelInputs | null>(null);
  unresolved(): boolean {
    return false;
  }
}

/** A file the user may manage the permissions of, as `getFullDocument` reads it. */
const FILE: NuxeoDocument = {
  uid: 'f-1',
  title: 'Report.pdf',
  type: 'File',
  path: '/default-domain/workspaces/Report.pdf',
  lastModified: '2026-12-16T00:00:00Z',
  properties: {},
  contextParameters: { permissions: ['Read', 'Write', 'WriteSecurity'] },
};

describe('ViewerPermissionsScreenComponent', () => {
  let fixture: ComponentFixture<ViewerPermissionsScreenComponent>;
  let details: { getFullDocument: ReturnType<typeof vi.fn>; getAuditLog: ReturnType<typeof vi.fn> };
  let keydown: Subject<KeyboardEvent>;
  let dialogRef: {
    close: ReturnType<typeof vi.fn>;
    keydownEvents: () => Subject<KeyboardEvent>;
    disableClose: boolean;
  };

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const outlet = (): OutletStub | null =>
    (fixture.debugElement.query((e) => e.name === 'lib-extension-outlet')?.componentInstance as
      OutletStub | undefined) ?? null;
  const panel = (): PanelInputs => {
    const inputs = outlet()?.componentInputs();
    if (!inputs) throw new Error('the permissions panel is not drawn');
    return inputs;
  };
  const escape = (target: Element = el()): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    Object.defineProperty(event, 'target', { value: target });
    keydown.next(event);
    return event;
  };

  async function render(): Promise<void> {
    fixture = TestBed.createComponent(ViewerPermissionsScreenComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(async () => {
    keydown = new Subject();
    dialogRef = { close: vi.fn(), keydownEvents: () => keydown, disableClose: false };
    details = {
      getFullDocument: vi.fn(() => of(FILE)),
      getAuditLog: vi.fn(() => of({ entries: [], resultsCount: 0 })),
    };
    await TestBed.configureTestingModule({
      imports: [testTranslateModule(), ViewerPermissionsScreenComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: DocumentDetailService, useValue: details },
        { provide: MatDialogRef, useValue: dialogRef },
        {
          provide: DirectoryService,
          useValue: { getEventTypes: () => of([]), getEventCategories: () => of([]) },
        },
        { provide: MAT_DIALOG_DATA, useValue: { uid: 'f-1', title: 'Report.pdf' } },
      ],
    })
      .overrideComponent(ViewerPermissionsScreenComponent, {
        remove: {
          imports: [
            NxsPermissionsPanelComponent,
            ExternalSharesComponent,
            ExtensionOutletComponent,
          ],
        },
        add: { imports: [SharesStub, OutletStub] },
      })
      .compileComponents();
  });

  it('is the file’s Permissions screen: the name beside the arrow, the file under it', async () => {
    await render();

    expect(details.getFullDocument).toHaveBeenCalledWith('f-1');
    expect(el().querySelector('[role="heading"]')?.textContent?.trim()).toBe('Permissions');
    expect(el().querySelector('.back-title__back')?.getAttribute('aria-label')).toBe(
      'Back to “Report.pdf”',
    );
    expect(el().querySelector('lib-page-intro')?.textContent).toContain('Report.pdf');
    expect(outlet()?.componentId()).toBe(NXS_PERMISSIONS_PANEL_ID);
    expect(panel().documentId).toBe('f-1');
    expect(panel().variant).toBe('screen');
    expect(panel().inheritanceNote).toContain('access to this file');
    expect(el().querySelector('lib-external-shares')).not.toBeNull();
  });

  it('asks the panel to open its editor from Add permission in the bar', async () => {
    await render();
    const add = el().querySelector('.lib-viewer-permissions-screen__bar button[mat-flat-button]');
    expect(add?.textContent?.trim()).toBe('Add permission');

    (add as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(panel().addRequest).toBe(1);
  });

  it('offers no Add permission to a reader, for whom the panel would ignore it', async () => {
    details.getFullDocument.mockReturnValue(
      of({ ...FILE, contextParameters: { permissions: ['Read'] } }),
    );
    await render();
    // Load-bearing: the screen is drawn (the panel shows the entries read-only), the button is not.
    expect(outlet()).not.toBeNull();
    expect(
      el().querySelector('.lib-viewer-permissions-screen__bar button[mat-flat-button]'),
    ).toBeNull();
  });

  it('offers no Add permission on a version, whose permissions are its live document’s', async () => {
    details.getFullDocument.mockReturnValue(of({ ...FILE, isVersion: true }));
    await render();
    expect(outlet()).not.toBeNull();
    expect(
      el().querySelector('.lib-viewer-permissions-screen__bar button[mat-flat-button]'),
    ).toBeNull();
  });

  it('closes with false from Back when nothing changed', async () => {
    await render();
    (el().querySelector('.back-title__back') as HTMLButtonElement).click();
    expect(dialogRef.close).toHaveBeenCalledWith(false);
  });

  it('closes with true once the panel reported a change, and reads the file again', async () => {
    await render();
    panel().permissionsChanged();
    expect(details.getFullDocument).toHaveBeenCalledTimes(2);

    (el().querySelector('.back-title__back') as HTMLButtonElement).click();
    expect(dialogRef.close).toHaveBeenCalledWith(true);
  });

  it('takes Escape as Back, with what changed', async () => {
    await render();
    // Load-bearing: the dialog's own Escape would close it with no result.
    expect(dialogRef.disableClose).toBe(true);
    panel().permissionsChanged();

    const event = escape();
    expect(event.defaultPrevented).toBe(true);
    expect(dialogRef.close).toHaveBeenCalledWith(true);
  });

  it('waits for a write in flight before Back or Escape closes it, then closes with the change', async () => {
    await render();
    panel().busyChanged(true);

    (el().querySelector('.back-title__back') as HTMLButtonElement).click();
    escape();
    // Load-bearing: closing now would destroy the panel mid-batch and drop its change notice.
    expect(dialogRef.close).not.toHaveBeenCalled();

    // The panel reports the change, then that it is done.
    panel().permissionsChanged();
    panel().busyChanged(false);
    expect(dialogRef.close).toHaveBeenCalledTimes(1);
    expect(dialogRef.close).toHaveBeenCalledWith(true);
  });

  it('stays open after a write when Back was not pressed during it', async () => {
    await render();
    panel().busyChanged(true);
    panel().busyChanged(false);
    expect(dialogRef.close).not.toHaveBeenCalled();
  });

  it('leaves Escape in the panel’s editor to the editor, so what was typed is kept', async () => {
    await render();
    const form = document.createElement('form');
    const field = document.createElement('input');
    form.append(field);

    escape(field);
    expect(dialogRef.close).not.toHaveBeenCalled();
  });

  it('shows the error with Retry when the file cannot be read, and Retry is not a change', async () => {
    details.getFullDocument.mockReturnValueOnce(throwError(() => ({ status: 500 })));
    await render();
    expect(el().querySelector('nxs-error-state')).not.toBeNull();
    expect(outlet()).toBeNull();

    (el().querySelector('nxs-error-state button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(outlet()).not.toBeNull();

    (el().querySelector('.back-title__back') as HTMLButtonElement).click();
    expect(dialogRef.close).toHaveBeenCalledWith(false);
  });

  describe('History', () => {
    beforeEach(() => {
      TestBed.overrideProvider(MAT_DIALOG_DATA, {
        useValue: { uid: 'f-1', title: 'Report.pdf', kind: 'history' },
      });
    });

    it('is the file’s History screen: History beside the arrow, the file under it, its events', async () => {
      await render();

      expect(el().querySelector('[role="heading"]')?.textContent?.trim()).toBe('History');
      expect(el().querySelector('lib-page-intro')?.textContent).toContain('Report.pdf');
      const history = fixture.debugElement.query(By.directive(NxsDocumentHistoryComponent))
        ?.componentInstance as NxsDocumentHistoryComponent | undefined;
      // Load-bearing: the file's own events, in the screen layout.
      expect(history?.documentUid()).toBe('f-1');
      expect(history?.variant()).toBe('screen');
      expect(details.getAuditLog).toHaveBeenCalledWith(
        'f-1',
        expect.anything(),
        0,
        expect.anything(),
      );
    });

    it('has no Add permission and draws no permissions, and reads no ACLs', async () => {
      await render();
      expect(
        el().querySelector('.lib-viewer-permissions-screen__bar button[mat-flat-button]'),
      ).toBeNull();
      expect(outlet()).toBeNull();
      expect(el().querySelector('lib-external-shares')).toBeNull();
      expect(details.getFullDocument).not.toHaveBeenCalled();
    });

    it('takes Escape as Back, with nothing changed', async () => {
      await render();
      escape();
      expect(dialogRef.close).toHaveBeenCalledWith(false);
    });
  });
});
