import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { Subject, of, type Observable } from 'rxjs';

import { AiFeatureFlagService, AiGatewayService } from '@agentic-ui/shared/ai-client';
import {
  CollectionService,
  DocumentChanges,
  DocumentDetailService,
  DocumentService,
  TaskService,
  type NuxeoDocument,
  type NuxeoDocumentList,
} from '@nuxeo/satori-platform/nuxeo-client';

import { AuthService } from '../auth/auth.service';
import { testTranslateModule } from '../i18n/translate-testing';
import { DashboardPageComponent } from './dashboard-page.component';

globalThis.ResizeObserver ??= class implements ResizeObserver {
  observe(): void {
    /* no-op */
  }
  unobserve(): void {
    /* no-op */
  }
  disconnect(): void {
    /* no-op */
  }
};

const doc = (uid: string, title = uid): NuxeoDocument =>
  ({ uid, type: 'File', title, path: `/ws/${uid}`, properties: {} }) as unknown as NuxeoDocument;
const list = (...entries: NuxeoDocument[]): NuxeoDocumentList =>
  ({ entries, totalSize: entries.length }) as unknown as NuxeoDocumentList;

/**
 * NXSAT-867: the full-screen viewer opened from a widget runs the header's actions on the file. Each
 * reports what it changed through `DocumentChanges`, and the widgets behind the viewer read their
 * rows again, so a rename or a file moved to the trash shows on the dashboard at once.
 */
describe('DashboardPageComponent after a document changed elsewhere', () => {
  let fixture: ComponentFixture<DashboardPageComponent>;
  let edited: jasmine.Spy<() => Observable<NuxeoDocumentList>>;
  let viewed: jasmine.Spy<() => Observable<NuxeoDocumentList>>;
  let favorites: jasmine.Spy<() => Observable<NuxeoDocumentList>>;

  beforeEach(async () => {
    edited = jasmine.createSpy('getRecentlyEdited').and.returnValue(of(list(doc('a', 'a.pdf'))));
    viewed = jasmine.createSpy('getRecentlyViewed').and.returnValue(of(list(doc('a', 'a.pdf'))));
    favorites = jasmine.createSpy('getFavorites').and.returnValue(of(list(doc('a', 'a.pdf'))));
    await TestBed.configureTestingModule({
      imports: [testTranslateModule(), DashboardPageComponent],
      providers: [
        provideNoopAnimations(),
        provideRouter([]),
        { provide: MatDialog, useValue: jasmine.createSpyObj('MatDialog', ['open']) },
        {
          provide: DocumentService,
          useValue: { getRecentlyEdited: edited, getRecentlyViewed: viewed },
        },
        { provide: TaskService, useValue: { getUserTasks: () => of([]) } },
        { provide: CollectionService, useValue: { getFavorites: favorites } },
        { provide: DocumentDetailService, useValue: { fetchThumbnail: () => of(null) } },
        { provide: AiGatewayService, useValue: { getInsights: () => of({ insights: [] }) } },
        { provide: AiFeatureFlagService, useValue: { aiEnabled: signal(false) } },
        { provide: AuthService, useValue: { username: signal('Administrator') } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(DashboardPageComponent);
    fixture.detectChanges();
  });

  it('reads every document widget again, and shows the new name', () => {
    const page = fixture.componentInstance;
    expect(page.recentlyEdited().map((row) => row.title)).toEqual(['a.pdf']);
    edited.and.returnValue(of(list(doc('a', 'Renamed.pdf'))));
    viewed.and.returnValue(of(list(doc('a', 'Renamed.pdf'))));
    favorites.and.returnValue(of(list(doc('a', 'Renamed.pdf'))));

    TestBed.inject(DocumentChanges).updated('a');

    expect(edited).toHaveBeenCalledTimes(2);
    expect(viewed).toHaveBeenCalledTimes(2);
    expect(favorites).toHaveBeenCalledTimes(2);
    expect(page.recentlyEdited().map((row) => row.title)).toEqual(['Renamed.pdf']);
    expect(page.recentlyViewed().map((row) => row.title)).toEqual(['Renamed.pdf']);
    expect(page.favorites().map((row) => row.title)).toEqual(['Renamed.pdf']);
  });

  it('drops a file moved to the trash from the widgets', () => {
    const page = fixture.componentInstance;
    edited.and.returnValue(of(list()));
    TestBed.inject(DocumentChanges).removed('a');
    expect(page.recentlyEdited()).toEqual([]);
  });

  it('keeps the rows shown while reading again, and drops an answer a later read overtook', () => {
    const page = fixture.componentInstance;
    const first = new Subject<NuxeoDocumentList>();
    const second = new Subject<NuxeoDocumentList>();
    edited.and.returnValues(first, second);
    const changes = TestBed.inject(DocumentChanges);

    changes.updated('a');
    expect(page.recentlyEditedLoading()).toBeFalse();
    expect(page.recentlyEdited().map((row) => row.title)).toEqual(['a.pdf']);
    changes.updated('a');
    second.next(list(doc('a', 'Second.pdf')));
    first.next(list(doc('a', 'First.pdf')));
    expect(page.recentlyEdited().map((row) => row.title)).toEqual(['Second.pdf']);
  });
});
