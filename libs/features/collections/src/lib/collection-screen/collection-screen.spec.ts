import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
  provideZonelessChangeDetection,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, type ParamMap } from '@angular/router';
import { BehaviorSubject, Subject, of, throwError, type Observable } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { testTranslateModule } from '@agentic-ui/testing/i18n';
import {
  NxsDocumentHistoryComponent,
  NxsPermissionsPanelComponent,
} from '@nuxeo/satori-platform/components';
import { ExtensionOutletComponent } from '@nuxeo/satori-platform/extensions';
import { DocumentDetailService, type NuxeoDocument } from '@nuxeo/satori-platform/nuxeo-client';
import { ExternalSharesComponent, PageHeaderService } from '@nuxeo/satori-platform/ui';

import { CollectionScreenComponent, type CollectionScreenKind } from './collection-screen';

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
    <lib-collection-screen />
  `,
})
class HostComponent {
  readonly header = inject(PageHeaderService);
}

const DOC = { uid: 'c-1', title: 'Brand assets', type: 'Collection' } as NuxeoDocument;

describe('CollectionScreenComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let navigate: ReturnType<typeof vi.fn>;
  let details: { getFullDocument: ReturnType<typeof vi.fn> };
  let query: BehaviorSubject<ReturnType<typeof convertToParamMap>>;

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;

  async function render(
    kind: CollectionScreenKind | null,
    from: string | null = null,
    params: Observable<ParamMap> = of(convertToParamMap({ uid: 'c-1' })),
  ): Promise<void> {
    query.next(convertToParamMap(from ? { from } : {}));
    TestBed.overrideProvider(ActivatedRoute, {
      useValue: {
        data: of(kind ? { screen: kind } : {}),
        paramMap: params,
        queryParamMap: query,
      },
    });
    fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
    await fixture.whenStable();
  }

  beforeEach(async () => {
    query = new BehaviorSubject(convertToParamMap({}));
    navigate = vi.fn().mockResolvedValue(true);
    details = { getFullDocument: vi.fn(() => of(DOC)) };
    await TestBed.configureTestingModule({
      imports: [testTranslateModule(), HostComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: DocumentDetailService, useValue: details },
        { provide: Router, useValue: { navigateByUrl: navigate } },
        { provide: ActivatedRoute, useValue: {} },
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

  it('goes back to the collection, and names it', async () => {
    await render('permissions');
    const back = el().querySelector('.header button') as HTMLButtonElement;

    expect(back.getAttribute('aria-label')).toBe('Back to “Brand assets”');
    back.click();
    expect(navigate).toHaveBeenCalledWith('/collections/c-1');
  });

  it('goes back to the grid when it was opened from a card’s menu', async () => {
    await render('history', 'card');
    const back = el().querySelector('.header button') as HTMLButtonElement;

    expect(back.getAttribute('aria-label')).toBe('Back to all collections');
    back.click();
    expect(navigate).toHaveBeenCalledWith('/collections');
  });

  it('says it could not load the collection, and draws no content', async () => {
    details.getFullDocument.mockReturnValue(throwError(() => ({ status: 500 })));
    await render('permissions');

    expect(el().querySelector('nxs-error-state')).not.toBeNull();
    expect(el().querySelector('nxs-permissions-panel')).toBeNull();
  });

  it('is the Permissions screen when the route does not say which', async () => {
    await render(null);

    expect(el().querySelector('nxs-permissions-panel')).not.toBeNull();
  });

  it('reads nothing without a collection id, and says nothing is wrong', async () => {
    await render('permissions', null, of(convertToParamMap({})));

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
      const params = new BehaviorSubject(convertToParamMap({ uid: 'first' }));
      const late = new Subject<NuxeoDocument>();
      details.getFullDocument.mockImplementation((uid: string) =>
        uid === 'first' ? late : of({ ...DOC, uid: 'second', title: 'Second' }),
      );
      await render('permissions', null, params);

      params.next(convertToParamMap({ uid: 'second' }));
      fixture.detectChanges();
      await fixture.whenStable();
      late.next({ ...DOC, uid: 'first', title: 'First' });
      fixture.detectChanges();

      expect(el().querySelector('lib-page-intro')?.textContent).toContain('Second');
    });

    it('does not show an error from the collection it left', async () => {
      const params = new BehaviorSubject(convertToParamMap({ uid: 'first' }));
      const late = new Subject<NuxeoDocument>();
      details.getFullDocument.mockImplementation((uid: string) =>
        uid === 'first' ? late : of(DOC),
      );
      await render('permissions', null, params);

      params.next(convertToParamMap({ uid: 'second' }));
      fixture.detectChanges();
      await fixture.whenStable();
      late.error({ status: 500 });
      fixture.detectChanges();

      expect(el().querySelector('nxs-error-state')).toBeNull();
    });

    it('does not show the name of the collection it left while the next one loads', async () => {
      const params = new BehaviorSubject(convertToParamMap({ uid: 'first' }));
      const next = new Subject<NuxeoDocument>();
      details.getFullDocument.mockImplementation((uid: string) =>
        uid === 'first' ? of({ ...DOC, uid: 'first', title: 'First' }) : next,
      );
      await render('permissions', null, params);
      expect(el().querySelector('lib-page-intro')?.textContent).toContain('First');

      params.next(convertToParamMap({ uid: 'second' }));
      fixture.detectChanges();

      expect(el().querySelector('lib-page-intro')?.textContent).not.toContain('First');
    });

    it('takes the newest answer when the person goes there and back before the first comes', async () => {
      const params = new BehaviorSubject(convertToParamMap({ uid: 'first' }));
      const stale = new Subject<NuxeoDocument>();
      const fresh = new Subject<NuxeoDocument>();
      let reads = 0;
      details.getFullDocument.mockImplementation((uid: string) =>
        uid === 'first' ? (++reads === 1 ? stale : fresh) : of({ ...DOC, uid: 'second' }),
      );
      await render('permissions', null, params);

      params.next(convertToParamMap({ uid: 'second' }));
      params.next(convertToParamMap({ uid: 'first' }));
      fresh.next({ ...DOC, uid: 'first', title: 'Newest' });
      stale.next({ ...DOC, uid: 'first', title: 'Stale' });
      fixture.detectChanges();

      expect(el().querySelector('lib-page-intro')?.textContent).toContain('Newest');
    });
  });
});
