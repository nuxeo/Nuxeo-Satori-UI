import {
  ChangeDetectionStrategy,
  Component,
  provideZonelessChangeDetection,
  signal,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { Observable, of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

import { DocumentDetailService, type NuxeoDocument } from '@nuxeo/satori-platform/nuxeo-client';

import type { NxsPermissionDialogResult } from '../permission-dialog/permission-dialog.component';
import { NxsToastService } from '../toast/toast.service';
import { NxsPermissionsPanelComponent } from './permissions-panel.component';

interface Ace {
  username: string;
  label?: string;
  permission: string;
}

/** A collection as the server reads it: local entries and the type's three rights. */
function doc(local: Ace[]): NuxeoDocument {
  return {
    uid: 'doc-1',
    title: 'Mustang launch campaign',
    type: 'Collection',
    path: '/collections/mustang',
    lastModified: '2026-10-01T00:00:00.000Z',
    properties: {},
    contextParameters: {
      acls: [
        {
          name: 'local',
          aces: local.map((a) => ({
            id: `${a.username}:${a.permission}:true:Administrator::`,
            username: a.username,
            ...(a.label ? { usernameLabel: a.label } : {}),
            permission: a.permission,
            granted: true,
            externalUser: false,
            creator: 'Administrator',
            begin: null,
            end: null,
            status: 'effective',
          })),
        },
        { name: 'inherited', aces: [] },
      ],
      permissions: ['Read', 'ReadWrite', 'Everything'],
      userVisiblePermissions: ['Read', 'ReadWrite', 'Everything'],
    },
  } as NuxeoDocument;
}

@Component({
  standalone: true,
  imports: [NxsPermissionsPanelComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `<nxs-permissions-panel
    documentId="doc-1"
    editorMode="dialog"
    documentNoun="folder"
    [dialogRights]="rights"
    [addRequest]="request()"
    [permissionsChanged]="changed"
  />`,
})
class HostComponent {
  readonly rights = ['Read', 'ReadWrite', 'Everything'];
  readonly request = signal(0);
  readonly changed = vi.fn();
}

const MEMBERS = { username: 'members', label: 'Members group', permission: 'Read' };
const NORA = { username: 'nora', label: 'Nora Ellis', permission: 'Read' };

describe('NxsPermissionsPanelComponent in dialog mode', () => {
  let fixture: ComponentFixture<HostComponent>;
  let reads: MockInstance<(uid: string) => Observable<NuxeoDocument>>;
  let open: MockInstance;
  let show: MockInstance;
  let error: MockInstance;
  let remove: ReturnType<typeof vi.fn>;
  let replace: ReturnType<typeof vi.fn>;

  const el = (): HTMLElement => fixture.nativeElement;
  const opened = () => open.mock.calls[0][1] as { data: Record<string, unknown> };
  const toastAction = () =>
    (show.mock.calls[0][1] as { action: { label: string; run: () => void } }).action;

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  }

  /** What the dialog would close with, once it has written. */
  const closeWith = (result: NxsPermissionDialogResult | undefined) =>
    open.mockReturnValue({ afterClosed: () => of(result) } as never);

  async function mount(...documents: NuxeoDocument[]): Promise<void> {
    for (const next of documents) reads.mockReturnValueOnce(of(next));
    fixture = TestBed.createComponent(HostComponent);
    await settle();
  }

  beforeEach(async () => {
    remove = vi.fn(() => of({}));
    replace = vi.fn(() => of({}));
    const documents = {
      getDocumentPermissions: vi.fn(),
      addPermission: vi.fn(() => of({})),
      replacePermission: replace,
      removePermissionById: remove,
      searchUsersGroups: vi.fn(() => of([])),
    };
    reads = documents.getDocumentPermissions as never;
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: DocumentDetailService, useValue: documents },
      ],
    }).compileComponents();
    open = vi.spyOn(MatDialog.prototype, 'open');
    closeWith(undefined);
    show = vi.spyOn(NxsToastService.prototype, 'show').mockImplementation(() => undefined);
    error = vi.spyOn(NxsToastService.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => vi.restoreAllMocks());

  it('opens the Add dialog on the header’s request, with the host’s rights and nobody twice', async () => {
    await mount(doc([MEMBERS]));

    fixture.componentInstance.request.set(1);
    await settle();

    expect(open).toHaveBeenCalledTimes(1);
    expect(opened().data).toMatchObject({
      mode: 'add',
      documentUid: 'doc-1',
      noun: 'folder',
      permissions: ['Read', 'ReadWrite', 'Everything'],
      exclude: ['user:members', 'group:members'],
    });
    // The form is the dialog, not a section of the page.
    expect(el().querySelector('.nxs-permissions-panel__editor')).toBeNull();
  });

  it('opens the Edit dialog on the row’s pencil with the entry as the server holds it', async () => {
    await mount(doc([MEMBERS]));

    el().querySelector<HTMLButtonElement>('[data-edit-principal="members"]')?.click();
    await settle();

    expect(opened().data).toMatchObject({
      mode: 'edit',
      ace: { id: 'members:Read:true:Administrator::', username: 'members', permission: 'Read' },
    });
    expect(el().querySelector('.nxs-permissions-panel__editor')).toBeNull();
  });

  it('does nothing when the dialog is dismissed', async () => {
    await mount(doc([MEMBERS]));

    fixture.componentInstance.request.set(1);
    await settle();

    expect(reads).toHaveBeenCalledTimes(1);
    expect(show).not.toHaveBeenCalled();
    expect(fixture.componentInstance.changed).not.toHaveBeenCalled();
  });

  describe('after an add', () => {
    const added: NxsPermissionDialogResult = {
      mode: 'add',
      principals: [{ id: 'nora', label: 'Nora Ellis' }],
      permission: 'Read',
      begin: null,
      end: null,
    };

    it('reads the list again, tells the host, and confirms with Undo', async () => {
      await mount(doc([MEMBERS]), doc([MEMBERS, NORA]));
      closeWith(added);

      fixture.componentInstance.request.set(1);
      await settle();

      expect(el().textContent).toContain('Nora Ellis');
      expect(fixture.componentInstance.changed).toHaveBeenCalled();
      expect(show).toHaveBeenCalledWith(
        'Added Read for Nora Ellis.',
        expect.objectContaining({ dismissible: false }),
      );
      expect(toastAction().label).toBe('Undo');
    });

    it('says how many for several people', async () => {
      await mount(doc([MEMBERS]), doc([MEMBERS, NORA]));
      closeWith({
        ...added,
        principals: [...added.principals, { id: 'max', label: 'Max Tromp' }],
        permission: 'ReadWrite',
      });

      fixture.componentInstance.request.set(1);
      await settle();

      expect(show.mock.calls[0][0]).toBe('Added Edit for 2 users and groups.');
    });

    it('moves focus to the Edit button of the person added', async () => {
      await mount(doc([MEMBERS]), doc([MEMBERS, NORA]));
      closeWith(added);

      fixture.componentInstance.request.set(1);
      await settle();

      expect(document.activeElement?.getAttribute('data-edit-principal')).toBe('nora');
    });

    it('adds the mail failure to the confirmation rather than hiding it', async () => {
      await mount(doc([MEMBERS]), doc([MEMBERS, NORA]));
      closeWith({ ...added, mailFailureKey: 'permissions.notification.create-mail-failed' });

      fixture.componentInstance.request.set(1);
      await settle();

      expect(show.mock.calls[0][0]).toMatch(/^Added Read for Nora Ellis\. .+/);
    });

    it('removes what the dialog added when Undo is pressed', async () => {
      await mount(doc([MEMBERS]), doc([MEMBERS, NORA]));
      closeWith(added);
      fixture.componentInstance.request.set(1);
      await settle();
      reads.mockReturnValue(of(doc([MEMBERS, NORA])));
      reads.mockReturnValueOnce(of(doc([MEMBERS, NORA]))).mockReturnValueOnce(of(doc([MEMBERS])));

      toastAction().run();
      await settle();

      expect(remove).toHaveBeenCalledTimes(1);
      expect(remove.mock.calls[0]).toContain('nora:Read:true:Administrator::');
      expect(error).not.toHaveBeenCalled();
    });

    it('says so when there is nothing to undo', async () => {
      await mount(doc([MEMBERS]), doc([MEMBERS]));
      closeWith(added);
      fixture.componentInstance.request.set(1);
      await settle();

      toastAction().run();
      await settle();

      expect(remove).not.toHaveBeenCalled();
      expect(error.mock.calls[0][0]).toBe('The change could not be undone.');
    });

    it('names who was refused when the dialog stopped partway', async () => {
      await mount(doc([MEMBERS]), doc([MEMBERS, NORA]));
      closeWith({
        ...added,
        refused: { label: 'Max Tromp', error: { error: { message: 'No such user' } } },
      });

      fixture.componentInstance.request.set(1);
      await settle();

      expect(show).not.toHaveBeenCalled();
      expect(error.mock.calls[0][0]).toBe(
        'Added Read for Nora Ellis. Max Tromp could not be added: No such user',
      );
    });

    it('says the list could not be refreshed when the re-read fails', async () => {
      await mount(doc([MEMBERS]));
      reads.mockReturnValueOnce(
        new Observable((subscriber) => subscriber.error({ status: 500 })) as never,
      );
      closeWith(added);

      fixture.componentInstance.request.set(1);
      await settle();

      expect(error.mock.calls[0][0]).toContain('could not be refreshed');
    });
  });

  describe('after an edit', () => {
    it('puts the entry back when Undo is pressed', async () => {
      const before = {
        id: 'members:Read:true:Administrator::',
        username: 'members',
        permission: 'Read',
        granted: true,
        externalUser: false,
        creator: 'Administrator',
        begin: null,
        end: null,
        status: 'effective' as const,
      };
      const changed = { ...MEMBERS, permission: 'ReadWrite' };
      await mount(doc([MEMBERS]), doc([changed]));
      closeWith({
        mode: 'edit',
        principals: [{ id: 'members', label: 'Members group' }],
        permission: 'ReadWrite',
        begin: null,
        end: null,
        before,
      });
      el().querySelector<HTMLButtonElement>('[data-edit-principal="members"]')?.click();
      await settle();
      expect(show.mock.calls[0][0]).toBe('Updated the permission for Members group.');
      reads.mockReturnValueOnce(of(doc([changed]))).mockReturnValue(of(doc([MEMBERS])));

      toastAction().run();
      await settle();

      expect(replace).toHaveBeenCalledWith(
        'doc-1',
        expect.objectContaining({
          id: 'members:ReadWrite:true:Administrator::',
          permission: 'Read',
        }),
      );
    });
  });
});
