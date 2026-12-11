import { inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { TranslateService } from '@ngx-translate/core';
import { applicationConfig, type Meta, type StoryObj } from '@storybook/angular';
import { action } from 'storybook/actions';
import { expect, fn, userEvent, within } from 'storybook/test';

import { dialogPreview } from '../../../.storybook/dialog-preview';

import { NxsConfirmDialogComponent, type NxsConfirmDialogData } from './confirm-dialog.component';

const close = fn(action('dialogRef.close'));

/** The words come from the catalogue, as a caller's do: the story shows what a translator would ship. */
const withDialog = () =>
  applicationConfig({
    providers: [
      {
        provide: MAT_DIALOG_DATA,
        useFactory: (): NxsConfirmDialogData => {
          const translate = inject(TranslateService);
          return {
            title: translate.instant('satori-components.admin-users-groups-page.delete-user'),
            message: translate.instant(
              'satori-components.admin-users-groups-page.delete-user-named',
              { name: 'jdoe' },
            ),
            confirmLabel: translate.instant('satori-components.admin-user-details-page.delete'),
          };
        },
      },
      { provide: MatDialogRef, useValue: { close } },
    ],
  });

const meta: Meta<NxsConfirmDialogComponent> = {
  title: 'Dialogs/Confirm',
  component: NxsConfirmDialogComponent,
  tags: ['autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      api: { types: ['NxsConfirmDialogData'] },
      source: {
        language: 'typescript',
        code: `this.dialog
  .open(NxsConfirmDialogComponent, { data: { title, message, confirmLabel } })
  .afterClosed()
  .subscribe((ok) => { if (ok) this.delete(id); });`,
      },
    },
  },
  render: dialogPreview('nxs-confirm-dialog'),
};

export default meta;

type Story = StoryObj<NxsConfirmDialogComponent>;

/** The question as the caller wrote it: confirming closes with true. */
export const Asking: Story = {
  // Per story rather than on the meta, so Acknowledged's dialog data is the only one it is given.
  decorators: [withDialog()],
  play: async ({ canvasElement }) => {
    close.mockClear();
    const canvas = within(canvasElement);
    canvas.getByRole('button', { name: 'Cancel' }).focus();
    await userEvent.tab();
    await expect(canvas.getByRole('button', { name: 'Delete' })).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await expect(close).toHaveBeenCalledWith(true);
  },
};

const purgeClose = fn(action('dialogRef.close'));

/**
 * The UX guide's Delete permanently pattern: an "I understand" tick that enables the error-filled
 * button. 480px wide, as the trash list opens it.
 */
export const Acknowledged: Story = {
  render: dialogPreview('nxs-confirm-dialog', { width: '480px' }),
  decorators: [
    applicationConfig({
      providers: [
        {
          provide: MAT_DIALOG_DATA,
          useFactory: (): NxsConfirmDialogData => {
            const translate = inject(TranslateService);
            return {
              title: translate.instant('satori-components.trash-list.confirm-purge-title'),
              message: translate.instant('satori-components.trash-list.confirm-purge-one', {
                title: 'Q3 invoice.pdf',
              }),
              confirmLabel: translate.instant('satori-components.trash-list.purge'),
              acknowledgement: translate.instant('satori-components.trash-list.purge-acknowledge'),
              destructive: true,
            };
          },
        },
        { provide: MatDialogRef, useValue: { close: purgeClose } },
      ],
    }),
  ],
  play: async ({ canvasElement }) => {
    purgeClose.mockClear();
    const canvas = within(canvasElement);
    const confirm = canvas.getByRole('button', { name: 'Delete permanently' });
    await expect(confirm).toBeDisabled();
    await userEvent.click(
      canvas.getByRole('checkbox', { name: 'I understand this cannot be undone.' }),
    );
    await expect(confirm).toBeEnabled();
    await userEvent.click(confirm);
    await expect(purgeClose).toHaveBeenCalledWith(true);
  },
};
