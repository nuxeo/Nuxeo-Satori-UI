import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatDialog, type MatDialogRef } from '@angular/material/dialog';
import { of, throwError, type Observable } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

import {
  DocumentDetailService,
  UserService,
  type NuxeoAce,
} from '@nuxeo/satori-platform/nuxeo-client';

import type { NxsPrincipal } from '../user-group-picker/user-group-picker.component';
import {
  NxsPermissionDialogComponent,
  type NxsPermissionDialogData,
  type NxsPermissionDialogResult,
} from './permission-dialog.component';

const ace = (overrides: Partial<NuxeoAce> = {}): NuxeoAce => ({
  id: 'members:Read:true:Administrator::',
  username: 'members',
  usernameLabel: 'Members group',
  permission: 'Read',
  granted: true,
  externalUser: false,
  creator: 'Administrator',
  begin: null,
  end: null,
  status: 'effective',
  ...overrides,
});

const nora: NxsPrincipal = {
  id: 'nora',
  label: 'Nora Ellis',
  kind: 'user',
  prefixedId: 'user:nora',
};
const max: NxsPrincipal = { id: 'max', label: 'Max Tromp', kind: 'user', prefixedId: 'user:max' };

/** The members of the dialog the template and the tests both reach, which are protected. */
interface Inside {
  setPrincipals(value: readonly NxsPrincipal[] | null): void;
  dated: { set(value: boolean): void };
  beginForm: { setValue(value: Date | null): void };
  endForm: { setValue(value: Date | null): void };
  right: { set(value: string): void };
  notify: { set(value: boolean): void };
  comment: { set(value: string): void };
  failure(): string | null;
  saving(): boolean;
}

/** A document whose local ACL holds exactly these entries, as the server reads it back. */
function docHolding(entries: Partial<NuxeoAce>[]): unknown {
  return {
    uid: 'doc-1',
    title: 'A collection',
    type: 'Collection',
    path: '/collections/a',
    lastModified: '2026-10-01T00:00:00.000Z',
    properties: {},
    contextParameters: {
      acls: [{ name: 'local', aces: entries.map((entry) => ace(entry)) }],
      permissions: ['Read', 'ReadWrite', 'Everything'],
      userVisiblePermissions: ['Read', 'ReadWrite', 'Everything'],
    },
  };
}

