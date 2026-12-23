import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
  provideZonelessChangeDetection,
  signal,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { NO_ROUTER_PROVIDERS } from '../testing/no-router';
import { testTranslateModule } from '@agentic-ui/testing/i18n';
import {
  NxsDocumentHistoryComponent,
  NxsPermissionsPanelComponent,
} from '@nuxeo/satori-platform/components';
import { ExtensionOutletComponent } from '@nuxeo/satori-platform/extensions';
import { DocumentDetailService, type NuxeoDocument } from '@nuxeo/satori-platform/nuxeo-client';
import { ExternalSharesComponent, PageHeaderService } from '@nuxeo/satori-platform/ui';

import {
  CollectionScreenComponent,
  type CollectionScreenBack,
  type CollectionScreenKind,
} from './collection-screen';

@Component({ selector: 'nxs-permissions-panel', standalone: true, template: 'panel' })
class PanelStub {
  readonly documentId = input.required<string>();
  readonly permissionsChanged = input<(() => void) | null>(null);
  readonly addRequest = input(0);
  readonly variant = input('embedded');
}
@Component({ selector: 'nxs-document-history', standalone: true, template: 'history' })
class HistoryStub {
  readonly documentUid = input.required<string>();
  readonly headingLevel = input<number>(3);
}
@Component({ selector: 'lib-external-shares', standalone: true, template: 'shares' })
class SharesStub {
  readonly document = input<NuxeoDocument | null>(null);
}
@Component({ selector: 'lib-extension-outlet', standalone: true, template: '' })
class OutletStub {
  readonly componentId = input('');
  readonly componentInputs = input<unknown>({});
  unresolved(): boolean {
    return true;
  }
}

