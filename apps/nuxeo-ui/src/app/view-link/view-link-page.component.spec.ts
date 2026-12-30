/**
 * Where a copied link (`/view/<uid>`) lands: it reads the document by its id and opens it where it
 * is now. Load-bearing: the readable-folder case goes to Browse with `?preview` (where the viewer
 * opens among the folder's files), the unreadable-folder case opens the viewer on the file alone,
 * and neither a refusal nor a deleted file says the file's name or offers its folder.
 */
import { Component, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Subject, of, throwError, type Observable } from 'rxjs';

import { NxsViewerLauncher, provideNxsViewerLauncher } from '@nuxeo/satori-platform/components';
import { DocumentDetailService, type NuxeoDocument } from '@nuxeo/satori-platform/nuxeo-client';

import { AuthService } from '../auth/auth.service';
import { ENDED_SHARE_LINK_STORAGE_KEY } from '../auth/share-token.util';
import { testTranslateModule } from '../i18n/translate-testing';
import { ViewLinkPageComponent } from './view-link-page.component';

@Component({ standalone: true, template: '' })
class BlankPageComponent {}

const CLAIMS = '/default-domain/workspaces/Claims';

function pdf(overrides: Partial<NuxeoDocument> = {}): NuxeoDocument {
  return {
    uid: 'a',
    type: 'File',
    title: 'Secret plan.pdf',
    path: `${CLAIMS}/a`,
    lastModified: '',
    properties: { 'file:content': { name: 'a.pdf', 'mime-type': 'application/pdf' } },
    ...overrides,
  } as NuxeoDocument;
}

/** The file with Nuxeo's trail of the ancestors the user can read, up to the first they cannot. */
function withTrail(doc: NuxeoDocument, ...paths: string[]): NuxeoDocument {
  return {
    ...doc,
    contextParameters: { breadcrumb: { entries: paths.map((path) => ({ path, title: path })) } },
  } as NuxeoDocument;
}

/** Holds `/slow` until the test lets it through. */
let slowGate: Promise<boolean>;

