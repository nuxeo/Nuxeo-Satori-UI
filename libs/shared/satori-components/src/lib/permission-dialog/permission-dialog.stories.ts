import { expect, fn, userEvent, within } from 'storybook/test';
import type { Provider } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { applicationConfig, type Meta, type StoryObj } from '@storybook/angular';
import { of, throwError, type Observable } from 'rxjs';
import { action } from 'storybook/actions';

import {
  DocumentDetailService,
  UserService,
  type NuxeoAce,
  type PermissionWithNotificationResult,
} from '@nuxeo/satori-platform/nuxeo-client';

import { dialogPreview } from '../../../.storybook/dialog-preview';

import {
  NxsPermissionDialogComponent,
  type NxsPermissionDialogAddData,
  type NxsPermissionDialogData,
  type NxsPermissionDialogEditData,
} from './permission-dialog.component';

/** What a story chooses; the document and the rights offered are the same for every one. */
type Opening =
  | Omit<NxsPermissionDialogAddData, 'documentUid' | 'permissions'>
  | Omit<NxsPermissionDialogEditData, 'documentUid' | 'permissions'>;

const closeDialog = fn(action('dialogRef.close'));

/** Logs each call in the Actions panel under `name`, then lets the fake answer it. */
function logged<A extends unknown[], R>(
  name: string,
  method: (...args: A) => R,
): (...args: A) => R {
  return (...args) => {
    action(name)(...args);
    return method(...args);
  };
}

const MEMBERS: NuxeoAce = {
  id: 'members:ReadWrite:true:Administrator::',
  username: 'members',
  usernameLabel: 'Members group',
  permission: 'ReadWrite',
  granted: true,
  externalUser: false,
  creator: 'Administrator',
  begin: null,
  end: null,
  status: 'effective',
};

const written = (): Observable<PermissionWithNotificationResult> =>
  of({ document: { uid: 'story-doc' } as never, notificationSent: false });

const withDialog = (
  data: Opening,
  write: () => Observable<PermissionWithNotificationResult> = written,
) => {
  const detail: Pick<
    DocumentDetailService,
    'addPermissionWithNotification' | 'replacePermissionWithNotification' | 'searchUsersGroups'
  > = {
    addPermissionWithNotification: logged('addPermissionWithNotification', write),
    replacePermissionWithNotification: logged('replacePermissionWithNotification', write),
    searchUsersGroups: () => of([]),
  };
  const users: Pick<UserService, 'searchUsers' | 'searchGroups'> = {
    searchUsers: () => of([]),
    searchGroups: () => of([]),
  };
  const dialogRef: Pick<MatDialogRef<NxsPermissionDialogComponent>, 'close' | 'disableClose'> = {
    close: closeDialog,
    disableClose: false,
  };
  const providers: Provider[] = [
    { provide: DocumentDetailService, useValue: detail },
    { provide: UserService, useValue: users },
    { provide: MatDialogRef, useValue: dialogRef },
    {
      provide: MAT_DIALOG_DATA,
      useValue: {
        documentUid: 'story-doc',
        permissions: ['Read', 'ReadWrite', 'Everything'],
        ...data,
      } satisfies NxsPermissionDialogData,
    },
  ];
  return applicationConfig({ providers });
};

const meta: Meta<NxsPermissionDialogComponent> = {
  title: 'Dialogs/Permission',
  component: NxsPermissionDialogComponent,
  tags: ['autodocs'],
  parameters: {
    // MatDialog's overlay has no padding; the centred layout's would widen the page.
    layout: 'fullscreen',
    docs: {
      // It has no inputs; the API page lists the dialog data it reads and the result it closes with.
      api: { types: ['NxsPermissionDialogData', 'NxsPermissionDialogResult'] },
      source: {
        language: 'typescript',
        code: `this.dialog
  .open(NxsPermissionDialogComponent, {
    width: 'min(480px, calc(100vw - 32px))',
    maxWidth: 'none',
    data: { mode: 'add', documentUid: doc.uid, noun: 'collection' },
  })
  .afterClosed()
  .subscribe((result) => result && this.reloadPermissions());`,
      },
    },
  },
  render: dialogPreview('nxs-permission-dialog', { width: 'min(480px, calc(100vw - 32px))' }),
};

export default meta;

type Story = StoryObj<NxsPermissionDialogComponent>;

/** Adding: choose users and groups, a right and a time frame. Nothing is checked until Add permission. */
export const Add: Story = { decorators: [withDialog({ mode: 'add' })] };

/** The sentence under the title names what the permission is on. */
export const AddOnAFolder: Story = { decorators: [withDialog({ mode: 'add', noun: 'folder' })] };

/** Pressing Add permission with nobody chosen says so under the field and keeps the button enabled. */
export const NothingChosen: Story = {
  ...Add,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Add permission' }));
    await expect(await canvas.findByText('Choose at least one user or group.')).toBeVisible();
  },
};

/** Editing: the same dialog with the person locked and the entry's own right filled in. */
export const Edit: Story = { decorators: [withDialog({ mode: 'edit', ace: MEMBERS })] };

/** An entry between two dates opens as Date-based, with both days filled in. */
export const EditDated: Story = {
  decorators: [
    withDialog({
      mode: 'edit',
      ace: { ...MEMBERS, begin: '2030-01-02T00:00:00.000Z', end: '2030-03-04T00:00:00.000Z' },
    }),
  ],
};

/** Nuxeo refuses (403): a banner says so, the dialog stays open and what was typed is kept. */
export const Refused: Story = {
  decorators: [
    withDialog({ mode: 'edit', ace: MEMBERS }, () =>
      throwError(() => new HttpErrorResponse({ status: 403 })),
    ),
  ],
};
