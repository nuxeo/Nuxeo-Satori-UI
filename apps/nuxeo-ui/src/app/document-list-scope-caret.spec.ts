/**
 * The Selection scope button beside the list's header checkbox draws Satori's dropdown triangle, and
 * the triangle points up while its menu is open (the design's `.scope-toggle[aria-expanded]`).
 *
 * That is a stylesheet rule, and a unit test without a browser does not compute styles, so this
 * renders the real list in Chrome and reads the icon's computed transform in both states.
 */
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { NxsDocumentListComponent } from '@nuxeo/satori-platform/components';
import type { NuxeoDocument } from '@nuxeo/satori-platform/nuxeo-client';

import { testTranslateModule } from './i18n/translate-testing';

const DOCS = [1, 2, 3].map(
  (n) =>
    ({
      uid: `doc-${n}`,
      title: `Document ${n}`,
      type: 'File',
      path: `/default-domain/doc-${n}`,
      lastModified: '2026-12-01T00:00:00.000Z',
      properties: {},
    }) as unknown as NuxeoDocument,
);

@Component({
  standalone: true,
  imports: [NxsDocumentListComponent],
  template: `
    <nxs-document-list
      [documents]="documents"
      [columns]="columns"
      label="Documents"
      [selectable]="true"
      [pageSize]="3"
      [totalSize]="124"
      [hasNextPage]="true"
    />
  `,
})
class HostComponent {
  readonly documents = DOCS;
  readonly columns = [{ key: 'title', label: 'Name' }];
}

describe('The document list scope button (in a real browser)', () => {
  let fixture: ComponentFixture<HostComponent>;
  let button: HTMLButtonElement;

  /** How the triangle is turned: 1 is as drawn, -1 is half a turn. */
  const turn = (): number => {
    const icon = button.querySelector('mat-icon') as HTMLElement;
    return Math.round(new DOMMatrix(getComputedStyle(icon).transform).a);
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent, testTranslateModule()],
      providers: [
        provideZonelessChangeDetection(),
        provideNoopAnimations(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    button = fixture.nativeElement.querySelector('.nxs-document-list__scope') as HTMLButtonElement;
  });

  it('points the triangle up while the menu is open, and down again when it closes', async () => {
    expect(button).withContext('the scope button, since the list has several pages').not.toBeNull();
    expect(turn()).withContext('closed: as drawn').toBe(1);

    button.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(turn()).withContext('open: turned half a turn').toBe(-1);

    button.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(turn()).withContext('closed again').toBe(1);
  });
});
