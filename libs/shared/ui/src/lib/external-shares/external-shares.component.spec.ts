import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { Subject, of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { testTranslateModule } from '@agentic-ui/testing/i18n';
import { AppConfigService } from '@nuxeo/satori-platform/app-config';
import {
  NxsDeletePermissionDialogComponent,
  NxsShareExternalDialogComponent,
  NxsToastService,
  NxsUpdatePermissionDialogComponent,
} from '@nuxeo/satori-platform/components';
import {
  DocumentDetailService,
  type NuxeoAce,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';

import { ExternalSharesComponent } from './external-shares.component';

function share(id: string, status: NuxeoAce['status'], extra: Partial<NuxeoAce> = {}): NuxeoAce {
  return {
    id,
    username: `transient/${id}@example.com`,
    permission: 'Read',
    granted: true,
    creator: 'admin',
    begin: null,
    end: null,
    status,
    externalUser: true,
    ...extra,
  };
}

function docWith(
  aces: Record<string, NuxeoAce[]>,
  permissions: string[] = ['Read', 'WriteSecurity'],
): NuxeoDocument {
  return {
    uid: 'c-1',
    title: 'Brand assets',
    type: 'Collection',
    path: '/c-1',
    properties: {},
    contextParameters: {
      permissions,
      acls: Object.entries(aces).map(([name, list]) => ({ name, aces: list })),
    },
  } as unknown as NuxeoDocument;
}

describe('ExternalSharesComponent', () => {
  let fixture: ComponentFixture<ExternalSharesComponent>;
  let dialogResult: unknown;
  let dialogCalls: { component: unknown; config: { data?: Record<string, unknown> } }[];
  let toast: { show: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };
  let details: {
    getDocumentPermissions: ReturnType<typeof vi.fn>;
    sendNotificationEmailForPermission: ReturnType<typeof vi.fn>;
  };
  let changed: ReturnType<typeof vi.fn<() => void>>;
  let toggle: boolean;

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  async function render(doc: NuxeoDocument | null): Promise<void> {
    fixture = TestBed.createComponent(ExternalSharesComponent);
    fixture.componentRef.setInput('document', doc);
    fixture.componentInstance.changed.subscribe(changed);
    fixture.detectChanges();
    await fixture.whenStable();
  }
  const click = (selector: string): void => (el().querySelector(selector) as HTMLElement).click();

  beforeEach(async () => {
    dialogResult = undefined;
    dialogCalls = [];
    toast = { show: vi.fn(), error: vi.fn() };
    changed = vi.fn<() => void>();
    toggle = true;
    details = {
      getDocumentPermissions: vi.fn(() =>
        of({
          contextParameters: { userVisiblePermissions: ['Read', 'ReadCanCollect', 'ReadWrite'] },
        } as unknown as NuxeoDocument),
      ),
      sendNotificationEmailForPermission: vi.fn(() => of(undefined)),
    };
    await TestBed.configureTestingModule({
      imports: [testTranslateModule(), ExternalSharesComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: NxsToastService, useValue: toast },
        { provide: DocumentDetailService, useValue: details },
        { provide: AppConfigService, useValue: { featureToggle: () => toggle } },
        {
          provide: MatDialog,
          useValue: {
            open: (component: unknown, config: { data?: Record<string, unknown> }) => {
              dialogCalls.push({ component, config });
              return { afterClosed: () => of(dialogResult) };
            },
          },
        },
      ],
    }).compileComponents();
  });

  it('lists only the document’s own pending and effective shares, as Web UI', async () => {
    await render(
      docWith({
        local: [share('pending', 'pending'), share('archived', 'archived')],
        inherited: [share('parent', 'effective')],
      }),
    );

    expect(fixture.componentInstance.shares().map((s) => [s.id, s.aclName])).toEqual([
      ['pending', 'local'],
    ]);
    expect(el().querySelectorAll('tbody tr').length).toBe(1);
    expect(el().querySelector('tbody td')?.textContent?.trim()).toBe('pending@example.com');
  });

  it('says so when nothing is shared', async () => {
    await render(docWith({ local: [] }));

    expect(el().querySelector('table')).toBeNull();
    expect(el().querySelector('.external-shares__empty')).not.toBeNull();
  });

  it('draws nothing when a package turns external users off', async () => {
    toggle = false;
    await render(docWith({ local: [share('a', 'effective')] }));

    expect(el().querySelector('.external-shares')).toBeNull();
  });

  it('offers no New, Edit, Send or Delete to a user without WriteSecurity', async () => {
    await render(docWith({ local: [share('a', 'effective')] }, ['Read', 'Write']));

    expect(el().querySelector('.external-shares__new')).toBeNull();
    expect(el().querySelector('.external-shares__edit')).toBeNull();
    expect(el().querySelectorAll('tbody tr').length).toBe(1);
  });

  it('lists a version’s shares read-only: its rights are its live document’s, which the server will not change there', async () => {
    await render({ ...docWith({ local: [share('a', 'effective')] }), isVersion: true });

    expect(el().querySelector('.external-shares__new')).toBeNull();
    expect(el().querySelector('.external-shares__edit')).toBeNull();
    expect(el().querySelectorAll('tbody tr').length).toBe(1);
  });

  it('offers the document’s own rights in New, read from the server, and says changed', async () => {
    dialogResult = true;
    await render(docWith({ local: [] }));
    click('.external-shares__new');

    expect(dialogCalls[0].component).toBe(NxsShareExternalDialogComponent);
    expect(dialogCalls[0].config.data).toEqual({
      documentUid: 'c-1',
      permissions: ['Read', 'ReadCanCollect', 'ReadWrite'],
    });
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('leaves the dialog to its default when the rights cannot be read', async () => {
    details.getDocumentPermissions.mockReturnValue(throwError(() => new Error('500')));
    await render(docWith({ local: [] }));
    click('.external-shares__new');

    expect(dialogCalls[0].config.data?.['permissions']).toBeNull();
    expect(changed).not.toHaveBeenCalled();
  });

  it('opens Edit for the entry, and says changed only when it was saved', async () => {
    await render(docWith({ local: [share('a', 'effective')] }));
    click('.external-shares__edit');

    expect(dialogCalls[0].component).toBe(NxsUpdatePermissionDialogComponent);
    expect((dialogCalls[0].config.data?.['ace'] as NuxeoAce).id).toBe('a');
    expect(changed).not.toHaveBeenCalled();
  });

  it('deletes from the ACL that holds the entry, says so, and says changed', async () => {
    dialogResult = true;
    await render(docWith({ local: [share('a', 'effective')] }));
    click('.external-shares__delete');

    expect(dialogCalls[0].component).toBe(NxsDeletePermissionDialogComponent);
    expect(dialogCalls[0].config.data?.['acl']).toBe('local');
    expect(toast.show).toHaveBeenCalledWith('Permission deleted');
    expect(changed).toHaveBeenCalledTimes(1);
  });

  describe('Send notification', () => {
    it('sends the email for the entry and says so', async () => {
      await render(docWith({ local: [share('a', 'effective')] }));
      click('.external-shares__notify');

      expect(details.sendNotificationEmailForPermission).toHaveBeenCalledWith('c-1', 'a');
      expect(toast.show).toHaveBeenCalledWith('Notification email sent');
    });

    it('releases the guard on failure, or every later action would be blocked', async () => {
      details.sendNotificationEmailForPermission.mockReturnValue(
        throwError(() => new Error('smtp down')),
      );
      await render(docWith({ local: [share('a', 'effective')] }));
      click('.external-shares__notify');
      expect(toast.error).toHaveBeenCalledTimes(1);

      details.sendNotificationEmailForPermission.mockReturnValue(of(undefined));
      click('.external-shares__notify');
      expect(details.sendNotificationEmailForPermission).toHaveBeenCalledTimes(2);
    });
  });

  describe('edge cases', () => {
    it('draws no shares for no document, or one without access lists', async () => {
      await render(null);
      expect(fixture.componentInstance.shares()).toEqual([]);

      await render({ uid: 'c-1', title: 'x', type: 'Collection' } as unknown as NuxeoDocument);
      expect(fixture.componentInstance.shares()).toEqual([]);
    });

    it('writes a dash when nobody granted a share', async () => {
      await render(docWith({ local: [share('a', 'effective', { creator: null })] }));

      expect(el().querySelector('tbody td:nth-child(4)')?.textContent?.trim()).toBe('—');
    });

    it('says nothing and changes nothing when Delete is declined', async () => {
      dialogResult = false;
      await render(docWith({ local: [share('a', 'effective')] }));
      click('.external-shares__delete');

      expect(changed).not.toHaveBeenCalled();
      expect(toast.show).not.toHaveBeenCalled();
    });

    it('says changed when Edit was saved', async () => {
      dialogResult = true;
      await render(docWith({ local: [share('a', 'effective')] }));
      click('.external-shares__edit');

      expect(changed).toHaveBeenCalledTimes(1);
    });

    it('sends one notification at a time', async () => {
      const pending = new Subject<unknown>();
      details.sendNotificationEmailForPermission.mockReturnValue(pending);
      await render(docWith({ local: [share('a', 'effective'), share('b', 'effective')] }));

      const buttons = el().querySelectorAll<HTMLElement>('.external-shares__notify');
      buttons[0].click();
      buttons[1].click();

      expect(details.sendNotificationEmailForPermission).toHaveBeenCalledTimes(1);
    });

    it('offers the dialog its own default when the server names no visible rights', async () => {
      details.getDocumentPermissions.mockReturnValue(
        of({ contextParameters: { userVisiblePermissions: 'Read' } } as unknown as NuxeoDocument),
      );
      await render(docWith({ local: [] }));
      click('.external-shares__new');

      expect(dialogCalls[0].config.data?.['permissions']).toBeNull();
    });

    it('opens nothing when the document changed before the rights came back', async () => {
      const answer = new Subject<NuxeoDocument>();
      details.getDocumentPermissions.mockReturnValue(answer);
      await render(docWith({ local: [] }));
      click('.external-shares__new');

      fixture.componentRef.setInput('document', { ...docWith({ local: [] }), uid: 'other' });
      fixture.detectChanges();
      answer.next({
        contextParameters: { userVisiblePermissions: ['Read'] },
      } as unknown as NuxeoDocument);

      expect(dialogCalls).toHaveLength(0);
    });

    it('opens nothing when the rights failed to read and the document had changed', async () => {
      const answer = new Subject<NuxeoDocument>();
      details.getDocumentPermissions.mockReturnValue(answer);
      await render(docWith({ local: [] }));
      click('.external-shares__new');

      fixture.componentRef.setInput('document', { ...docWith({ local: [] }), uid: 'other' });
      fixture.detectChanges();
      answer.error(new Error('500'));

      expect(dialogCalls).toHaveLength(0);
    });
  });
});