describe('ViewLinkPageComponent', () => {
  let read: jasmine.Spy<(uid: string, options?: unknown) => Observable<NuxeoDocument>>;
  let harness: RouterTestingHarness;
  let router: Router;
  let launcher: NxsViewerLauncher;
  /** Who is signed in: `transient/…` is how Nuxeo signs in an external share recipient. */
  let user: string | null;

  const text = (): string => (harness.routeNativeElement?.textContent ?? '').replace(/\s+/g, ' ');

  async function land(url: string, state?: Record<string, unknown>): Promise<void> {
    if (state) await router.navigateByUrl(url, { state });
    else await harness.navigateByUrl(url);
    harness.detectChanges();
    await harness.fixture.whenStable();
    harness.detectChanges();
  }

  afterEach(() => sessionStorage.removeItem(ENDED_SHARE_LINK_STORAGE_KEY));

  beforeEach(async () => {
    user = 'jdoe';
    read = jasmine.createSpy('getFullDocument');
    await TestBed.configureTestingModule({
      imports: [
        testTranslateModule({
          'app.view-link.missing': 'This file does not exist or was deleted.',
          'app.view-link.go-to-dashboard': 'Go to the dashboard',
          'app.view-link.open-file': 'Open file',
          'app.view-link.open': 'Open',
          'app.view-link.failed': 'This link could not be opened',
          'satori-components.error-state.forbidden.heading': 'You do not have access',
          'app.view-link.share-ended':
            'This share has ended or was removed. Ask the person who shared it with you for a new link.',
        }),
      ],
      providers: [
        provideZonelessChangeDetection(),
        provideNoopAnimations(),
        provideNxsViewerLauncher(),
        provideRouter([
          { path: 'view/:uid', component: ViewLinkPageComponent },
          // A page that takes its time, as a lazy feature does while its bundle loads.
          { path: 'slow', canActivate: [() => slowGate], component: BlankPageComponent },
          {
            path: 'broken',
            loadComponent: () => Promise.reject(new Error('chunk failed to load')),
          },
          // Folders whose Browse page does not open: a guard says no, a bundle does not load.
          {
            path: 'browse/default-domain/workspaces/Refused',
            canActivate: [() => false],
            component: BlankPageComponent,
          },
          {
            path: 'browse/default-domain/workspaces/Broken',
            loadComponent: () => Promise.reject(new Error('chunk failed to load')),
          },
          { path: '**', component: BlankPageComponent },
        ]),
        { provide: DocumentDetailService, useValue: { getFullDocument: read } },
        { provide: AuthService, useValue: { username: () => user } },
      ],
    }).compileComponents();
    harness = await RouterTestingHarness.create();
    router = TestBed.inject(Router);
    launcher = TestBed.inject(NxsViewerLauncher);
  });

  it('reads the document with its trail of readable folders', async () => {
    read.and.returnValue(of(withTrail(pdf(), CLAIMS)));
    await land('/view/a');
    expect(read).toHaveBeenCalledWith('a', { breadcrumb: true });
  });

  it('opens a file in a folder the user can read in Browse, at that folder, on the file', async () => {
    read.and.returnValue(of(withTrail(pdf(), '/default-domain', CLAIMS, `${CLAIMS}/a`)));
    const navigate = spyOn(router, 'navigateByUrl').and.callThrough();
    await land('/view/a');

    const [target, extras] = navigate.calls.mostRecent().args;
    expect(router.serializeUrl(target as never)).toBe(
      '/browse/default-domain/workspaces/Claims?preview=a',
    );
    // Back leaves the link rather than landing on it and being sent forward again.
    expect(extras).toEqual({ replaceUrl: true });
    expect(launcher.session()).toBeNull();
  });

  it('finds the folder the file is in now, not the one it was in when the link was copied', async () => {
    const moved = '/default-domain/workspaces/Archive';
    read.and.returnValue(of(withTrail(pdf({ path: `${moved}/a` }), moved, `${moved}/a`)));
    await land('/view/a');
    expect(router.url).toBe('/browse/default-domain/workspaces/Archive?preview=a');
  });

  it('opens a file whose folder the user cannot read alone in the viewer, and again once closed', async () => {
    // Nuxeo's trail stops at the first folder the user cannot read: the file alone.
    const file = withTrail(pdf(), `${CLAIMS}/a`);
    read.and.returnValue(of(file));
    await land('/view/a');

    expect(router.url).toBe('/view/a');
    // Load-bearing: one file, so no Previous or Next.
    expect(launcher.session()).toEqual({ id: jasmine.any(Number), files: [file], index: 0 });

    launcher.close();
    harness.detectChanges();
    await harness.fixture.whenStable();
    const again = [...harness.routeNativeElement!.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Open file',
    );
    expect(text()).toContain('Secret plan.pdf');
    // Load-bearing: on a link just loaded nothing had focus, so without a target it would be lost.
    expect(document.activeElement).toBe(again!);
    again!.click();
    expect(launcher.session()?.files).toEqual([file]);
  });

  it('holds a link read after the viewer was opened on something else, rather than replace it', async () => {
    const answer = new Subject<NuxeoDocument>();
    read.and.returnValue(answer);
    await land('/view/a');
    // As the Clipboard drawer opens a file: over this page, without navigating.
    const other = pdf({ uid: 'b', title: 'Other.pdf' });
    launcher.open({ visibleFiles: [other], file: other });
    answer.next(withTrail(pdf(), CLAIMS, `${CLAIMS}/a`));
    harness.detectChanges();
    await harness.fixture.whenStable();

    expect(router.url).toBe('/view/a');
    expect(launcher.session()?.files).toEqual([other]);
    expect(text()).toContain('Secret plan.pdf');

    const open = [...harness.routeNativeElement!.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Open',
    );
    open!.click();
    await harness.fixture.whenStable();
    expect(router.url).toBe('/browse/default-domain/workspaces/Claims?preview=a');
  });

  it('drops a read still running when the user leaves for a page that is still loading', async () => {
    const answer = new Subject<NuxeoDocument>();
    read.and.returnValue(answer);
    await land('/view/a');
    let letThrough: (pass: boolean) => void = () => undefined;
    slowGate = new Promise((resolve) => (letThrough = resolve));

    const leaving = router.navigateByUrl('/slow');
    // The link's answer arrives while `/slow` is still loading, this page still on screen.
    answer.next(withTrail(pdf(), CLAIMS, `${CLAIMS}/a`));
    letThrough(true);
    await leaving;
    await harness.fixture.whenStable();

    // Load-bearing: the redirect to the file's folder would have cancelled `/slow`.
    expect(router.url).toBe('/slow');
    expect(launcher.session()).toBeNull();
  });

  it('reads the link again when leaving it is cancelled, or fails, so it does not stay loading', async () => {
    const doc = withTrail(pdf(), CLAIMS, `${CLAIMS}/a`);
    read.and.returnValue(new Subject<NuxeoDocument>());
    await land('/view/a');

    // A guard says no: the link page stays on screen.
    slowGate = Promise.resolve(false);
    read.and.returnValue(new Subject<NuxeoDocument>());
    await router.navigateByUrl('/slow');
    expect(read).toHaveBeenCalledTimes(2);

    // A page whose bundle does not load: the navigation fails, and the link opens as it would have.
    read.and.returnValue(of(doc));
    await router.navigateByUrl('/broken').catch(() => false);
    await harness.fixture.whenStable();
    expect(read).toHaveBeenCalledTimes(3);
    expect(router.url).toBe('/browse/default-domain/workspaces/Claims?preview=a');
  });

  it("holds the link when a file is opened before the link's file alone is drawn", async () => {
    const answer = new Subject<NuxeoDocument>();
    read.and.returnValue(answer);
    await land('/view/a');
    // The answer sets the file to open alone; a drawer opens another before the next render.
    answer.next(pdf());
    const other = pdf({ uid: 'b', title: 'Other.pdf' });
    launcher.open({ visibleFiles: [other], file: other });
    harness.detectChanges();
    await harness.fixture.whenStable();
    harness.detectChanges();

    // Load-bearing: the queued opening would otherwise replace the user's newer choice.
    expect(launcher.session()?.files).toEqual([other]);
    expect(text()).toContain('Secret plan.pdf');
    expect(text()).not.toContain('Open file');
  });

  it('still holds the link, read again after leaving was cancelled, over a file opened meanwhile', async () => {
    read.and.returnValue(new Subject<NuxeoDocument>());
    await land('/view/a');
    // The Clipboard drawer opens a file while the link is read, then leaving the page is refused.
    const other = pdf({ uid: 'b', title: 'Other.pdf' });
    launcher.open({ visibleFiles: [other], file: other });
    slowGate = Promise.resolve(false);
    read.and.returnValue(of(pdf()));
    await router.navigateByUrl('/slow');
    harness.detectChanges();
    await harness.fixture.whenStable();

    // Load-bearing: the read again would otherwise open the link's file alone over the user's choice.
    expect(read).toHaveBeenCalledTimes(2);
    expect(launcher.session()?.files).toEqual([other]);
    expect(text()).toContain('Secret plan.pdf');
  });

  it('offers Retry, rather than reading again, when its own redirect to the folder does not open', async () => {
    for (const folder of [
      '/default-domain/workspaces/Refused',
      '/default-domain/workspaces/Broken',
    ]) {
      await router.navigateByUrl('/dashboard');
      read.calls.reset();
      const answer = new Subject<NuxeoDocument>();
      read.and.callFake(() => answer);
      await land('/view/a');

      // The answer arrives later, as it does from the server: the redirect starts while it is read.
      answer.next(withTrail(pdf({ path: `${folder}/a` }), folder, `${folder}/a`));
      await harness.fixture.whenStable();
      harness.detectChanges();

      // Load-bearing: reading again would redirect again, and fail again, with no way out.
      expect(read).withContext(folder).toHaveBeenCalledTimes(1);
      expect(router.url).withContext(folder).toBe('/view/a');
      expect(text()).withContext(folder).toContain('This link could not be opened');
      expect(harness.routeNativeElement!.querySelector('nxs-error-state button'))
        .withContext(folder)
        .not.toBeNull();
    }
  });

  it('opens the file alone, not its folder, when Browse sent the link back', async () => {
    read.and.returnValue(of(withTrail(pdf(), CLAIMS, `${CLAIMS}/a`)));
    await land('/view/a', { nxsViewLinkAlone: true });
    expect(router.url).toBe('/view/a');
    expect(launcher.session()?.files.length).toBe(1);
  });

  describe('a link that names the viewer’s page (NXSAT-936)', () => {
    it('carries the page to Browse beside the file, for the viewer to open it there', async () => {
      read.and.returnValue(of(withTrail(pdf(), '/default-domain', CLAIMS, `${CLAIMS}/a`)));
      const navigate = spyOn(router, 'navigateByUrl').and.callThrough();
      await land('/view/a?page=5');
      // Load-bearing: the old page sent `?preview=a` alone, and the page was lost.
      expect(router.serializeUrl(navigate.calls.mostRecent().args[0] as never)).toBe(
        '/browse/default-domain/workspaces/Claims?preview=a&previewPage=5',
      );
    });

    it('opens the file alone at that page, and again at it once closed', async () => {
      const file = withTrail(pdf(), `${CLAIMS}/a`);
      read.and.returnValue(of(file));
      await land('/view/a?page=5');
      expect(launcher.session()).toEqual({
        id: jasmine.any(Number),
        files: [file],
        index: 0,
        page: 5,
      });

      launcher.close();
      harness.detectChanges();
      await harness.fixture.whenStable();
      [...harness.routeNativeElement!.querySelectorAll('button')]
        .find((button) => button.textContent?.trim() === 'Open file')!
        .click();
      expect(launcher.session()?.page).toBe(5);
    });

    it('opens the new page when only the link’s page changes, once the file is shown', async () => {
      read.and.returnValue(of(withTrail(pdf(), `${CLAIMS}/a`)));
      await land('/view/a?page=2');
      expect(launcher.session()?.page).toBe(2);

      await land('/view/a?page=5');
      // Load-bearing: the component is reused and only its query changes; the page was ignored.
      expect(launcher.session()?.page).toBe(5);
    });

    it('does not stay loading when the page changes while the link is still being read', async () => {
      read.and.returnValue(new Subject<NuxeoDocument>());
      await land('/view/a?page=2');

      const file = withTrail(pdf(), `${CLAIMS}/a`);
      read.and.returnValue(of(file));
      await land('/view/a?page=5');
      // Load-bearing: leaving dropped the first read and nothing started another; the spinner stayed.
      expect(read).toHaveBeenCalledTimes(2);
      expect(launcher.session()).toEqual({
        id: jasmine.any(Number),
        files: [file],
        index: 0,
        page: 5,
      });
    });

    it('reads the same link again when another parameter changes while it is still read', async () => {
      read.and.returnValue(new Subject<NuxeoDocument>());
      await land('/view/a?page=2');
      const file = withTrail(pdf(), `${CLAIMS}/a`);
      read.and.returnValue(of(file));
      await land('/view/a?page=2&x=1');
      // Load-bearing: the navigation dropped the read, and the same link started none; it stayed loading.
      expect(read).toHaveBeenCalledTimes(2);
      expect(launcher.session()?.files).toEqual([file]);

      read.and.returnValue(new Subject<NuxeoDocument>());
      await land('/view/b');
      read.and.returnValue(of(withTrail(pdf({ uid: 'b' }), `${CLAIMS}/b`)));
      await land('/view/b#top');
      expect(read).toHaveBeenCalledTimes(4);
    });

    it('reads the link once when another parameter changes (control)', async () => {
      read.and.returnValue(of(withTrail(pdf(), `${CLAIMS}/a`)));
      await land('/view/a?page=2');
      await land('/view/a?page=2&x=1');
      expect(read).toHaveBeenCalledTimes(1);
    });

    it('ignores a page that is not a whole number from 1', async () => {
      read.and.returnValue(of(withTrail(pdf(), '/default-domain', CLAIMS, `${CLAIMS}/a`)));
      for (const bad of ['0', '-1', 'abc', '2.5']) {
        await land(`/view/a?page=${bad}`);
        expect(router.url).toBe('/browse/default-domain/workspaces/Claims?preview=a');
      }
    });
  });

  it('opens a file in the trash alone in the viewer, even in a folder the user can read (NXSAT-933)', async () => {
    // Load-bearing: it went to the document page. Browse does not list it.
    const file = withTrail(pdf({ isTrashed: true }), '/default-domain', CLAIMS, `${CLAIMS}/a`);
    read.and.returnValue(of(file));
    await land('/view/a');
    expect(router.url).toBe('/view/a');
    expect(launcher.session()).toEqual({ id: jasmine.any(Number), files: [file], index: 0 });
  });

  it('opens a version alone in the viewer, even in a folder the user can read (NXSAT-934)', async () => {
    // Load-bearing: it went to the document page. Browse does not list it.
    const file = withTrail(pdf({ isVersion: true }), '/default-domain', CLAIMS, `${CLAIMS}/a`);
    read.and.returnValue(of(file));
    await land('/view/a');
    expect(router.url).toBe('/view/a');
    expect(launcher.session()).toEqual({ id: jasmine.any(Number), files: [file], index: 0 });
  });

  it('opens anything the viewer does not take where every list opens it', async () => {
    const cases: [Partial<NuxeoDocument>, string][] = [
      [
        { type: 'Folder', path: CLAIMS, properties: {} },
        '/browse/default-domain/workspaces/Claims',
      ],
      [{ type: 'Note', properties: {} }, '/doc/a'],
      // A trashed Note or a Note's version has nothing for the viewer to show either.
      [{ type: 'Note', properties: {}, isVersion: true }, '/doc/a'],
      [{ type: 'Note', properties: {}, isTrashed: true }, '/doc/a'],
    ];
    for (const [overrides, expected] of cases) {
      read.and.returnValue(of(withTrail(pdf(overrides), CLAIMS)));
      await land('/view/a');
      expect(router.url).withContext(JSON.stringify(overrides)).toBe(expected);
      expect(launcher.session()).toBeNull();
    }
  });

  it('says "You do not have access" to a user who cannot read the document, without a name', async () => {
    read.and.returnValue(throwError(() => ({ status: 403 })));
    await land('/view/a');
    expect(harness.routeNativeElement!.querySelector('nxs-error-state')).not.toBeNull();
    expect(text()).toContain('You do not have access');
    expect(text()).not.toContain('Secret plan');
    expect(text()).toContain('Go to the dashboard');
    expect(launcher.session()).toBeNull();
  });

  it('says a deleted file does not exist, and offers the way home, not its folder', async () => {
    read.and.returnValue(throwError(() => ({ status: 404 })));
    await land('/view/a');
    expect(text()).toContain('This file does not exist or was deleted.');
    expect(harness.routeNativeElement!.querySelectorAll('a')).toHaveSize(0);

    const home = [...harness.routeNativeElement!.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Go to the dashboard',
    );
    home!.click();
    await harness.fixture.whenStable();
    expect(router.url).toBe('/dashboard');
  });

  describe('an external share recipient (NXSAT-931)', () => {
    const ENDED = 'This share has ended or was removed.';

    it('says the share ended, not "no access" or "deleted", for a file refused or gone', async () => {
      user = 'transient/r@example.invalid';
      for (const status of [403, 404]) {
        read.and.returnValue(throwError(() => ({ status })));
        await land(`/view/a${status}`);
        // Load-bearing: the recipient was told they had no access, or that the file was deleted.
        expect(text()).withContext(String(status)).toContain(ENDED);
        expect(text()).not.toContain('You do not have access');
        expect(text()).not.toContain('does not exist');
        expect(text()).not.toContain('Secret plan');
      }
    });

    it('says so too after a link that signed no one in, on a server with anonymous access', async () => {
      user = 'Anonymous';
      sessionStorage.setItem(ENDED_SHARE_LINK_STORAGE_KEY, '1');
      read.and.returnValue(throwError(() => ({ status: 403 })));
      await land('/view/a');
      expect(text()).toContain(ENDED);
    });

    it('sends a file the viewer has no preview for to its document page', async () => {
      user = 'transient/r@example.invalid';
      const zip = pdf({
        properties: { 'file:content': { name: 'a.zip', 'mime-type': 'application/zip' } },
      } as Partial<NuxeoDocument>);
      read.and.returnValue(of(withTrail(zip, `${CLAIMS}/a`)));
      await land('/view/a');
      // Load-bearing: it opened a "No preview" viewer the recipient cannot close.
      expect(launcher.session()).toBeNull();
      expect(router.url).toBe('/doc/a');
    });

    it('opens the shared file alone even when the recipient can read its folder', async () => {
      user = 'transient/r@example.invalid';
      const file = withTrail(pdf(), '/default-domain', CLAIMS, `${CLAIMS}/a`);
      read.and.returnValue(of(file));
      await land('/view/a');
      // Load-bearing: it went to Browse, whose viewer steps through the folder's files.
      expect(router.url).toBe('/view/a');
      expect(launcher.session()?.files).toEqual([file]);
    });

    it('still opens a file it previews alone in the viewer (control)', async () => {
      user = 'transient/r@example.invalid';
      read.and.returnValue(of(withTrail(pdf(), `${CLAIMS}/a`)));
      await land('/view/a');
      expect(launcher.session()?.files.length).toBe(1);
    });

    it('leaves a signed-in employee’s refusal and no-preview file as they were (control)', async () => {
      read.and.returnValue(throwError(() => ({ status: 403 })));
      await land('/view/a');
      expect(text()).toContain('You do not have access');

      const zip = pdf({
        properties: { 'file:content': { name: 'a.zip', 'mime-type': 'application/zip' } },
      } as Partial<NuxeoDocument>);
      read.and.returnValue(of(withTrail(zip, `${CLAIMS}/a`)));
      await land('/view/b');
      expect(launcher.session()).not.toBeNull();
    });
  });

  it('offers Retry after a server error, and reads the link again', async () => {
    read.and.returnValue(throwError(() => ({ status: 500 })));
    await land('/view/a');
    expect(text()).toContain('This link could not be opened');

    read.and.returnValue(of(withTrail(pdf(), CLAIMS, `${CLAIMS}/a`)));
    const retry =
      harness.routeNativeElement!.querySelector<HTMLButtonElement>('nxs-error-state button');
    retry!.click();
    await harness.fixture.whenStable();
    expect(read).toHaveBeenCalledTimes(2);
    expect(router.url).toBe('/browse/default-domain/workspaces/Claims?preview=a');
  });
});