describe('NxsPermissionDialogComponent', () => {
  let add: ReturnType<typeof vi.fn<(...args: unknown[]) => Observable<unknown>>>;
  let replace: ReturnType<typeof vi.fn<(...args: unknown[]) => Observable<unknown>>>;
  /** What the server reads back after a replacement; by default the entry as the replacement set it. */
  let readBack: ReturnType<typeof vi.fn<(...args: unknown[]) => Observable<unknown>>>;
  let ref: MatDialogRef<NxsPermissionDialogComponent, NxsPermissionDialogResult>;
  let close: MockInstance;

  const overlay = (): HTMLElement =>
    document.querySelector('.cdk-overlay-container') as HTMLElement;
  const q = <T extends Element = HTMLElement>(selector: string): T =>
    overlay().querySelector(selector) as T;
  const primary = () => q<HTMLButtonElement>('button[type="submit"]');
  const inside = () => ref.componentInstance as unknown as Inside;
  const text = () => (overlay().textContent ?? '').replace(/\s+/g, ' ');
  const sent = (call = 0) => add.mock.calls[call][1] as Record<string, unknown>;

  async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve));
    TestBed.tick();
  }

  async function open(data: Partial<NxsPermissionDialogData> = {}): Promise<void> {
    ref = TestBed.inject(MatDialog).open(NxsPermissionDialogComponent, {
      data: { mode: 'add', documentUid: 'doc-1', ...data },
    });
    close = vi.spyOn(ref, 'close');
    await settle();
  }

  async function press(): Promise<void> {
    primary().click();
    await settle();
  }

  beforeEach(() => {
    add = vi.fn(() => of({ document: {}, notificationSent: false }));
    replace = vi.fn(() => of({ document: {}, notificationSent: false }));
    readBack = vi.fn(() => {
      const sent = replace.mock.calls.at(-1)?.[1] as Record<string, unknown> | undefined;
      // Before any write the list still holds the entry as it was.
      if (!sent) return of(docHolding([{}]));
      return of(
        docHolding([
          {
            id: `members:${String(sent?.['permission'])}:true:Administrator::`,
            permission: String(sent?.['permission']),
            begin: (sent?.['begin'] as string | null | undefined) ?? null,
            end: (sent?.['end'] as string | null | undefined) ?? null,
          },
        ]),
      );
    });
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
        {
          provide: DocumentDetailService,
          useValue: {
            addPermissionWithNotification: add,
            replacePermissionWithNotification: replace,
            getDocumentPermissions: readBack,
            searchUsersGroups: () => of([]),
          },
        },
        {
          provide: UserService,
          useValue: { searchUsers: () => of([]), searchGroups: () => of([]) },
        },
      ],
    });
  });

  afterEach(() => {
    TestBed.inject(MatDialog).closeAll();
    vi.restoreAllMocks();
  });

  describe('add', () => {
    it('is named by its title and says what the permission is on', async () => {
      await open({ noun: 'folder' });

      const container = q('mat-dialog-container');
      const title = document.getElementById(container.getAttribute('aria-labelledby') ?? '');
      expect(title?.textContent?.trim()).toBe('Add permission');
      expect(text()).toContain('Choose who can open this folder and what they can do.');
      expect(text()).toContain('Users and groups');
      expect(q('nxs-user-group-picker input').getAttribute('placeholder')).toBe(
        'Start typing a name or group',
      );
    });

    it('defaults to a collection, Read, Permanent, with no email', async () => {
      await open();

      expect(text()).toContain('Choose who can open this collection');
      expect(q('mat-select').textContent).toContain('Read');
      expect(q<HTMLInputElement>('mat-radio-button[value="permanent"] input').checked).toBe(true);
      expect(q<HTMLInputElement>('mat-checkbox input').checked).toBe(false);
      expect(overlay().querySelector('textarea')).toBeNull();
      expect(overlay().querySelector('nxs-date-input')).toBeNull();
    });

    it('offers the host’s rights, Read, Edit and Manage everything', async () => {
      await open({ permissions: ['Read', 'ReadWrite', 'Everything'] });
      q<HTMLElement>('.mat-mdc-select-trigger').click();
      await settle();

      expect(
        [...document.querySelectorAll('mat-option')].map((option) => option.textContent?.trim()),
      ).toEqual(['Read', 'Edit', 'Manage everything']);
    });

    it('never disables the primary button, and checks nothing before it is pressed', async () => {
      await open();

      expect(primary().disabled).toBe(false);
      expect(text()).not.toContain('Choose at least one user or group.');
      expect(overlay().querySelector('[role="alert"]')).toBeNull();
    });

    it('says what is missing when pressed with nobody chosen, and writes nothing', async () => {
      await open();

      await press();

      expect(text()).toContain('Choose at least one user or group.');
      expect(add).not.toHaveBeenCalled();
      expect(close).not.toHaveBeenCalled();
      // One problem is under its field, not in a banner.
      expect(overlay().querySelector('.nxs-permission-dialog__banner')).toBeNull();
      expect(document.activeElement?.closest('nxs-user-group-picker')).not.toBeNull();
    });

    it('lists two or more problems in a banner of links, and clears each as it is fixed', async () => {
      await open();
      inside().dated.set(true);
      inside().endForm.setValue(null);
      await settle();

      await press();

      const banner = q('.nxs-permission-dialog__banner');
      expect(banner.textContent).toContain('2 things need your attention');
      expect([...banner.querySelectorAll('a')].map((link) => link.textContent?.trim())).toEqual([
        'Choose at least one user or group.',
        'Choose an end date, or switch to Permanent.',
      ]);

      inside().setPrincipals([nora]);
      inside().endForm.setValue(new Date(2099, 0, 5));
      await settle();

      expect(overlay().querySelector('.nxs-permission-dialog__banner')).toBeNull();
      expect(text()).not.toContain('Choose an end date');
    });

    it('moves focus to the field a banner link names', async () => {
      await open();
      inside().dated.set(true);
      await settle();
      await press();

      q<HTMLAnchorElement>('.nxs-permission-dialog__banner li:last-child a').click();
      await settle();

      expect(document.activeElement?.closest('[data-field="to"]')).not.toBeNull();
    });

    it('asks for a start date, and an end that is not before it or already past', async () => {
      await open();
      inside().setPrincipals([nora]);
      inside().dated.set(true);
      inside().beginForm.setValue(null);
      inside().endForm.setValue(new Date(2020, 0, 1));
      await settle();

      await press();

      expect(text()).toContain('Choose a start date.');
      expect(text()).toContain('The end date has passed. Choose today or later.');

      inside().beginForm.setValue(new Date(2099, 5, 1));
      inside().endForm.setValue(new Date(2099, 4, 1));
      await settle();

      expect(text()).toContain('The end date cannot be before the start date.');
      expect(add).not.toHaveBeenCalled();
    });

    it('grants every chosen person the same right and time frame, one write each, in order', async () => {
      await open();
      inside().setPrincipals([nora, max]);
      inside().right.set('ReadWrite');
      inside().dated.set(true);
      inside().beginForm.setValue(new Date(2099, 0, 5));
      inside().endForm.setValue(new Date(2099, 1, 6));
      await settle();

      await press();

      expect(add).toHaveBeenCalledTimes(2);
      expect(sent(0)).toMatchObject({
        username: 'nora',
        permission: 'ReadWrite',
        begin: new Date(2099, 0, 5).toISOString(),
        end: new Date(2099, 1, 6, 23, 59, 59).toISOString(),
        notify: false,
      });
      expect(sent(1)).toMatchObject({ username: 'max' });
      expect(close).toHaveBeenCalledWith(
        expect.objectContaining({
          mode: 'add',
          permission: 'ReadWrite',
          principals: [
            { id: 'nora', label: 'Nora Ellis' },
            { id: 'max', label: 'Max Tromp' },
          ],
        }),
      );
    });

    it('writes no dates for a permanent right', async () => {
      await open();
      inside().setPrincipals([nora]);
      await settle();

      await press();

      expect(sent()).toMatchObject({ begin: null, end: null, comment: '' });
    });

    it('sends the message with the email, and reports a mail failure to the host', async () => {
      add.mockReturnValue(
        of({ document: {}, notificationSent: false, notificationErrorKey: 'permissions.x' }),
      );
      await open();
      inside().setPrincipals([nora]);
      inside().notify.set(true);
      inside().comment.set('  Please review  ');
      await settle();
      expect(q('textarea').getAttribute('placeholder')).toBe(
        'Hi! Could you comment on this collection?',
      );

      await press();

      expect(sent()).toMatchObject({ notify: true, comment: 'Please review' });
      expect(close).toHaveBeenCalledWith(
        expect.objectContaining({ mailFailureKey: 'permissions.x' }),
      );
    });

    it('stays open with a banner and what was typed when the first write fails', async () => {
      add.mockReturnValue(throwError(() => ({ status: 500 })));
      await open();
      inside().setPrincipals([nora]);
      await settle();

      await press();

      expect(close).not.toHaveBeenCalled();
      expect(q('.nxs-permission-dialog__banner').textContent).toContain(
        'The permission could not be added. Your entries are kept.',
      );
      expect(inside().saving()).toBe(false);
      expect(primary().disabled).toBe(false);
    });

    it('says a refusal is a refusal, not a fault', async () => {
      add.mockReturnValue(throwError(() => ({ status: 403 })));
      await open();
      inside().setPrincipals([nora]);
      await settle();

      await press();

      expect(text()).toContain("don't have permission");
    });

    it('closes with what was saved, and who was refused, when a later write fails', async () => {
      add
        .mockReturnValueOnce(of({ document: {}, notificationSent: false }))
        .mockReturnValueOnce(throwError(() => ({ status: 500 })));
      await open();
      inside().setPrincipals([nora, max]);
      await settle();

      await press();

      expect(close).toHaveBeenCalledWith(
        expect.objectContaining({
          principals: [{ id: 'nora', label: 'Nora Ellis' }],
          refused: { label: 'Max Tromp', error: { status: 500 } },
        }),
      );
    });

    it('reports an email that could not be sent as that, whichever write it was on', async () => {
      add.mockReturnValue(throwError(() => ({ error: { message: 'Error while sending a mail' } })));
      await open();
      inside().setPrincipals([nora]);
      await settle();

      await press();

      expect(inside().failure()).not.toContain('could not be added');
    });

    it('asks for a date the picker could not read to be fixed, and writes nothing', async () => {
      await open();
      inside().setPrincipals([nora]);
      inside().dated.set(true);
      inside().endForm.setValue(new Date(2099, 5, 1));
      await settle();
      const from = overlay().querySelector('[data-field="from"] input') as HTMLInputElement;
      from.value = 'not a date';
      from.dispatchEvent(new Event('input'));
      await settle();

      await press();

      expect(add).not.toHaveBeenCalled();
      expect(close).not.toHaveBeenCalled();
      expect(document.activeElement?.closest('[data-field="from"]')).not.toBeNull();
    });

    it('will not drop a name typed and not chosen, and keeps the dialog open', async () => {
      await open();
      inside().setPrincipals([nora]);
      const field = overlay().querySelector('nxs-user-group-picker input') as HTMLInputElement;
      field.value = 'zzz';
      field.dispatchEvent(new Event('input'));
      await settle();

      await press();

      expect(add).not.toHaveBeenCalled();
      expect(close).not.toHaveBeenCalled();
      expect(text()).toContain('Choose a name from the list, or clear it.');
    });

    it('keeps a permission that was saved when only the email about it failed', async () => {
      add.mockReturnValue(throwError(() => ({ status: 403 })));
      // Nobody holds it when the dialog first looks; after the failed request somebody does.
      readBack
        .mockReturnValueOnce(of(docHolding([])))
        .mockReturnValue(
          of(
            docHolding([
              { id: 'nora:Read:true:Administrator::', username: 'nora', permission: 'Read' },
            ]),
          ),
        );
      await open();
      inside().setPrincipals([nora]);
      inside().notify.set(true);
      await settle();

      await press();

      expect(close).toHaveBeenCalledWith(
        expect.objectContaining({
          principals: [{ id: 'nora', label: 'Nora Ellis' }],
          mailFailureKey: 'satori-components.permission-dialog.error.not-notified',
        }),
      );
    });

    it('does not take another manager’s matching grant for its own when its request is refused', async () => {
      add.mockReturnValue(throwError(() => ({ status: 403 })));
      // Somebody else already granted Nora the same right while the dialog was open.
      readBack.mockReturnValue(
        of(
          docHolding([
            { id: 'nora:Read:true:Someone-else::', username: 'nora', permission: 'Read' },
          ]),
        ),
      );
      await open();
      inside().setPrincipals([nora]);
      await settle();

      await press();

      expect(close).not.toHaveBeenCalled();
      expect(inside().saving()).toBe(false);
    });

    it('stays failed when the list could not be read before the write and the request is refused', async () => {
      add.mockReturnValue(throwError(() => ({ status: 403 })));
      readBack.mockReturnValue(throwError(() => ({ status: 500 })));
      await open();
      inside().setPrincipals([nora]);
      await settle();

      await press();

      expect(close).not.toHaveBeenCalled();
    });

    it('does not take a shorter window another session granted the same day for its own', async () => {
      add.mockReturnValue(throwError(() => ({ status: 403 })));
      readBack.mockReturnValueOnce(of(docHolding([]))).mockReturnValue(
        of(
          docHolding([
            {
              id: 'nora:Read:true:Someone-else::',
              username: 'nora',
              permission: 'Read',
              begin: new Date(2099, 11, 1).toISOString(),
              end: new Date(2099, 11, 31, 9, 0, 0).toISOString(),
            },
          ]),
        ),
      );
      await open();
      inside().setPrincipals([nora]);
      inside().dated.set(true);
      inside().beginForm.setValue(new Date(2099, 11, 1));
      inside().endForm.setValue(new Date(2099, 11, 31));
      await settle();

      await press();

      expect(close).not.toHaveBeenCalled();
    });

    it('does not say an email failed when none was asked for', async () => {
      add.mockReturnValue(throwError(() => ({ status: 403 })));
      readBack
        .mockReturnValueOnce(of(docHolding([])))
        .mockReturnValue(
          of(
            docHolding([
              { id: 'nora:Read:true:Administrator::', username: 'nora', permission: 'Read' },
            ]),
          ),
        );
      await open();
      inside().setPrincipals([nora]);
      await settle();

      await press();

      expect(close).toHaveBeenCalledTimes(1);
      expect(close.mock.calls[0][0].mailFailureKey).toBeUndefined();
    });

    it('cancels without writing', async () => {
      await open();
      inside().setPrincipals([nora]);

      q<HTMLButtonElement>('button[type="button"]').click();
      await settle();

      expect(add).not.toHaveBeenCalled();
      expect(close).toHaveBeenCalledWith();
    });

    it('does not offer people who already hold an entry, nor those already chosen', async () => {
      await open({ exclude: ['user:members'] });
      inside().setPrincipals([nora]);
      await settle();

      expect((ref.componentInstance as unknown as { excluded(): string[] }).excluded()).toEqual([
        'user:members',
        'user:nora',
      ]);
    });

    it('shows each person chosen as a chip below the field, and takes one off with its button', async () => {
      await open();
      inside().setPrincipals([nora, max]);
      await settle();

      const chips = [...overlay().querySelectorAll('.nxs-permission-dialog__chip')];
      expect(chips.map((chip) => chip.textContent?.trim())).toEqual(['Nora Ellis', 'Max Tromp']);
      expect(q('ul[aria-label="Chosen users and groups"]')).not.toBeNull();
      // Below the field, not inside it.
      expect(q('nxs-user-group-picker').contains(chips[0])).toBe(false);

      q<HTMLButtonElement>('button[aria-label="Remove Nora Ellis"]').click();
      await settle();

      expect(
        [...overlay().querySelectorAll('.nxs-permission-dialog__chip')].map((chip) =>
          chip.textContent?.trim(),
        ),
      ).toEqual(['Max Tromp']);
      expect(document.activeElement?.closest('[data-field="principals"]')).not.toBeNull();
    });

    it('turns a person found by the picker into a chip and empties the field for the next', async () => {
      await open();
      const inner = ref.componentInstance as unknown as { pick(value: NxsPrincipal): void };

      inner.pick(nora);
      inner.pick(nora);
      inner.pick(max);
      await settle();

      expect(overlay().querySelectorAll('.nxs-permission-dialog__chip')).toHaveLength(2);
    });
  });

  describe('edit', () => {
    it('names the person, locks them, and opens on the entry’s own values', async () => {
      await open({ mode: 'edit', ace: ace({ permission: 'ReadWrite' }) });

      const container = q('mat-dialog-container');
      const title = document.getElementById(container.getAttribute('aria-labelledby') ?? '');
      expect(title?.textContent?.trim()).toBe('Edit permission');
      expect(text()).toContain('Change what Members group can do.');
      expect(overlay().querySelector('nxs-user-group-picker')).toBeNull();
      const locked = q<HTMLInputElement>('input[readonly]');
      expect(locked.value).toBe('Members group');
      expect(q('mat-select').textContent).toContain('Edit');
      expect(q<HTMLInputElement>('mat-radio-button[value="permanent"] input').checked).toBe(true);
      expect(q<HTMLInputElement>('mat-checkbox input').checked).toBe(false);
      expect(primary().textContent?.trim()).toBe('Save');
    });

    it('keeps a right the type does not list, so editing never changes it silently', async () => {
      await open({
        mode: 'edit',
        ace: ace({ permission: 'WriteVersion' }),
        permissions: ['Read', 'ReadWrite'],
      });
      q<HTMLElement>('.mat-mdc-select-trigger').click();
      await settle();

      expect(
        [...document.querySelectorAll('mat-option')].map((option) => option.textContent?.trim()),
      ).toEqual(['Read', 'Edit', 'Write versions']);
    });

    it('opens date-based with the entry’s days', async () => {
      await open({
        mode: 'edit',
        ace: ace({
          begin: new Date(2099, 0, 5).toISOString(),
          end: new Date(2099, 1, 6).toISOString(),
        }),
      });

      expect(q<HTMLInputElement>('mat-radio-button[value="dated"] input').checked).toBe(true);
      expect(overlay().querySelectorAll('nxs-date-input')).toHaveLength(2);
    });

    it('replaces the entry in one call and closes with it as it was', async () => {
      const before = ace();
      await open({ mode: 'edit', ace: before });
      inside().right.set('Everything');
      await settle();

      await press();

      expect(replace).toHaveBeenCalledWith(
        'doc-1',
        expect.objectContaining({
          id: before.id,
          username: 'members',
          permission: 'Everything',
          begin: null,
          end: null,
          notify: false,
          comment: null,
        }),
      );
      expect(close).toHaveBeenCalledWith(
        expect.objectContaining({
          mode: 'edit',
          before,
          permission: 'Everything',
          principals: [{ id: 'members', label: 'Members group' }],
        }),
      );
    });

    it('writes an unchanged day back as the instant Nuxeo holds', async () => {
      const end = new Date(2099, 1, 6).toISOString();
      await open({ mode: 'edit', ace: ace({ end }) });
      inside().right.set('ReadWrite');
      await settle();

      await press();

      expect(replace.mock.calls[0][1]).toMatchObject({ end });
    });

    it('lets an entry whose end has passed keep it while its right changes', async () => {
      await open({ mode: 'edit', ace: ace({ end: new Date(2020, 0, 1).toISOString() }) });
      inside().right.set('ReadWrite');
      await settle();

      await press();

      expect(text()).not.toContain('has passed');
      expect(replace).toHaveBeenCalledTimes(1);
    });

    it('sends the email with the message when ticked', async () => {
      await open({ mode: 'edit', ace: ace() });
      inside().notify.set(true);
      inside().comment.set('Updated');
      await settle();

      await press();

      expect(replace.mock.calls[0][1]).toMatchObject({ notify: true, comment: 'Updated' });
    });

    it('stays open, and says why, when the server answered but the entry is not as it was set', async () => {
      // Someone else changed the entry meanwhile: Nuxeo answers 200 to its stale id and does nothing.
      readBack.mockReturnValue(of(docHolding([{ permission: 'Read' }])));
      await open({ mode: 'edit', ace: ace() });
      inside().right.set('Everything');
      await settle();

      await press();

      expect(close).not.toHaveBeenCalled();
      expect(q('.nxs-permission-dialog__banner').textContent).toContain(
        'The change was not applied.',
      );
      expect(inside().saving()).toBe(false);
      expect(primary().disabled).toBe(false);
    });

    it('writes nothing when another manager has already replaced the entry with the same change', async () => {
      // The entry this dialog opened on is gone, and one with the right and time frame chosen here
      // is there instead: a stale replacement would do nothing and that entry would pass for ours.
      readBack.mockReturnValue(
        of(
          docHolding([{ id: 'members:Everything:true:Someone-else::', permission: 'Everything' }]),
        ),
      );
      await open({ mode: 'edit', ace: ace() });
      inside().right.set('Everything');
      await settle();

      await press();

      expect(replace).not.toHaveBeenCalled();
      expect(close).not.toHaveBeenCalled();
      expect(q('.nxs-permission-dialog__banner').textContent).toContain(
        'The change was not applied.',
      );
      expect(inside().saving()).toBe(false);
    });

    it('does not accept an entry that ends the same day at another time as the one written', async () => {
      // A stale replacement answered 200 and changed nothing, and someone's entry ends at 09:00 that day.
      readBack.mockReturnValueOnce(of(docHolding([{}])));
      readBack.mockReturnValue(
        of(
          docHolding([
            {
              id: 'members:Everything:true:Someone-else::',
              permission: 'Everything',
              begin: null,
              end: new Date(2099, 11, 31, 9, 0, 0).toISOString(),
            },
          ]),
        ),
      );
      await open({ mode: 'edit', ace: ace() });
      inside().right.set('Everything');
      inside().dated.set(true);
      inside().endForm.setValue(new Date(2099, 11, 31));
      await settle();

      await press();

      expect(close).not.toHaveBeenCalled();
      expect(q('.nxs-permission-dialog__banner').textContent).toContain(
        'The change was not applied.',
      );
    });

    it('accepts an entry that ends at the instant that was written', async () => {
      readBack.mockReturnValueOnce(of(docHolding([{}])));
      readBack.mockReturnValue(
        of(
          docHolding([
            {
              id: 'members:Everything:true:Administrator::',
              permission: 'Everything',
              begin: null,
              end: new Date(2099, 11, 31, 23, 59, 59).toISOString(),
            },
          ]),
        ),
      );
      await open({ mode: 'edit', ace: ace() });
      inside().right.set('Everything');
      inside().dated.set(true);
      inside().endForm.setValue(new Date(2099, 11, 31));
      await settle();

      await press();

      expect(close).toHaveBeenCalledWith(expect.objectContaining({ mode: 'edit' }));
      expect(close.mock.calls[0][0].unverified).toBeUndefined();
    });

    it('closes, leaving the panel to read again, when the read-back itself fails', async () => {
      readBack.mockReturnValue(throwError(() => ({ status: 500 })));
      await open({ mode: 'edit', ace: ace() });
      inside().right.set('Everything');
      await settle();

      await press();

      expect(close).toHaveBeenCalledWith(
        expect.objectContaining({ mode: 'edit', unverified: true }),
      );
    });

    it('reads nothing back after the write when nothing was changed', async () => {
      await open({ mode: 'edit', ace: ace() });

      await press();

      // The one read is the check before the write; there is none after it.
      expect(readBack).toHaveBeenCalledTimes(1);
      expect(close).toHaveBeenCalledWith(expect.objectContaining({ mode: 'edit' }));
    });

    it('stays open with a banner when the write fails', async () => {
      replace.mockReturnValue(throwError(() => ({ status: 500 })));
      await open({ mode: 'edit', ace: ace() });

      await press();

      expect(close).not.toHaveBeenCalled();
      expect(q('.nxs-permission-dialog__banner').textContent).toContain(
        'The permission could not be changed. Your entries are kept.',
      );
    });

    it('reports an email that could not be sent as that, for an edit too', async () => {
      replace.mockReturnValue(
        throwError(() => ({ error: { message: 'Error while sending a mail' } })),
      );
      await open({ mode: 'edit', ace: ace() });
      inside().notify.set(true);
      await settle();

      await press();

      expect(close).not.toHaveBeenCalled();
      expect(inside().failure()).not.toContain('could not be changed');
    });

    it('refuses an edit with no entry before it makes the dialog unclosable', async () => {
      // The type forbids it; a page that gets it wrong must still be able to close the dialog.
      await open({ mode: 'edit' } as never);

      await press();

      expect(replace).not.toHaveBeenCalled();
      expect(inside().saving()).toBe(false);
      expect(ref.disableClose).toBeFalsy();
    });

    it('writes a newly chosen end as the last second of its day, so the day itself is included', async () => {
      await open({ mode: 'edit', ace: ace() });
      inside().dated.set(true);
      inside().beginForm.setValue(new Date());
      inside().endForm.setValue(new Date(2099, 5, 15));
      await settle();

      await press();

      expect(replace.mock.calls[0][1]).toMatchObject({
        end: new Date(2099, 5, 15, 23, 59, 59).toISOString(),
      });
    });

    it('lets a person end a grant today, which is a day of access', async () => {
      const now = new Date();
      await open({ mode: 'edit', ace: ace() });
      inside().dated.set(true);
      inside().beginForm.setValue(now);
      inside().endForm.setValue(now);
      await settle();

      await press();

      expect(text()).not.toContain('has passed');
      expect(replace.mock.calls[0][1]).toMatchObject({
        end: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59).toISOString(),
      });
    });

    it('keeps an end Nuxeo holds exactly as it is while the day is unchanged', async () => {
      const end = '2099-12-31T04:59:59.000Z';
      await open({ mode: 'edit', ace: ace({ end }) });
      inside().right.set('ReadWrite');
      await settle();

      await press();

      expect(replace.mock.calls[0][1]).toMatchObject({ end });
    });

    it('writes a newly chosen start as midnight of its day in the user’s zone', async () => {
      await open({ mode: 'edit', ace: ace() });
      inside().dated.set(true);
      inside().beginForm.setValue(new Date(2099, 2, 4));
      inside().endForm.setValue(new Date(2099, 5, 1));
      await settle();

      await press();

      expect(replace.mock.calls[0][1]).toMatchObject({
        begin: new Date(2099, 2, 4).toISOString(),
      });
    });

    it('keeps a start Nuxeo holds exactly as it is while its day is unchanged', async () => {
      const begin = '2099-01-04T18:30:00.000Z';
      await open({ mode: 'edit', ace: ace({ begin, end: new Date(2099, 5, 1).toISOString() }) });
      inside().right.set('ReadWrite');
      await settle();

      await press();

      expect(replace.mock.calls[0][1]).toMatchObject({ begin });
    });

    it('will not change what could be the last manager when the list cannot be read', async () => {
      readBack.mockReturnValue(throwError(() => ({ status: 500 })));
      await open({
        mode: 'edit',
        ace: ace({
          id: 'boss:Everything:true:Administrator::',
          username: 'boss',
          permission: 'Everything',
        }),
      });
      inside().right.set('Read');
      await settle();

      await press();

      expect(replace).not.toHaveBeenCalled();
      expect(close).not.toHaveBeenCalled();
      expect(q('.nxs-permission-dialog__banner').textContent).toContain('Try again');
      expect(primary().disabled).toBe(false);
    });

    it('treats an unreadable answer like a failed read, and stays usable', async () => {
      readBack.mockReturnValue(of({ uid: 'doc-1', contextParameters: {} }) as never);
      await open({
        mode: 'edit',
        ace: ace({
          id: 'boss:Everything:true:Administrator::',
          username: 'boss',
          permission: 'Everything',
        }),
      });
      inside().right.set('Read');
      await settle();

      await press();

      expect(replace).not.toHaveBeenCalled();
      expect(q('.nxs-permission-dialog__banner').textContent).toContain('Try again');
      expect(inside().saving()).toBe(false);
      expect(primary().disabled).toBe(false);
    });

    it('closes, leaving the panel to read again, when the read-back cannot be understood', async () => {
      readBack.mockReturnValue(of({ uid: 'doc-1', contextParameters: {} }) as never);
      await open({ mode: 'edit', ace: ace() });
      inside().right.set('Everything');
      await settle();

      await press();

      expect(replace).toHaveBeenCalled();
      expect(close).toHaveBeenCalledWith(expect.objectContaining({ mode: 'edit' }));
    });

    it('will not take Manage everything from the only manager in force', async () => {
      readBack.mockReturnValue(
        of(
          docHolding([
            {
              id: 'boss:Everything:true:Administrator::',
              username: 'boss',
              permission: 'Everything',
            },
          ]),
        ),
      );
      await open({
        mode: 'edit',
        ace: ace({
          id: 'boss:Everything:true:Administrator::',
          username: 'boss',
          permission: 'Everything',
        }),
      });
      inside().right.set('Read');
      await settle();

      await press();

      expect(replace).not.toHaveBeenCalled();
      expect(close).not.toHaveBeenCalled();
      expect(q('.nxs-permission-dialog__banner').textContent).toContain(
        'This is the last Manage everything permission',
      );
    });

    it('will not move the only manager’s start into the future either', async () => {
      readBack.mockReturnValue(
        of(
          docHolding([
            {
              id: 'boss:Everything:true:Administrator::',
              username: 'boss',
              permission: 'Everything',
            },
          ]),
        ),
      );
      await open({
        mode: 'edit',
        ace: ace({
          id: 'boss:Everything:true:Administrator::',
          username: 'boss',
          permission: 'Everything',
        }),
      });
      inside().dated.set(true);
      inside().beginForm.setValue(new Date(2099, 0, 1));
      inside().endForm.setValue(new Date(2099, 5, 1));
      await settle();

      await press();

      expect(replace).not.toHaveBeenCalled();
    });

    it('lets one of two managers change its right', async () => {
      readBack.mockReturnValue(
        of(
          docHolding([
            {
              id: 'boss:Everything:true:Administrator::',
              username: 'boss',
              permission: 'Everything',
            },
            {
              id: 'other:Everything:true:Administrator::',
              username: 'other',
              permission: 'Everything',
            },
          ]),
        ),
      );
      await open({
        mode: 'edit',
        ace: ace({
          id: 'boss:Everything:true:Administrator::',
          username: 'boss',
          permission: 'Everything',
        }),
      });
      inside().right.set('Read');
      await settle();

      await press();

      expect(replace).toHaveBeenCalledTimes(1);
    });

    it('refuses to save a denial, since the replacement would turn it into a grant', async () => {
      await open({ mode: 'edit', ace: ace({ granted: false }) });
      inside().right.set('ReadWrite');
      await settle();

      await press();

      expect(replace).not.toHaveBeenCalled();
      expect(close).not.toHaveBeenCalled();
      expect(q('.nxs-permission-dialog__banner').textContent).toContain('turn it into a grant');
      expect(inside().saving()).toBe(false);
    });

    it('keeps an edit that was saved when only the email about it failed', async () => {
      replace.mockReturnValue(throwError(() => ({ status: 403 })));
      readBack.mockReturnValueOnce(of(docHolding([{}])));
      readBack.mockReturnValue(
        of(
          docHolding([{ id: 'members:Everything:true:Administrator::', permission: 'Everything' }]),
        ),
      );
      await open({ mode: 'edit', ace: ace() });
      inside().right.set('Everything');
      inside().notify.set(true);
      await settle();

      await press();

      expect(close).toHaveBeenCalledWith(
        expect.objectContaining({
          mode: 'edit',
          permission: 'Everything',
          mailFailureKey: 'satori-components.permission-dialog.error.not-notified',
        }),
      );
    });

    it('does not say an email failed on an edit when none was asked for', async () => {
      replace.mockReturnValue(throwError(() => ({ status: 403 })));
      readBack.mockReturnValueOnce(of(docHolding([{}])));
      readBack.mockReturnValue(
        of(
          docHolding([{ id: 'members:Everything:true:Administrator::', permission: 'Everything' }]),
        ),
      );
      await open({ mode: 'edit', ace: ace() });
      inside().right.set('Everything');
      await settle();

      await press();

      expect(close).toHaveBeenCalledTimes(1);
      expect(close.mock.calls[0][0].mailFailureKey).toBeUndefined();
    });

    it('saves a right-only change to an entry that has a start and no end', async () => {
      const start = new Date(2099, 0, 5).toISOString();
      await open({ mode: 'edit', ace: ace({ begin: start, end: null }) });
      inside().right.set('Everything');
      await settle();

      await press();

      expect(text()).not.toContain('Choose an end date');
      expect(replace).toHaveBeenCalledTimes(1);
      expect(replace.mock.calls[0][1]).toMatchObject({
        permission: 'Everything',
        begin: start,
        end: null,
      });
    });

    it('still asks for an end date when an entry is made date-based', async () => {
      await open({ mode: 'edit', ace: ace() });
      inside().dated.set(true);
      await settle();

      await press();

      expect(text()).toContain('Choose an end date, or switch to Permanent.');
      expect(replace).not.toHaveBeenCalled();
    });

    it('passes a mail failure on to the host', async () => {
      replace.mockReturnValue(
        of({ document: {}, notificationSent: false, notificationErrorKey: 'permissions.y' }),
      );
      await open({ mode: 'edit', ace: ace() });

      await press();

      expect(close).toHaveBeenCalledWith(
        expect.objectContaining({ mailFailureKey: 'permissions.y' }),
      );
    });
  });
});
