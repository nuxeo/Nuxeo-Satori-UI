import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { testTranslateModule } from '@agentic-ui/testing/i18n';
import { provideNxsComponents, provideNxsThumbnailCache } from '@nuxeo/satori-platform/components';
import { DocumentDetailService } from '@nuxeo/satori-platform/nuxeo-client';
import { throwError } from 'rxjs';

import { CollectionCardComponent } from './collection-card';

describe('CollectionCardComponent', () => {
  let fixture: ComponentFixture<CollectionCardComponent>;
  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;

  async function render(inputs: Record<string, unknown> = {}): Promise<void> {
    fixture = TestBed.createComponent(CollectionCardComponent);
    fixture.componentRef.setInput('name', 'Brand assets');
    fixture.componentRef.setInput('meta', '2 items · Updated Today');
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [testTranslateModule(), CollectionCardComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideNxsComponents(),
        provideNxsThumbnailCache(),
        {
          provide: DocumentDetailService,
          useValue: { fetchThumbnail: vi.fn(() => throwError(() => new Error('none'))) },
        },
      ],
    }).compileComponents();
  });

  it('opens from its name', async () => {
    await render();
    const opened = vi.fn();
    fixture.componentInstance.open.subscribe(opened);

    (el().querySelector('.nxs-card__open, button') as HTMLButtonElement).click();

    expect(opened).toHaveBeenCalledTimes(1);
  });

  it('has a menu button only when there is something in the menu', async () => {
    await render();
    expect(el().querySelector('.nxs-action-menu__trigger')).toBeNull();

    fixture.componentRef.setInput('menuActions', [{ id: 'open', label: 'Open' }]);
    fixture.componentRef.setInput('menuLabel', 'More actions for Brand assets');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(el().querySelector('.nxs-action-menu__trigger')?.getAttribute('aria-label')).toBe(
      'More actions for Brand assets',
    );
  });

  it('draws no menu and does not open while it is being deleted', async () => {
    await render({ deleting: true, menuActions: [{ id: 'open', label: 'Open' }] });

    expect(el().querySelector('.nxs-action-menu__trigger')).toBeNull();
    expect(el().classList).toContain('collection-card--deleting');
  });

  it('says which entry of its menu was chosen', async () => {
    await render({ menuActions: [{ id: 'history', label: 'History' }], menuLabel: 'More' });
    const chosen = vi.fn();
    fixture.componentInstance.action.subscribe(chosen);

    (el().querySelector('.nxs-action-menu__trigger') as HTMLButtonElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
    (document.querySelector('[role="menuitem"]') as HTMLElement).click();

    expect(chosen).toHaveBeenCalledWith(expect.objectContaining({ id: 'history' }));
  });
});