@Component({
  standalone: true,
  imports: [CollectionScreenComponent, NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <div class="header"><ng-container [ngTemplateOutlet]="header.template()" /></div>
    <div class="actions"><ng-container [ngTemplateOutlet]="header.actions()" /></div>
    <lib-collection-screen
      [collectionId]="uid()"
      [screen]="screen()"
      [fromCard]="fromCard()"
      (back)="backs.push($event)"
    />
  `,
})
class HostComponent {
  readonly header = inject(PageHeaderService);
  readonly uid = signal('c-1');
  readonly screen = signal<CollectionScreenKind>('permissions');
  readonly fromCard = signal(false);
  readonly backs: CollectionScreenBack[] = [];
}

const DOC = { uid: 'c-1', title: 'Brand assets', type: 'Collection' } as NuxeoDocument;

describe('CollectionScreenComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let details: { getFullDocument: ReturnType<typeof vi.fn> };

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;

  const host = (): HostComponent => fixture.componentInstance;

  /** Moves the screen to another collection, as its host does when the address changes. */
  function goTo(uid: string): void {
    host().uid.set(uid);
    fixture.detectChanges();
  }

  async function render(
    kind: CollectionScreenKind | null,
    from: string | null = null,
    uid = 'c-1',
  ): Promise<void> {
    fixture = TestBed.createComponent(HostComponent);
    // No kind given: the component's own default, Permissions, is what is drawn.
    if (kind) host().screen.set(kind);
    host().fromCard.set(from === 'card');
    host().uid.set(uid);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
    await fixture.whenStable();
  }

  beforeEach(async () => {
    details = { getFullDocument: vi.fn(() => of(DOC)) };
    await TestBed.configureTestingModule({
      imports: [testTranslateModule(), HostComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: DocumentDetailService, useValue: details },
        // No Router or ActivatedRoute: the screen takes inputs and emits `back`.
        ...NO_ROUTER_PROVIDERS,
      ],
    })
      .overrideComponent(CollectionScreenComponent, {
        remove: {
          imports: [
            NxsPermissionsPanelComponent,
            NxsDocumentHistoryComponent,
            ExternalSharesComponent,
            ExtensionOutletComponent,
          ],
        },
        add: { imports: [PanelStub, HistoryStub, SharesStub, OutletStub] },
      })
      .compileComponents();
  });

  it('is the Permissions screen: its name beside the arrow, the collection under it', async () => {
    await render('permissions');

    expect(el().querySelector('.header [role="heading"]')?.textContent?.trim()).toBe('Permissions');
    expect(el().querySelector('lib-page-intro')?.textContent).toContain('Brand assets');
    expect(el().querySelector('nxs-permissions-panel')).not.toBeNull();
    expect(el().querySelector('lib-external-shares')).not.toBeNull();
    expect(el().querySelector('nxs-document-history')).toBeNull();
  });

  it('offers Add permission in the header on the Permissions screen, and asks the panel to open its editor', async () => {
    await render('permissions');
    const button = el().querySelector('.actions button') as HTMLButtonElement;
    expect(button.textContent?.trim()).toBe('Add permission');

    button.click();
    fixture.detectChanges();

    const panel = fixture.debugElement.query((e) => e.name === 'nxs-permissions-panel');
    expect(panel.componentInstance.addRequest()).toBe(1);
  });

  it('offers no Add permission on the History screen', async () => {
    await render('history');

    expect(el().querySelector('.actions button')).toBeNull();
  });

  it('is the History screen: the document history, with no permissions on it', async () => {
    await render('history');

    expect(el().querySelector('.header [role="heading"]')?.textContent?.trim()).toBe('History');
    expect(el().querySelector('nxs-document-history')).not.toBeNull();
    expect(el().querySelector('nxs-permissions-panel')).toBeNull();
    expect(el().querySelector('lib-external-shares')).toBeNull();
  });

  it('renders and emits with no Router or ActivatedRoute available', async () => {
    await render('history');
    expect(el().querySelector('nxs-document-history')).not.toBeNull();

    (el().querySelector('.header button') as HTMLButtonElement).click();
    expect(host().backs).toHaveLength(1);
  });

  it('goes back to the collection, and names it', async () => {
    await render('permissions');
    const back = el().querySelector('.header button') as HTMLButtonElement;

    expect(back.getAttribute('aria-label')).toBe('Back to “Brand assets”');
    back.click();
    expect(host().backs).toEqual([{ toGrid: false, uid: 'c-1' }]);
  });

  it('goes back to the grid when it was opened from a card’s menu', async () => {
    await render('history', 'card');
    const back = el().querySelector('.header button') as HTMLButtonElement;

    expect(back.getAttribute('aria-label')).toBe('Back to all collections');
    back.click();
    expect(host().backs).toEqual([{ toGrid: true, uid: 'c-1' }]);
  });

  it('says it could not load the collection, and draws no content', async () => {
    details.getFullDocument.mockReturnValue(throwError(() => ({ status: 500 })));
    await render('permissions');

    expect(el().querySelector('nxs-error-state')).not.toBeNull();
    expect(el().querySelector('nxs-permissions-panel')).toBeNull();
  });

  it('is the Permissions screen when it is not told which', async () => {
    await render(null);

    expect(el().querySelector('nxs-permissions-panel')).not.toBeNull();
  });

  it('reads nothing without a collection id, and says nothing is wrong', async () => {
    await render('permissions', null, '');

    expect(details.getFullDocument).not.toHaveBeenCalled();
    expect(el().querySelector('nxs-error-state')).toBeNull();
  });

  it('reads the collection again on Retry', async () => {
    details.getFullDocument.mockReturnValueOnce(throwError(() => ({ status: 500 })));
    await render('permissions');
    expect(el().querySelector('nxs-error-state')).not.toBeNull();

    details.getFullDocument.mockReturnValue(of(DOC));
    (el().querySelector('nxs-error-state button') as HTMLButtonElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(details.getFullDocument).toHaveBeenCalledTimes(2);
    expect(el().querySelector('nxs-permissions-panel')).not.toBeNull();
  });

  describe('when the person moves to another collection before an answer comes', () => {
    it('keeps the collection it is on, not the late answer for the one it left', async () => {
      const late = new Subject<NuxeoDocument>();
      details.getFullDocument.mockImplementation((uid: string) =>
        uid === 'first' ? late : of({ ...DOC, uid: 'second', title: 'Second' }),
      );
      await render('permissions', null, 'first');

      goTo('second');
      await fixture.whenStable();
      late.next({ ...DOC, uid: 'first', title: 'First' });
      fixture.detectChanges();

      expect(el().querySelector('lib-page-intro')?.textContent).toContain('Second');
    });

    it('does not bring a collection back when the host cleared the id before its answer', async () => {
      const late = new Subject<NuxeoDocument>();
      details.getFullDocument.mockImplementation(() => late);
      await render('permissions', null, 'first');

      goTo('');
      await fixture.whenStable();
      late.next({ ...DOC, uid: 'first', title: 'First' });
      fixture.detectChanges();

      expect(el().querySelector('lib-page-intro')?.textContent ?? '').not.toContain('First');
    });

    it('clears the collection shown when the host clears the id', async () => {
      await render('permissions', null, 'c-1');
      expect(el().querySelector('lib-page-intro')?.textContent).toContain('Brand assets');

      goTo('');
      await fixture.whenStable();

      expect(el().querySelector('lib-page-intro')?.textContent ?? '').not.toContain('Brand assets');
    });

    it('does not show an error from the collection it left', async () => {
      const late = new Subject<NuxeoDocument>();
      details.getFullDocument.mockImplementation((uid: string) =>
        uid === 'first' ? late : of(DOC),
      );
      await render('permissions', null, 'first');

      goTo('second');
      await fixture.whenStable();
      late.error({ status: 500 });
      fixture.detectChanges();

      expect(el().querySelector('nxs-error-state')).toBeNull();
    });

    it('does not show the name of the collection it left while the next one loads', async () => {
      const next = new Subject<NuxeoDocument>();
      details.getFullDocument.mockImplementation((uid: string) =>
        uid === 'first' ? of({ ...DOC, uid: 'first', title: 'First' }) : next,
      );
      await render('permissions', null, 'first');
      expect(el().querySelector('lib-page-intro')?.textContent).toContain('First');

      goTo('second');

      expect(el().querySelector('lib-page-intro')?.textContent).not.toContain('First');
    });

    it('takes the newest answer when the person goes there and back before the first comes', async () => {
      const stale = new Subject<NuxeoDocument>();
      const fresh = new Subject<NuxeoDocument>();
      let reads = 0;
      details.getFullDocument.mockImplementation((uid: string) =>
        uid === 'first' ? (++reads === 1 ? stale : fresh) : of({ ...DOC, uid: 'second' }),
      );
      await render('permissions', null, 'first');

      goTo('second');
      goTo('first');
      fresh.next({ ...DOC, uid: 'first', title: 'Newest' });
      stale.next({ ...DOC, uid: 'first', title: 'Stale' });
      fixture.detectChanges();

      expect(el().querySelector('lib-page-intro')?.textContent).toContain('Newest');
    });
  });
});
