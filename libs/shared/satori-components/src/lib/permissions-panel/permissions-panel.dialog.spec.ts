import {
  ChangeDetectionStrategy,
  Component,
  provideZonelessChangeDetection,
  signal,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { Observable, Subject, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

import {
  CURRENT_USERNAME,
  DocumentDetailService,
  type NuxeoAce,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';

import type { NxsPermissionDialogResult } from '../permission-dialog/permission-dialog.component';
import { NxsToastService } from '../toast/toast.service';
import { NxsPermissionsPanelComponent } from './permissions-panel.component';

interface Ace {
  username: string;
  label?: string;
  permission: string;
  granted?: boolean;
  status?: string;
  begin?: string | null;
  end?: string | null;
  /** `null`: no author, as on the administrators entry a block writes. */
  creator?: string | null;
}

/**
 * A collection as the server reads it: local entries, the type's three rights, and what it inherits.
 * Blocking inheritance is Everyone's Manage everything, denied, in the local list.
 */
function doc(local: Ace[], inherited: Ace[] = [], blocked = false): NuxeoDocument {
  const withBlock: Ace[] = blocked
    ? [...local, { username: 'Everyone', permission: 'Everything', granted: false }]
    : local;
  const ace = (a: Ace) => ({
    // Nuxeo's id carries the time frame, so two entries that differ only by it are two entries.
    id: `${a.username}:${a.permission}:${a.granted === false ? 'false' : 'true'}:${a.creator === null ? '' : (a.creator ?? 'Administrator')}::${a.begin || a.end ? `${a.begin ?? ''}:${a.end ?? ''}` : ''}`,
    username: a.username,
    ...(a.label ? { usernameLabel: a.label } : {}),
    permission: a.permission,
    granted: a.granted ?? true,
    externalUser: false,
    creator: a.creator === null ? null : (a.creator ?? 'Administrator'),
    begin: a.begin ?? null,
    end: a.end ?? null,
    status: a.status ?? 'effective',
  });
  return {
    uid: 'doc-1',
    title: 'Mustang launch campaign',
    type: 'Collection',
    path: '/collections/mustang',
    lastModified: '2026-10-01T00:00:00.000Z',
    properties: {},
    contextParameters: {
      acls: [
        { name: 'local', aces: withBlock.map(ace) },
        { name: 'inherited', aces: blocked ? [] : inherited.map(ace) },
      ],
      permissions: ['Read', 'ReadWrite', 'Everything'],
      userVisiblePermissions: ['Read', 'ReadWrite', 'Everything'],
    },
  } as NuxeoDocument;
}

/** The panel as every other page has it: inline, its changes staged for the panel's own Save. */
@Component({
  standalone: true,
  imports: [NxsPermissionsPanelComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `<nxs-permissions-panel documentId="doc-1" />`,
})
class InlineHostComponent {}

@Component({
  standalone: true,
  imports: [NxsPermissionsPanelComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `<nxs-permissions-panel
    [documentId]="uid()"
    editorMode="dialog"
    documentNoun="folder"
    [dialogRights]="rights"
    [addRequest]="request()"
    [permissionsChanged]="changed"
  />`,
})
class HostComponent {
  readonly uid = signal('doc-1');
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
  let docs: Record<string, ReturnType<typeof vi.fn>>;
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
      replacePermission: replace,
      removePermissionById: remove,
      blockPermissionInheritance: vi.fn(() => of({})),
      unblockPermissionInheritance: vi.fn(() => of({})),
      addPermission: vi.fn(() => of({})),
      searchUsersGroups: vi.fn(() => of([])),
    };
    docs = documents as never;
    reads = documents.getDocumentPermissions as never;
    await TestBed.configureTestingModule({
      imports: [HostComponent, InlineHostComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: DocumentDetailService, useValue: documents },
        { provide: CURRENT_USERNAME, useValue: () => 'Administrator' },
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
      reads
        .mockReturnValueOnce(of(doc([MEMBERS, NORA])))
        .mockReturnValueOnce(of(doc([MEMBERS, NORA])))
        .mockReturnValueOnce(of(doc([MEMBERS])));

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
      reads
        .mockReturnValueOnce(of(doc([changed])))
        .mockReturnValueOnce(of(doc([changed])))
        .mockReturnValue(of(doc([MEMBERS])));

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

  describe('as the design has it: changes at once, a toast for each', () => {
    const ADMIN = { username: 'admin', label: 'Administrator', permission: 'Everything' };
    const INHERITED = { username: 'Administrator', permission: 'Everything' };
    const removeButton = (who: string) =>
      [...el().querySelectorAll<HTMLButtonElement>('button')].find(
        (button) =>
          button.getAttribute('aria-label')?.startsWith(`Remove`) &&
          button.getAttribute('aria-label')?.endsWith(` for ${who}`),
      );

    it('shows the right as text, with no All permissions box, selects or Save bar', async () => {
      await mount(doc([MEMBERS]));

      expect(el().querySelector('mat-select')).toBeNull();
      expect(el().textContent).not.toContain('All permissions');
      expect(el().querySelector('.nxs-permissions-panel__pending')).toBeNull();
    });

    it('removes an entry at once and says so with Undo, with no "Saved" line in the page', async () => {
      await mount(doc([MEMBERS, NORA]));
      reads
        .mockReturnValueOnce(of(doc([MEMBERS, NORA])))
        .mockReturnValueOnce(of(doc([MEMBERS, NORA])))
        .mockReturnValueOnce(of(doc([MEMBERS])));

      removeButton('nora')?.click();
      await settle();

      expect(remove).toHaveBeenCalledTimes(1);
      expect(show.mock.calls[0][0]).toBe('Removed Read for Nora Ellis.');
      expect(toastAction().label).toBe('Undo');
      expect(fixture.componentInstance.changed).toHaveBeenCalled();
      expect(el().textContent).not.toContain('Saved');
      expect(el().textContent).not.toContain('Nora Ellis');
    });

    it('writes the entry back when that removal is undone', async () => {
      await mount(doc([MEMBERS, NORA]));
      reads
        .mockReturnValueOnce(of(doc([MEMBERS, NORA])))
        .mockReturnValueOnce(of(doc([MEMBERS, NORA])))
        .mockReturnValueOnce(of(doc([MEMBERS])));
      removeButton('nora')?.click();
      await settle();
      reads.mockReturnValueOnce(of(doc([MEMBERS]))).mockReturnValueOnce(of(doc([MEMBERS, NORA])));

      toastAction().run();
      await settle();

      expect(docs['addPermission']).toHaveBeenCalledTimes(1);
      expect(docs['addPermission'].mock.calls[0][1]).toMatchObject({
        username: 'nora',
        permission: 'Read',
      });
      expect(el().textContent).toContain('Nora Ellis');
    });

    it('moves focus to the next Edit button after a removal', async () => {
      await mount(doc([MEMBERS, NORA]));
      reads
        .mockReturnValueOnce(of(doc([MEMBERS, NORA])))
        .mockReturnValueOnce(of(doc([MEMBERS, NORA])))
        .mockReturnValueOnce(of(doc([MEMBERS])));

      removeButton('nora')?.click();
      await settle();

      expect(document.activeElement?.getAttribute('data-edit-principal')).toBe('members');
    });

    it('refuses to remove the last Manage everything, and says why', async () => {
      await mount(doc([ADMIN]));

      removeButton('admin')?.click();
      await settle();

      expect(remove).not.toHaveBeenCalled();
      expect(show.mock.calls[0][0]).toContain('This is the last Manage everything permission');
    });

    it('lets one Manage everything go while another is inherited', async () => {
      await mount(doc([ADMIN], [INHERITED]));
      reads
        .mockReturnValueOnce(of(doc([ADMIN], [INHERITED])))
        .mockReturnValueOnce(of(doc([ADMIN], [INHERITED])))
        .mockReturnValueOnce(of(doc([], [INHERITED])));

      removeButton('admin')?.click();
      await settle();

      expect(remove).toHaveBeenCalledTimes(1);
    });

    it('blocks inheritance with a toast and Undo, keeping the inherited table, dimmed', async () => {
      await mount(doc([MEMBERS], [INHERITED]));
      reads
        .mockReturnValueOnce(of(doc([MEMBERS], [INHERITED])))
        .mockReturnValueOnce(of(doc([MEMBERS], [INHERITED], true)));

      el().querySelector<HTMLButtonElement>('[data-inheritance-toggle]')?.click();
      await settle();

      expect(docs['blockPermissionInheritance']).toHaveBeenCalledTimes(1);
      expect(show.mock.calls[0][0]).toBe('Inheritance is blocked for “Mustang launch campaign”.');
      expect(toastAction().label).toBe('Undo');
      expect(el().querySelector('table.nxs-permissions-panel__table--muted')).not.toBeNull();
      expect(document.activeElement?.hasAttribute('data-inheritance-toggle')).toBe(true);
    });

    it('allows it again on Undo, without another toast', async () => {
      await mount(doc([MEMBERS], [INHERITED]));
      reads
        .mockReturnValueOnce(of(doc([MEMBERS], [INHERITED])))
        .mockReturnValueOnce(of(doc([MEMBERS], [INHERITED], true)));
      el().querySelector<HTMLButtonElement>('[data-inheritance-toggle]')?.click();
      await settle();
      reads.mockReturnValueOnce(of(doc([MEMBERS], [INHERITED])));

      toastAction().run();
      await settle();

      expect(docs['unblockPermissionInheritance']).toHaveBeenCalledTimes(1);
      expect(show).toHaveBeenCalledTimes(1);
      expect(el().querySelector('table.nxs-permissions-panel__table--muted')).toBeNull();
    });
  });

  describe('when the review asked for more care', () => {
    const ADMIN = { username: 'admin', label: 'Administrator', permission: 'Everything' };
    const removeButton = (who: string) =>
      [...el().querySelectorAll<HTMLButtonElement>('button')].find(
        (button) =>
          button.getAttribute('aria-label')?.startsWith('Remove') &&
          button.getAttribute('aria-label')?.endsWith(` for ${who}`),
      );

    it('ignores a dialog result that arrives after the panel moved to another document', async () => {
      const result = new Subject<NxsPermissionDialogResult | undefined>();
      await mount(doc([MEMBERS]));
      open.mockReturnValue({ afterClosed: () => result } as never);
      fixture.componentInstance.request.set(1);
      await settle();
      reads.mockReturnValueOnce(of(doc([NORA])));
      fixture.componentInstance.uid.set('doc-2');
      await settle();
      const readsBefore = reads.mock.calls.length;

      result.next({
        mode: 'add',
        principals: [{ id: 'nora', label: 'Nora Ellis' }],
        permission: 'Read',
        begin: null,
        end: null,
      });
      await settle();

      expect(reads.mock.calls.length).toBe(readsBefore);
      expect(show).not.toHaveBeenCalled();
      expect(error).not.toHaveBeenCalled();
    });

    it('refuses an Undo after the panel moved to another document, and writes nothing', async () => {
      await mount(doc([MEMBERS, NORA]));
      reads
        .mockReturnValueOnce(of(doc([MEMBERS, NORA])))
        .mockReturnValueOnce(of(doc([MEMBERS, NORA])))
        .mockReturnValueOnce(of(doc([MEMBERS])));
      removeButton('nora')?.click();
      await settle();
      reads.mockReturnValueOnce(of(doc([NORA])));
      fixture.componentInstance.uid.set('doc-2');
      await settle();

      toastAction().run();
      await settle();

      expect(docs['addPermission']).not.toHaveBeenCalled();
      expect(error.mock.calls[0][0]).toBe('The change could not be undone.');
    });

    it('offers no Undo for a removed denial, since adding it back would grant the right', async () => {
      const denial = { username: 'nora', label: 'Nora Ellis', permission: 'Read', granted: false };
      await mount(doc([MEMBERS, denial]));
      reads
        .mockReturnValueOnce(of(doc([MEMBERS, denial])))
        .mockReturnValueOnce(of(doc([MEMBERS, denial])))
        .mockReturnValueOnce(of(doc([MEMBERS])));

      removeButton('nora')?.click();
      await settle();

      expect(remove).toHaveBeenCalledTimes(1);
      expect(show.mock.calls[0][0]).toBe('Removed Read for Nora Ellis.');
      expect((show.mock.calls[0][1] as { action?: unknown }).action).toBeUndefined();
    });

    it('does not count a grant that has ended as a manager, so the only one in force stays', async () => {
      const ended = { username: 'old', permission: 'Everything', status: 'archived' };
      await mount(doc([ADMIN, ended]));

      removeButton('admin')?.click();
      await settle();

      expect(remove).not.toHaveBeenCalled();
      expect(show.mock.calls[0][0]).toContain('This is the last Manage everything permission');
    });

    it('lets a grant that has ended be cleaned up, as it protects nobody', async () => {
      const ended = { username: 'old', permission: 'Everything', status: 'archived' };
      await mount(doc([ADMIN, ended]));
      reads
        .mockReturnValueOnce(of(doc([ADMIN, ended])))
        .mockReturnValueOnce(of(doc([ADMIN, ended])))
        .mockReturnValueOnce(of(doc([ADMIN])));

      removeButton('old')?.click();
      await settle();

      expect(remove).toHaveBeenCalledTimes(1);
    });

    it('puts a removed entry back with the instants Nuxeo held, not the days they fall on', async () => {
      const end = '2099-12-31T04:59:59.000Z';
      const dated = { ...NORA, begin: '2099-01-01T05:00:00.000Z', end };
      await mount(doc([MEMBERS, dated]));
      reads
        .mockReturnValueOnce(of(doc([MEMBERS, dated])))
        .mockReturnValueOnce(of(doc([MEMBERS, dated])))
        .mockReturnValueOnce(of(doc([MEMBERS])));
      removeButton('nora')?.click();
      await settle();
      reads.mockReturnValueOnce(of(doc([MEMBERS]))).mockReturnValueOnce(of(doc([MEMBERS, dated])));

      toastAction().run();
      await settle();

      expect(docs['addPermission'].mock.calls[0][1]).toMatchObject({
        begin: '2099-01-01T05:00:00.000Z',
        end,
      });
    });
  });

  describe('when a write goes wrong', () => {
    const removeButton = (who: string) =>
      [...el().querySelectorAll<HTMLButtonElement>('button')].find(
        (button) =>
          button.getAttribute('aria-label')?.startsWith('Remove') &&
          button.getAttribute('aria-label')?.endsWith(` for ${who}`),
      );
    const alerts = () => el().querySelectorAll('.nxs-permissions-panel__alert');

    it('writes nothing, and says so, when the list cannot be read before a removal', async () => {
      await mount(doc([MEMBERS, NORA]));
      reads.mockReturnValueOnce(throwError(() => ({ status: 500 })));

      removeButton('nora')?.click();
      await settle();

      expect(remove).not.toHaveBeenCalled();
      expect(alerts()).toHaveLength(1);
      expect(show).not.toHaveBeenCalled();
    });

    it('shows the panel’s own alert, with no toast, when Nuxeo rejects the removal', async () => {
      await mount(doc([MEMBERS, NORA]));
      reads
        .mockReturnValueOnce(of(doc([MEMBERS, NORA])))
        .mockReturnValueOnce(of(doc([MEMBERS, NORA])))
        .mockReturnValueOnce(of(doc([MEMBERS, NORA])));
      remove.mockReturnValueOnce(throwError(() => ({ status: 500 })));

      removeButton('nora')?.click();
      await settle();

      expect(alerts()).toHaveLength(1);
      expect(show).not.toHaveBeenCalled();
      expect(fixture.componentInstance.changed).toHaveBeenCalled();
    });

    it('refuses a removal of an entry someone else already changed, and tells the host nothing', async () => {
      await mount(doc([MEMBERS, NORA]));
      reads.mockReturnValueOnce(of(doc([MEMBERS]))).mockReturnValueOnce(of(doc([MEMBERS])));

      removeButton('nora')?.click();
      await settle();

      expect(remove).not.toHaveBeenCalled();
      expect(alerts()).toHaveLength(1);
      expect(fixture.componentInstance.changed).not.toHaveBeenCalled();
    });

    it('says the outcome is unknown when the list cannot be read back after a removal', async () => {
      await mount(doc([MEMBERS, NORA]));
      reads
        .mockReturnValueOnce(of(doc([MEMBERS, NORA])))
        .mockReturnValueOnce(of(doc([MEMBERS, NORA])))
        .mockReturnValueOnce(throwError(() => ({ status: 500 })));

      removeButton('nora')?.click();
      await settle();

      expect(remove).toHaveBeenCalledTimes(1);
      expect(alerts()).toHaveLength(1);
      expect(fixture.componentInstance.changed).toHaveBeenCalled();
    });

    it('says an Undo failed when Nuxeo rejects the entry being put back', async () => {
      await mount(doc([MEMBERS, NORA]));
      reads
        .mockReturnValueOnce(of(doc([MEMBERS, NORA])))
        .mockReturnValueOnce(of(doc([MEMBERS, NORA])))
        .mockReturnValueOnce(of(doc([MEMBERS])));
      removeButton('nora')?.click();
      await settle();
      reads.mockReturnValueOnce(of(doc([MEMBERS]))).mockReturnValueOnce(of(doc([MEMBERS])));
      docs['addPermission'].mockReturnValueOnce(throwError(() => ({ status: 500 })));

      toastAction().run();
      await settle();

      expect(error.mock.calls[0][0]).toBe('The change could not be undone.');
    });

    it('says an Undo failed when the list cannot be read before it', async () => {
      await mount(doc([MEMBERS, NORA]));
      reads
        .mockReturnValueOnce(of(doc([MEMBERS, NORA])))
        .mockReturnValueOnce(of(doc([MEMBERS, NORA])))
        .mockReturnValueOnce(of(doc([MEMBERS])));
      removeButton('nora')?.click();
      await settle();
      reads.mockReturnValueOnce(throwError(() => ({ status: 500 })));

      toastAction().run();
      await settle();

      expect(docs['addPermission']).not.toHaveBeenCalled();
      expect(error.mock.calls[0][0]).toBe('The change could not be undone.');
    });

    it('says why inheritance could not be changed, and offers no Undo', async () => {
      await mount(doc([MEMBERS]));
      reads.mockReturnValueOnce(of(doc([MEMBERS])));
      docs['blockPermissionInheritance'].mockReturnValueOnce(
        throwError(() => ({ error: { message: 'Not allowed' } })),
      );

      el().querySelector<HTMLButtonElement>('[data-inheritance-toggle]')?.click();
      await settle();

      expect(el().querySelector('.nxs-permissions-panel__field-error')?.textContent).toContain(
        'Not allowed',
      );
      expect(show).not.toHaveBeenCalled();
    });

    it('still stages a removal for the panel’s own Save when it is not in dialog mode', async () => {
      reads.mockReturnValueOnce(of(doc([MEMBERS, NORA])));
      const inline = TestBed.createComponent(InlineHostComponent);
      fixture = inline as never;
      inline.detectChanges();
      await inline.whenStable();
      inline.detectChanges();

      removeButton('nora')?.click();
      inline.detectChanges();
      await inline.whenStable();

      expect(remove).not.toHaveBeenCalled();
      expect(el().querySelector('.nxs-permissions-panel__pending')).not.toBeNull();
    });
  });

  describe('when the review asked for exactness', () => {
    const ADMIN = { username: 'admin', label: 'Administrator', permission: 'Everything' };
    const OTHER = { username: 'other', label: 'Other Manager', permission: 'Everything' };
    const removeButton = (who: string) =>
      [...el().querySelectorAll<HTMLButtonElement>('button')].find(
        (button) =>
          button.getAttribute('aria-label')?.startsWith('Remove') &&
          button.getAttribute('aria-label')?.endsWith(` for ${who}`),
      );

    it('checks the last manager again against the list as it is now, and sends nothing', async () => {
      // The panel shows two managers; by the time of the click, another session has removed one.
      await mount(doc([ADMIN, OTHER]));
      reads.mockReturnValueOnce(of(doc([ADMIN])));

      removeButton('admin')?.click();
      await settle();

      expect(remove).not.toHaveBeenCalled();
      expect(show.mock.calls[0][0]).toContain('This is the last Manage everything permission');
    });

    it('undoes only the entry the dialog wrote, not another manager’s for the same person and right', async () => {
      const mine = { ...NORA, begin: null, end: '2099-12-31T00:00:00.000Z' };
      const theirs = { ...NORA, begin: null, end: '2098-06-30T00:00:00.000Z' };
      await mount(doc([MEMBERS]), doc([MEMBERS, mine, theirs]));
      closeWith({
        mode: 'add',
        principals: [{ id: 'nora', label: 'Nora Ellis' }],
        permission: 'Read',
        begin: null,
        end: '2099-12-31',
      });
      fixture.componentInstance.request.set(1);
      await settle();
      reads
        .mockReturnValueOnce(of(doc([MEMBERS, mine, theirs])))
        .mockReturnValueOnce(of(doc([MEMBERS, mine, theirs])))
        .mockReturnValueOnce(of(doc([MEMBERS, theirs])));

      toastAction().run();
      await settle();

      expect(remove).toHaveBeenCalledTimes(1);
    });

    it('keeps the panel busy while it reads again after a dialog, so a removal cannot race it', async () => {
      const refresh = new Subject<NuxeoDocument>();
      await mount(doc([MEMBERS, NORA]));
      reads.mockReturnValueOnce(refresh as never);
      closeWith({
        mode: 'add',
        principals: [{ id: 'nora', label: 'Nora Ellis' }],
        permission: 'Read',
        begin: null,
        end: null,
      });
      fixture.componentInstance.request.set(1);
      await settle();

      expect(removeButton('nora')?.disabled).toBe(true);
      expect(el().querySelector<HTMLButtonElement>('[data-inheritance-toggle]')?.disabled).toBe(
        true,
      );

      refresh.next(doc([MEMBERS, NORA]));
      refresh.complete();
      await settle();

      expect(removeButton('nora')?.disabled).toBe(false);
    });

    it('keeps the mail warning when a later person is refused', async () => {
      await mount(doc([MEMBERS]), doc([MEMBERS, NORA]));
      closeWith({
        mode: 'add',
        principals: [{ id: 'nora', label: 'Nora Ellis' }],
        permission: 'Read',
        begin: null,
        end: null,
        mailFailureKey: 'permissions.notification.create-mail-failed',
        refused: { label: 'Max Tromp', error: { error: { message: 'No such user' } } },
      });

      fixture.componentInstance.request.set(1);
      await settle();

      expect(error.mock.calls[0][0]).toMatch(/Max Tromp could not be added: No such user .+/);
    });
  });

  describe('when an Undo meets other changes', () => {
    const MAX = { username: 'max', label: 'Max Tromp', permission: 'Read' };
    const removeButton = (who: string) =>
      [...el().querySelectorAll<HTMLButtonElement>('button')].find(
        (button) =>
          button.getAttribute('aria-label')?.startsWith('Remove') &&
          button.getAttribute('aria-label')?.endsWith(` for ${who}`),
      );

    it('will not start while another change is still being written, and writes nothing', async () => {
      await mount(doc([MEMBERS, NORA]));
      reads
        .mockReturnValueOnce(of(doc([MEMBERS, NORA])))
        .mockReturnValueOnce(of(doc([MEMBERS, NORA])))
        .mockReturnValueOnce(of(doc([NORA])));
      removeButton('members')?.click();
      await settle();
      // The first Undo is on screen; now a change of inheritance starts and has not finished.
      reads.mockReturnValueOnce(of(doc([NORA])));
      docs['blockPermissionInheritance'].mockReturnValueOnce(new Subject());
      el().querySelector<HTMLButtonElement>('[data-inheritance-toggle]')?.click();
      await settle();

      toastAction().run();
      await settle();

      expect(docs['addPermission']).not.toHaveBeenCalled();
      expect(error.mock.calls[0][0]).toBe('The change could not be undone.');
    });

    it('shows what an Undo that stopped partway did, and tells the host', async () => {
      const added: NxsPermissionDialogResult = {
        mode: 'add',
        principals: [
          { id: 'nora', label: 'Nora Ellis' },
          { id: 'max', label: 'Max Tromp' },
        ],
        permission: 'Read',
        begin: null,
        end: null,
      };
      await mount(doc([MEMBERS]), doc([MEMBERS, NORA, MAX]));
      closeWith(added);
      fixture.componentInstance.request.set(1);
      await settle();
      fixture.componentInstance.changed.mockClear();
      // The first removal works, the second is rejected: Nora is gone, Max is not.
      remove.mockReturnValueOnce(of({})).mockReturnValueOnce(throwError(() => ({ status: 500 })));
      reads
        .mockReturnValueOnce(of(doc([MEMBERS, NORA, MAX])))
        .mockReturnValueOnce(of(doc([MEMBERS, NORA, MAX])))
        .mockReturnValueOnce(of(doc([MEMBERS, MAX])));

      toastAction().run();
      await settle();

      expect(error.mock.calls[0][0]).toBe('The change could not be undone.');
      expect(el().textContent).not.toContain('Nora Ellis');
      expect(el().textContent).toContain('Max Tromp');
      expect(fixture.componentInstance.changed).toHaveBeenCalled();
    });

    it('reads the list again when an Undo’s writes were answered but could not be read back', async () => {
      const added: NxsPermissionDialogResult = {
        mode: 'add',
        principals: [{ id: 'nora', label: 'Nora Ellis' }],
        permission: 'Read',
        begin: null,
        end: null,
      };
      await mount(doc([MEMBERS]), doc([MEMBERS, NORA]));
      closeWith(added);
      fixture.componentInstance.request.set(1);
      await settle();
      fixture.componentInstance.changed.mockClear();
      reads
        .mockReturnValueOnce(of(doc([MEMBERS, NORA])))
        .mockReturnValueOnce(of(doc([MEMBERS, NORA])))
        .mockReturnValueOnce(throwError(() => ({ status: 500 })))
        .mockReturnValueOnce(of(doc([MEMBERS])));

      toastAction().run();
      await settle();

      expect(error.mock.calls[0][0]).toBe('The change could not be undone.');
      expect(el().textContent).not.toContain('Nora Ellis');
      expect(fixture.componentInstance.changed).toHaveBeenCalled();
    });

    it('offers no Undo for an edit that changed nothing', async () => {
      const entry = {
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
      await mount(doc([MEMBERS]), doc([MEMBERS]));
      closeWith({
        mode: 'edit',
        principals: [{ id: 'members', label: 'Members group' }],
        permission: 'Read',
        begin: null,
        end: null,
        before: entry,
      });
      el().querySelector<HTMLButtonElement>('[data-edit-principal="members"]')?.click();
      await settle();

      expect(show.mock.calls[0][0]).toBe('Updated the permission for Members group.');
      expect((show.mock.calls[0][1] as { action?: unknown }).action).toBeUndefined();
    });
  });

  describe('when two grants differ only by the second they end', () => {
    const removeButton = (who: string) =>
      [...el().querySelectorAll<HTMLButtonElement>('button')].find(
        (button) =>
          button.getAttribute('aria-label')?.startsWith('Remove') &&
          button.getAttribute('aria-label')?.endsWith(` for ${who}`),
      );

    it('undoes only the one the dialog wrote, to the second', async () => {
      const mine = { ...NORA, end: '2099-12-31T23:59:59.000Z' };
      const theirs = { ...NORA, end: '2099-12-31T00:00:00.000Z' };
      await mount(doc([MEMBERS]), doc([MEMBERS, mine, theirs]));
      closeWith({
        mode: 'add',
        principals: [{ id: 'nora', label: 'Nora Ellis' }],
        permission: 'Read',
        begin: null,
        end: '2099-12-31T23:59:59.000Z',
      });
      fixture.componentInstance.request.set(1);
      await settle();
      reads
        .mockReturnValueOnce(of(doc([MEMBERS, mine, theirs])))
        .mockReturnValueOnce(of(doc([MEMBERS, mine, theirs])))
        .mockReturnValueOnce(of(doc([MEMBERS, theirs])));

      toastAction().run();
      await settle();

      expect(remove).toHaveBeenCalledTimes(1);
      expect(remove.mock.calls[0]).toContain(
        'nora:Read:true:Administrator:::2099-12-31T23:59:59.000Z',
      );
    });

    it('stays busy while it recovers from an Undo whose writes could not be read back', async () => {
      const recovery = new Subject<NuxeoDocument>();
      await mount(doc([MEMBERS, NORA]));
      reads
        .mockReturnValueOnce(of(doc([MEMBERS, NORA])))
        .mockReturnValueOnce(of(doc([MEMBERS, NORA])));
      reads.mockReturnValueOnce(of(doc([MEMBERS])));
      removeButton('nora')?.click();
      await settle();
      // Undo: its own read, then its re-read fails, then the recovery read is held open.
      reads
        .mockReturnValueOnce(of(doc([MEMBERS])))
        .mockReturnValueOnce(throwError(() => ({ status: 500 })))
        .mockReturnValueOnce(recovery as never);

      toastAction().run();
      await settle();

      expect(removeButton('members')?.disabled).toBe(true);
      expect(el().querySelector<HTMLButtonElement>('[data-inheritance-toggle]')?.disabled).toBe(
        true,
      );

      recovery.next(doc([MEMBERS, NORA]));
      recovery.complete();
      await settle();

      expect(removeButton('members')?.disabled).toBe(false);
    });
  });

  describe('when an Undo or a Block touches who can manage', () => {
    const BOSS = { username: 'boss', label: 'Boss', permission: 'Everything' };
    const DEPUTY = { username: 'deputy', label: 'Deputy', permission: 'Everything' };
    const INHERITED = { username: 'Administrator', permission: 'Everything' };

    it('will not undo an added manager once the other manager has been removed', async () => {
      await mount(doc([BOSS]), doc([BOSS, DEPUTY]));
      closeWith({
        mode: 'add',
        principals: [{ id: 'deputy', label: 'Deputy' }],
        permission: 'Everything',
        begin: null,
        end: null,
      });
      fixture.componentInstance.request.set(1);
      await settle();
      // Another session removes Boss; undoing Deputy's grant would now leave nobody in charge.
      reads.mockReturnValueOnce(of(doc([DEPUTY])));

      toastAction().run();
      await settle();

      expect(remove).not.toHaveBeenCalled();
      expect(show.mock.calls[1][0]).toContain('This is the last Manage everything permission');
    });

    it('takes back the manager entries a Block created when the Block is undone, and only those', async () => {
      const created = [
        { username: 'Administrator', permission: 'Everything' },
        { username: 'administrators', permission: 'Everything', creator: null },
      ];
      const preExisting = { username: 'members', label: 'Members group', permission: 'Read' };
      await mount(doc([preExisting], [INHERITED]));
      // The list read just before blocking, then the one read back, holding what the block added.
      reads
        .mockReturnValueOnce(of(doc([preExisting], [INHERITED])))
        .mockReturnValueOnce(of(doc([preExisting, ...created], [INHERITED], true)));
      el().querySelector<HTMLButtonElement>('[data-inheritance-toggle]')?.click();
      await settle();
      // Undo: allow again (read back with the entries still there), then the cleanup's own reads.
      reads
        .mockReturnValueOnce(of(doc([preExisting, ...created], [INHERITED])))
        .mockReturnValueOnce(of(doc([preExisting, ...created], [INHERITED])))
        .mockReturnValueOnce(of(doc([preExisting, ...created], [INHERITED])))
        .mockReturnValueOnce(of(doc([preExisting], [INHERITED])));

      toastAction().run();
      await settle();

      expect(docs['unblockPermissionInheritance']).toHaveBeenCalledTimes(1);
      expect(remove).toHaveBeenCalledTimes(2);
      const removed = remove.mock.calls.map((call) => String(call[1]));
      expect(
        removed.every((id) => id.startsWith('Administrator:') || id.startsWith('administrators:')),
      ).toBe(true);
    });

    it('leaves a created manager in place when taking it back would leave nobody in charge', async () => {
      const created = [{ username: 'Administrator', permission: 'Everything' }];
      await mount(doc([MEMBERS], []));
      reads
        .mockReturnValueOnce(of(doc([MEMBERS], [])))
        .mockReturnValueOnce(of(doc([MEMBERS, ...created], [], true)));
      el().querySelector<HTMLButtonElement>('[data-inheritance-toggle]')?.click();
      await settle();
      // Nothing is inherited, so the entry the block created is the only manager.
      reads
        .mockReturnValueOnce(of(doc([MEMBERS, ...created], [])))
        .mockReturnValueOnce(of(doc([MEMBERS, ...created], [])));

      toastAction().run();
      await settle();

      expect(docs['unblockPermissionInheritance']).toHaveBeenCalledTimes(1);
      expect(remove).not.toHaveBeenCalled();
    });
  });

  describe('when a Block is undone and the ACL is not what it seemed', () => {
    const INHERITED = { username: 'Administrator', permission: 'Everything' };
    const CREATED = { username: 'administrators', permission: 'Everything', creator: null };
    const BOSS = { username: 'boss', label: 'Boss', permission: 'Everything' };
    const DEPUTY = { username: 'deputy', label: 'Deputy', permission: 'Everything' };
    const blockButton = () => el().querySelector<HTMLButtonElement>('[data-inheritance-toggle]');

    it('leaves alone a manager another session added, which the block did not create', async () => {
      // Someone else's grant (written by another user) appears alongside the block's own.
      const theirs = { username: 'visitor', permission: 'Everything', creator: 'someone-else' };
      await mount(doc([MEMBERS], [INHERITED]));
      reads
        .mockReturnValueOnce(of(doc([MEMBERS], [INHERITED])))
        .mockReturnValueOnce(of(doc([MEMBERS, CREATED, theirs], [INHERITED], true)));
      blockButton()?.click();
      await settle();
      reads
        .mockReturnValueOnce(of(doc([MEMBERS, CREATED, theirs], [INHERITED])))
        .mockReturnValueOnce(of(doc([MEMBERS, CREATED, theirs], [INHERITED])))
        .mockReturnValueOnce(of(doc([MEMBERS, CREATED, theirs], [INHERITED])))
        .mockReturnValueOnce(of(doc([MEMBERS, theirs], [INHERITED])));

      toastAction().run();
      await settle();

      expect(remove).toHaveBeenCalledTimes(1);
      expect(String(remove.mock.calls[0][1])).toMatch(/^administrators:/);
    });

    it('offers no Undo when the list before the block could not be read', async () => {
      await mount(doc([MEMBERS], [INHERITED]));
      reads
        .mockReturnValueOnce(throwError(() => ({ status: 500 })))
        .mockReturnValueOnce(of(doc([MEMBERS, CREATED], [INHERITED], true)));

      blockButton()?.click();
      await settle();

      expect(docs['blockPermissionInheritance']).toHaveBeenCalledTimes(1);
      expect(show.mock.calls[0][0]).toBe('Inheritance is blocked for “Mustang launch campaign”.');
      expect((show.mock.calls[0][1] as { action?: unknown }).action).toBeUndefined();
    });

    it('offers no Undo when the list after the block could not be read', async () => {
      await mount(doc([MEMBERS], [INHERITED]));
      reads
        .mockReturnValueOnce(of(doc([MEMBERS], [INHERITED])))
        .mockReturnValueOnce(throwError(() => ({ status: 500 })))
        .mockReturnValueOnce(of(doc([MEMBERS, CREATED], [INHERITED], true)));

      blockButton()?.click();
      await settle();

      expect((show.mock.calls[0][1] as { action?: unknown }).action).toBeUndefined();
    });

    it('says so when the entries a block added could not be removed because the list was unreadable', async () => {
      await mount(doc([MEMBERS], [INHERITED]));
      reads
        .mockReturnValueOnce(of(doc([MEMBERS], [INHERITED])))
        .mockReturnValueOnce(of(doc([MEMBERS, CREATED], [INHERITED], true)));
      blockButton()?.click();
      await settle();
      reads
        .mockReturnValueOnce(of(doc([MEMBERS, CREATED], [INHERITED])))
        .mockReturnValueOnce(throwError(() => ({ status: 500 })));

      toastAction().run();
      await settle();

      expect(docs['unblockPermissionInheritance']).toHaveBeenCalledTimes(1);
      expect(remove).not.toHaveBeenCalled();
      expect(error.mock.calls[0][0]).toBe(
        'Inheritance is allowed again, but the manager entries the block added could not be removed.',
      );
      expect(el().querySelector<HTMLButtonElement>('[data-inheritance-toggle]')?.disabled).toBe(
        false,
      );
    });

    it('will not undo a change of dates that would leave the only manager not yet in force', async () => {
      const future = new Date(2099, 0, 1).toISOString();
      const pending = { ...DEPUTY, begin: future, end: null, status: 'pending' };
      await mount(doc([BOSS, pending]), doc([BOSS, DEPUTY]));
      closeWith({
        mode: 'edit',
        principals: [{ id: 'deputy', label: 'Deputy' }],
        permission: 'Everything',
        begin: null,
        end: null,
        before: {
          id: 'deputy:Everything:true:Administrator:::',
          username: 'deputy',
          permission: 'Everything',
          granted: true,
          externalUser: false,
          creator: 'Administrator',
          begin: future,
          end: null,
          status: 'pending',
        },
      });
      fixture.componentInstance.request.set(1);
      await settle();
      // Another session removes Boss: restoring the start in 2099 would leave nobody in force.
      reads.mockReturnValueOnce(of(doc([DEPUTY])));

      toastAction().run();
      await settle();

      expect(docs['replacePermission']).not.toHaveBeenCalled();
      expect(show.mock.calls[1][0]).toContain('This is the last Manage everything permission');
    });
  });

  describe('when a change of inheritance is only half known', () => {
    const INHERITED = { username: 'Administrator', permission: 'Everything' };
    const CREATED = { username: 'administrators', permission: 'Everything', creator: null };
    const BOSS = { username: 'boss', label: 'Boss', permission: 'Everything' };
    const blockButton = () => el().querySelector<HTMLButtonElement>('[data-inheritance-toggle]');
    const removeButton = (who: string) =>
      [...el().querySelectorAll<HTMLButtonElement>('button')].find(
        (button) =>
          button.getAttribute('aria-label')?.startsWith('Remove') &&
          button.getAttribute('aria-label')?.endsWith(` for ${who}`),
      );

    it('stays busy until the list has been read again after an unreadable re-read', async () => {
      const recovery = new Subject<NuxeoDocument>();
      await mount(doc([MEMBERS, NORA], [INHERITED]));
      reads
        .mockReturnValueOnce(of(doc([MEMBERS, NORA], [INHERITED])))
        .mockReturnValueOnce(throwError(() => ({ status: 500 })))
        .mockReturnValueOnce(recovery as never);

      blockButton()?.click();
      await settle();

      // The block was written; the list has not been read back, so nothing may be changed yet.
      expect(removeButton('nora')?.disabled).toBe(true);
      expect(blockButton()?.disabled).toBe(true);

      recovery.next(doc([MEMBERS, NORA], [INHERITED], true));
      recovery.complete();
      await settle();

      expect(removeButton('nora')?.disabled).toBe(false);
    });

    it('waits for the recovery read before it takes back a Block’s entries, so that read cannot undo it', async () => {
      const recovery = new Subject<NuxeoDocument>();
      await mount(doc([MEMBERS], [INHERITED]));
      reads
        .mockReturnValueOnce(of(doc([MEMBERS], [INHERITED])))
        .mockReturnValueOnce(of(doc([MEMBERS, CREATED], [INHERITED], true)));
      blockButton()?.click();
      await settle();
      reads
        .mockReturnValueOnce(throwError(() => ({ status: 500 })))
        .mockReturnValueOnce(recovery as never)
        .mockReturnValueOnce(of(doc([MEMBERS, CREATED], [INHERITED])))
        .mockReturnValueOnce(of(doc([MEMBERS, CREATED], [INHERITED])))
        .mockReturnValueOnce(of(doc([MEMBERS], [INHERITED])));

      toastAction().run();
      await settle();
      // Unblocked, but the list is not read back yet: nothing is taken back until it is.
      expect(remove).not.toHaveBeenCalled();

      recovery.next(doc([MEMBERS, CREATED], [INHERITED]));
      recovery.complete();
      await settle();

      expect(remove).toHaveBeenCalledTimes(1);
      expect(String(remove.mock.calls[0][1])).toMatch(/^administrators:/);
    });

    it('does not take back a denial another manager added when an add is undone', async () => {
      const mine = { ...NORA };
      const theirs = { ...NORA, granted: false };
      await mount(doc([MEMBERS]), doc([MEMBERS, mine, theirs]));
      closeWith({
        mode: 'add',
        principals: [{ id: 'nora', label: 'Nora Ellis' }],
        permission: 'Read',
        begin: null,
        end: null,
      });
      fixture.componentInstance.request.set(1);
      await settle();
      reads
        .mockReturnValueOnce(of(doc([MEMBERS, mine, theirs])))
        .mockReturnValueOnce(of(doc([MEMBERS, mine, theirs])))
        .mockReturnValueOnce(of(doc([MEMBERS, theirs])));

      toastAction().run();
      await settle();

      expect(remove).toHaveBeenCalledTimes(1);
      expect(String(remove.mock.calls[0][1])).toContain(':true:');
    });

    it('says the change is unverified when it was written but neither read could confirm it', async () => {
      await mount(doc([MEMBERS], [INHERITED]));
      reads
        .mockReturnValueOnce(of(doc([MEMBERS], [INHERITED])))
        .mockReturnValueOnce(throwError(() => ({ status: 500 })))
        .mockReturnValueOnce(throwError(() => ({ status: 500 })));

      blockButton()?.click();
      await settle();

      expect(el().textContent).toContain('the panel cannot confirm them');
      expect(blockButton()?.disabled).toBe(false);
    });

    it('says an Undo is unverified when it was written but neither read could confirm it', async () => {
      await mount(doc([MEMBERS]), doc([MEMBERS, NORA]));
      closeWith({
        mode: 'add',
        principals: [{ id: 'nora', label: 'Nora Ellis' }],
        permission: 'Read',
        begin: null,
        end: null,
      });
      fixture.componentInstance.request.set(1);
      await settle();
      reads
        .mockReturnValueOnce(of(doc([MEMBERS, NORA])))
        .mockReturnValueOnce(of(doc([MEMBERS, NORA])))
        .mockReturnValueOnce(throwError(() => ({ status: 500 })))
        .mockReturnValueOnce(throwError(() => ({ status: 500 })));

      toastAction().run();
      await settle();

      expect(el().textContent).toContain('the panel cannot confirm them');
    });

    it('removes only its own entry when another manager made the same grant at the same time', async () => {
      const mine = { ...NORA, creator: 'Administrator' };
      const theirs = { ...NORA, creator: 'other-manager' };
      await mount(doc([MEMBERS]), doc([MEMBERS, mine, theirs]));
      closeWith({
        mode: 'add',
        principals: [{ id: 'nora', label: 'Nora Ellis' }],
        permission: 'Read',
        begin: null,
        end: null,
      });
      fixture.componentInstance.request.set(1);
      await settle();
      reads
        .mockReturnValueOnce(of(doc([MEMBERS, mine, theirs])))
        .mockReturnValueOnce(of(doc([MEMBERS, mine, theirs])))
        .mockReturnValueOnce(of(doc([MEMBERS, theirs])));

      toastAction().run();
      await settle();

      expect(remove).toHaveBeenCalledTimes(1);
      expect(String(remove.mock.calls[0][1])).toContain(':Administrator:');
    });

    it('removes nothing when the only entry left that matches was granted by someone else', async () => {
      const theirs = { ...NORA, creator: 'other-manager' };
      // Our own entry is gone by the time the list is read, and another manager's same grant is
      // there instead: it is the only candidate, and not ours.
      await mount(doc([MEMBERS]), doc([MEMBERS, theirs]));
      closeWith({
        mode: 'add',
        principals: [{ id: 'nora', label: 'Nora Ellis' }],
        permission: 'Read',
        begin: null,
        end: null,
      });
      fixture.componentInstance.request.set(1);
      await settle();

      toastAction().run();
      await settle();

      expect(remove).not.toHaveBeenCalled();
      expect(error.mock.calls[0][0]).toBe('The change could not be undone.');
    });

    it('puts a removed entry back as its original granter made it', async () => {
      const theirs = { ...NORA, creator: 'other-manager' };
      await mount(doc([MEMBERS, theirs]));
      reads
        .mockReturnValueOnce(of(doc([MEMBERS, theirs])))
        .mockReturnValueOnce(of(doc([MEMBERS, theirs])))
        .mockReturnValueOnce(of(doc([MEMBERS])));
      [...el().querySelectorAll<HTMLButtonElement>('button')]
        .find(
          (button) =>
            button.getAttribute('aria-label')?.startsWith('Remove') &&
            button.getAttribute('aria-label')?.endsWith(' for nora'),
        )
        ?.click();
      await settle();
      reads.mockReturnValueOnce(of(doc([MEMBERS]))).mockReturnValueOnce(of(doc([MEMBERS, theirs])));

      toastAction().run();
      await settle();

      expect(docs['addPermission'].mock.calls[0][1]).toMatchObject({ creator: 'other-manager' });
    });

    it('takes back the manager entries a block adds when an Allow is undone', async () => {
      // Blocked, with a local manager of its own, and none of the entries a block adds.
      await mount(doc([MEMBERS, BOSS], [INHERITED], true));
      reads.mockReturnValueOnce(of(doc([MEMBERS, BOSS], [INHERITED])));
      blockButton()?.click();
      await settle();
      expect(show.mock.calls[0][0]).toBe(
        'Inheritance is allowed again for “Mustang launch campaign”.',
      );
      // Undo blocks again, which adds the administrators group; the entry is then taken back.
      reads
        .mockReturnValueOnce(of(doc([MEMBERS, BOSS], [INHERITED])))
        .mockReturnValueOnce(of(doc([MEMBERS, BOSS, CREATED], [INHERITED], true)))
        .mockReturnValueOnce(of(doc([MEMBERS, BOSS, CREATED], [INHERITED], true)))
        .mockReturnValueOnce(of(doc([MEMBERS, BOSS, CREATED], [INHERITED], true)))
        .mockReturnValueOnce(of(doc([MEMBERS, BOSS], [INHERITED], true)));

      toastAction().run();
      await settle();

      expect(docs['blockPermissionInheritance']).toHaveBeenCalledTimes(1);
      expect(remove).toHaveBeenCalledTimes(1);
      expect(String(remove.mock.calls[0][1])).toMatch(/^administrators:/);
    });
  });

  describe('when the second round of review asked for what is fresh and what is exact', () => {
    const removeBtn = (who: string) =>
      [...el().querySelectorAll<HTMLButtonElement>('button')].find(
        (button) =>
          button.getAttribute('aria-label')?.startsWith('Remove') &&
          button.getAttribute('aria-label')?.endsWith(` for ${who}`),
      );

    it('refuses to remove the only manager when the fresh list shows the pending grant now in force', async () => {
      const pending = {
        username: 'boss',
        label: 'Boss',
        permission: 'Everything',
        status: 'pending',
      };
      const started = { ...pending, status: 'effective' };
      await mount(doc([pending]));
      reads.mockReturnValueOnce(of(doc([started])));

      removeBtn('boss')?.click();
      await settle();

      expect(remove).not.toHaveBeenCalled();
      expect(show.mock.calls[0][0]).toContain('This is the last Manage everything permission');
    });

    it('does not undo an added grant that only starts the same day at another hour', async () => {
      const mine = { ...NORA, begin: '2099-01-01T05:00:00.000Z', end: '2099-12-31T04:59:59.000Z' };
      const theirs = {
        ...NORA,
        begin: '2099-01-01T11:00:00.000Z',
        end: '2099-12-31T04:59:59.000Z',
      };
      await mount(doc([MEMBERS]), doc([MEMBERS, mine, theirs]));
      closeWith({
        mode: 'add',
        principals: [{ id: 'nora', label: 'Nora Ellis' }],
        permission: 'Read',
        begin: mine.begin,
        end: mine.end,
      });
      fixture.componentInstance.request.set(1);
      await settle();
      reads
        .mockReturnValueOnce(of(doc([MEMBERS, mine, theirs])))
        .mockReturnValueOnce(of(doc([MEMBERS, mine, theirs])))
        .mockReturnValueOnce(of(doc([MEMBERS, theirs])));

      toastAction().run();
      await settle();

      expect(remove).toHaveBeenCalledTimes(1);
      expect(String(remove.mock.calls[0][1])).toContain('2099-01-01T05:00:00.000Z');
    });

    it('leaves a dated manager alone when a block is undone: only permanent entries are the block’s', async () => {
      const INHERITED = { username: 'Administrator', permission: 'Everything' };
      const CREATED = { username: 'administrators', permission: 'Everything', creator: null };
      const dated = {
        username: 'visitor',
        permission: 'Everything',
        creator: 'visitor',
        end: '2099-12-31T04:59:59.000Z',
      };
      await mount(doc([MEMBERS], [INHERITED]));
      reads
        .mockReturnValueOnce(of(doc([MEMBERS], [INHERITED])))
        .mockReturnValueOnce(of(doc([MEMBERS, CREATED, dated], [INHERITED], true)));
      el().querySelector<HTMLButtonElement>('[data-inheritance-toggle]')?.click();
      await settle();
      reads
        .mockReturnValueOnce(of(doc([MEMBERS, CREATED, dated], [INHERITED])))
        .mockReturnValueOnce(of(doc([MEMBERS, CREATED, dated], [INHERITED])))
        .mockReturnValueOnce(of(doc([MEMBERS, CREATED, dated], [INHERITED])))
        .mockReturnValueOnce(of(doc([MEMBERS, dated], [INHERITED])));

      toastAction().run();
      await settle();

      expect(remove).toHaveBeenCalledTimes(1);
      expect(String(remove.mock.calls[0][1])).toMatch(/^administrators:/);
    });
  });

  describe('when the dialog reports an edit it could not read back, or a person holds several entries', () => {
    const before: NuxeoAce = {
      id: 'nora:Read:true:Administrator::',
      username: 'nora',
      permission: 'Read',
      granted: true,
      externalUser: false,
      creator: 'Administrator',
      begin: null,
      end: null,
      status: 'effective',
    };
    const edited: NxsPermissionDialogResult = {
      mode: 'edit',
      principals: [{ id: 'nora', label: 'Nora Ellis' }],
      permission: 'ReadWrite',
      begin: null,
      end: null,
      before,
    };

    it('keeps a warning, with its reload, when the list cannot be read after the dialog', async () => {
      await mount(doc([NORA]));
      reads.mockReturnValueOnce(throwError(() => ({ status: 500 })));
      closeWith(edited);

      fixture.componentInstance.request.set(1);
      await settle();

      expect(error).toHaveBeenCalled();
      expect(el().textContent).toContain('the panel cannot confirm them');
    });

    it('does not announce an update the fresh list does not hold', async () => {
      await mount(doc([NORA]), doc([NORA]));
      closeWith({ ...edited, unverified: true });

      fixture.componentInstance.request.set(1);
      await settle();

      expect(show).not.toHaveBeenCalled();
      expect(el().textContent).toContain('the panel cannot confirm them');
    });

    it('announces the update when the fresh list does hold it', async () => {
      await mount(doc([NORA]), doc([{ ...NORA, permission: 'ReadWrite' }]));
      closeWith({ ...edited, unverified: true });

      fixture.componentInstance.request.set(1);
      await settle();

      expect(show.mock.calls[0][0]).toContain('Updated');
      expect(el().textContent).not.toContain('the panel cannot confirm them');
    });

    it('focuses the entry that was written, not the first one the person holds', async () => {
      const first = { ...NORA, permission: 'Read' };
      const second = { ...NORA, permission: 'ReadWrite' };
      await mount(doc([first]), doc([first, second]));
      closeWith(edited);

      fixture.componentInstance.request.set(1);
      await settle();

      expect(document.activeElement?.getAttribute('data-ace-id')).toBe(
        'nora:ReadWrite:true:Administrator::',
      );
    });
  });

  describe('when undoing an Allow cannot find what its block adds', () => {
    const INHERITED = { username: 'Administrator', permission: 'Everything' };
    const CREATED = { username: 'administrators', permission: 'Everything', creator: null };
    const BOSS = { username: 'boss', label: 'Boss', permission: 'Everything' };
    const blockButton = () => el().querySelector<HTMLButtonElement>('[data-inheritance-toggle]');

    async function allowed(): Promise<void> {
      await mount(doc([MEMBERS, BOSS], [INHERITED], true));
      reads.mockReturnValueOnce(of(doc([MEMBERS, BOSS], [INHERITED])));
      blockButton()?.click();
      await settle();
    }

    it('writes nothing when the list before the re-block cannot be read', async () => {
      await allowed();
      reads.mockReturnValueOnce(throwError(() => ({ status: 500 })));

      toastAction().run();
      await settle();

      expect(docs['blockPermissionInheritance']).not.toHaveBeenCalled();
      expect(error.mock.calls[0][0]).toBe('The change could not be undone.');
      expect(blockButton()?.disabled).toBe(false);
    });

    it('takes the entries back after the recovery read when the re-read of the re-block failed', async () => {
      await allowed();
      reads
        .mockReturnValueOnce(of(doc([MEMBERS, BOSS], [INHERITED])))
        .mockReturnValueOnce(throwError(() => ({ status: 500 })))
        .mockReturnValueOnce(of(doc([MEMBERS, BOSS, CREATED], [INHERITED], true)))
        .mockReturnValueOnce(of(doc([MEMBERS, BOSS, CREATED], [INHERITED], true)))
        .mockReturnValueOnce(of(doc([MEMBERS, BOSS, CREATED], [INHERITED], true)))
        .mockReturnValueOnce(of(doc([MEMBERS, BOSS], [INHERITED], true)));

      toastAction().run();
      await settle();

      expect(remove).toHaveBeenCalledTimes(1);
      expect(String(remove.mock.calls[0][1])).toMatch(/^administrators:/);
    });

    it('says so when the recovery read also fails, since the entries then stay', async () => {
      await allowed();
      reads
        .mockReturnValueOnce(of(doc([MEMBERS, BOSS], [INHERITED])))
        .mockReturnValueOnce(throwError(() => ({ status: 500 })))
        .mockReturnValueOnce(throwError(() => ({ status: 500 })));

      toastAction().run();
      await settle();

      expect(remove).not.toHaveBeenCalled();
      expect(error.mock.calls[0][0]).toBe(
        'Inheritance is blocked again, but the manager entries that blocking added could not be removed.',
      );
    });
  });
});
