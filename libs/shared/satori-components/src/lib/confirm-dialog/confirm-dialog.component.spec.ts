import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { TranslateService, provideTranslateService } from '@ngx-translate/core';
import { vi } from 'vitest';

import { NxsConfirmDialogComponent, type NxsConfirmDialogData } from './confirm-dialog.component';

const DATA: NxsConfirmDialogData = {
  title: 'Delete user',
  message: 'Delete user "jdoe"? This cannot be undone.',
  confirmLabel: 'Delete',
};

describe('NxsConfirmDialogComponent', () => {
  let fixture: ComponentFixture<NxsConfirmDialogComponent>;
  const close = vi.fn();

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const button = (text: string): HTMLButtonElement =>
    Array.from(el().querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === text,
    ) as HTMLButtonElement;

  beforeEach(async () => {
    TestBed.resetTestingModule();
    vi.clearAllMocks();
    await TestBed.configureTestingModule({
      imports: [NxsConfirmDialogComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideTranslateService(),
        { provide: MatDialogRef, useValue: { close } },
        { provide: MAT_DIALOG_DATA, useValue: DATA },
      ],
    }).compileComponents();
    TestBed.inject(TranslateService).setTranslation('en', {
      'satori-components.confirm-dialog.cancel': 'Cancel',
    });
    TestBed.inject(TranslateService).use('en');
    fixture = TestBed.createComponent(NxsConfirmDialogComponent);
    fixture.detectChanges();
  });

  it('shows the title and the question it was given', () => {
    expect(el().querySelector('h2')?.textContent?.trim()).toBe('Delete user');
    expect(el().querySelector('.nxs-confirm-dialog__message')?.textContent?.trim()).toBe(
      'Delete user "jdoe"? This cannot be undone.',
    );
  });

  it('closes with true when the user confirms', () => {
    button('Delete').click();
    expect(close).toHaveBeenCalledWith(true);
  });

  it('closes with nothing when the user cancels', () => {
    button('Cancel').click();
    expect(close.mock.calls).toEqual([[undefined]]);
    expect(close).not.toHaveBeenCalledWith(true);
  });
});

/** NXSAT-883: the UX guide's Delete permanently pattern — an "I understand" tick and an error fill. */
describe('NxsConfirmDialogComponent with an acknowledgement', () => {
  let fixture: ComponentFixture<NxsConfirmDialogComponent>;
  const close = vi.fn();
  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const confirmButton = (): HTMLButtonElement =>
    el().querySelector('.nxs-confirm-dialog__confirm') as HTMLButtonElement;
  const checkbox = (): HTMLInputElement =>
    el().querySelector('.nxs-confirm-dialog__acknowledgement input') as HTMLInputElement;

  async function open(data: NxsConfirmDialogData): Promise<void> {
    TestBed.resetTestingModule();
    vi.clearAllMocks();
    await TestBed.configureTestingModule({
      imports: [NxsConfirmDialogComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideTranslateService(),
        { provide: MatDialogRef, useValue: { close } },
        { provide: MAT_DIALOG_DATA, useValue: data },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(NxsConfirmDialogComponent);
    fixture.detectChanges();
    await fixture.whenStable();
  }

  const PURGE: NxsConfirmDialogData = {
    title: 'Delete permanently',
    message: 'Delete “a.pdf” permanently? This cannot be undone.',
    confirmLabel: 'Delete permanently',
    acknowledgement: 'I understand this cannot be undone.',
    destructive: true,
  };

  it('keeps the confirm button disabled until the box is ticked', async () => {
    await open(PURGE);
    expect(el().querySelector('.nxs-confirm-dialog__acknowledgement')?.textContent?.trim()).toBe(
      'I understand this cannot be undone.',
    );
    expect(confirmButton().disabled).toBe(true);
    confirmButton().click();
    expect(close).not.toHaveBeenCalled();

    checkbox().click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(confirmButton().disabled).toBe(false);
    confirmButton().click();
    expect(close).toHaveBeenCalledWith(true);
  });

  it('disables the button again when the box is unticked', async () => {
    await open(PURGE);
    checkbox().click();
    fixture.detectChanges();
    checkbox().click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(confirmButton().disabled).toBe(true);
  });

  it('fills a destructive confirm with the error colour, and leaves others alone', async () => {
    await open(PURGE);
    expect(confirmButton().classList).toContain('nxs-confirm-dialog__confirm--destructive');
    // It fills the 480px dialog it is opened in, where every other caller keeps 400px.
    expect(el().classList).toContain('nxs-confirm-dialog--acknowledge');
    await open({ title: 'Delete user', message: 'Delete?', confirmLabel: 'Delete' });
    expect(confirmButton().classList).not.toContain('nxs-confirm-dialog__confirm--destructive');
    expect(el().querySelector('.nxs-confirm-dialog__acknowledgement')).toBeNull();
    expect(el().classList).not.toContain('nxs-confirm-dialog--acknowledge');
    expect(confirmButton().disabled).toBe(false);
  });
});
