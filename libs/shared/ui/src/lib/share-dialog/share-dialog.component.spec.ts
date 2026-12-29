/**
 * NXSAT-938: Share calls its address what the rest of the app calls it, "Copy link", rather than
 * Web UI's unclear "Internal access link". Load-bearing: the shipped English catalogue, which the
 * project's test setup serves, rendered.
 */
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { describe, expect, it } from 'vitest';

import { ShareDialogComponent } from './share-dialog.component';

describe('ShareDialogComponent', () => {
  it('says the address is the copied link, not an "internal access link"', async () => {
    await TestBed.configureTestingModule({
      imports: [ShareDialogComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: MAT_DIALOG_DATA, useValue: { title: 'Report.pdf', url: 'https://x/#/view/a' } },
        { provide: MatDialogRef, useValue: { close: () => undefined } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(ShareDialogComponent);
    fixture.detectChanges();
    await fixture.whenStable();

    const subtitle = (fixture.nativeElement as HTMLElement).querySelector('.share-subtitle');
    expect(subtitle?.textContent?.trim()).toBe('Copy link to Report.pdf.');
  });
});
