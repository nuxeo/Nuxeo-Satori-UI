import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NavigationStart, Router, type Event as RouterEvent } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { NxsViewerLauncher } from '@nuxeo/satori-platform/components';
import { DocumentDetailService, type NuxeoDocument } from '@nuxeo/satori-platform/nuxeo-client';

import { DocumentOpener } from './document-opener.service';

function doc(uid: string, type: string, properties: Record<string, unknown>, path = `/ws/${uid}`) {
  return { uid, type, title: uid, path, lastModified: '', properties } as NuxeoDocument;
}

const pdf = (uid: string) =>
  doc(uid, 'File', { 'file:content': { name: `${uid}.pdf`, 'mime-type': 'application/pdf' } });
const note = (uid: string) => doc(uid, 'Note', { 'file:content': null, 'note:note': 'text' });
const folder = (uid: string) => doc(uid, 'Folder', {});

describe('DocumentOpener', () => {
  let navigateByUrl: ReturnType<typeof vi.fn>;
  let routerEvents: Subject<RouterEvent>;
  let getFullDocument: ReturnType<typeof vi.fn>;
  let launcher: {
    open: ReturnType<typeof vi.fn>;
    session: ReturnType<typeof signal<{ id: number } | null>>;
    openings: number;
  } | null;
  let opener: DocumentOpener;

  function setup(withLauncher = true): void {
    navigateByUrl = vi.fn(() => Promise.resolve(true));
    routerEvents = new Subject<RouterEvent>();
    getFullDocument = vi.fn();
    launcher = withLauncher
      ? { open: vi.fn(), session: signal<{ id: number } | null>(null), openings: 0 }
      : null;
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: Router, useValue: { navigateByUrl, events: routerEvents } },
        { provide: DocumentDetailService, useValue: { getFullDocument } },
        ...(launcher ? [{ provide: NxsViewerLauncher, useValue: launcher }] : []),
      ],
    });
    opener = TestBed.inject(DocumentOpener);
  }

  /** What the viewer was opened with: its files' ids and the first file's. */
  function opened(): { files: string[]; file: string } {
    const request = launcher?.open.mock.calls[0]?.[0] as {
      visibleFiles: NuxeoDocument[];
      file: NuxeoDocument;
    };
    return { files: request.visibleFiles.map((f) => f.uid), file: request.file.uid };
  }

  /** The viewer opened by something that calls the launcher itself, as Browse does. */
  function openElsewhere(id: number): void {
    if (!launcher) return;
    launcher.openings += 1;
    launcher.session.set({ id });
  }

  beforeEach(() => setup());

  it('opens a file in the full-screen viewer among the list, leaving out folders and notes', () => {
    const list = [folder('f'), pdf('a'), note('n'), pdf('b')];

    opener.open(list[3], { among: list });

    expect(navigateByUrl).not.toHaveBeenCalled();
    expect(opened()).toEqual({ files: ['a', 'b'], file: 'b' });
    // The file opened is the list's own entry, so the viewer finds it among the files.
    const request = launcher?.open.mock.calls[0][0];
    expect(request.visibleFiles).toContain(request.file);
    expect(request.sameFile(pdf('b'), pdf('b'))).toBe(true);
  });

  it('opens a file alone when there is no list', () => {
    opener.open(pdf('a'));

    expect(opened()).toEqual({ files: [], file: 'a' });
  });

  it('passes on where focus goes back when the viewer closes', () => {
    const button = document.createElement('button');

    opener.open(pdf('a'), { returnFocus: [button] });

    expect(launcher?.open.mock.calls[0][0].returnFocus).toEqual([button]);
  });

  it('passes on the page a link names, and none when it names none (NXSAT-936)', () => {
    opener.open(pdf('a'), { page: 4 });
    // Load-bearing: the old opener dropped it, so a linked file not yet listed opened at page 1.
    expect(launcher?.open.mock.calls[0][0].page).toBe(4);

    opener.open(pdf('b'));
    expect('page' in launcher!.open.mock.calls[1][0]).toBe(false);
  });

  it('opens a collection in Collections and a folder in Browse', () => {
    opener.open(doc('c', 'Collection', {}));
    opener.open(folder('f'));
    opener.open({ uid: 'g', type: 'Workspace', path: '/ws/g' });

    expect(navigateByUrl.mock.calls).toEqual([
      ['/collections/c'],
      ['/browse/ws/f'],
      ['/browse/ws/g'],
    ]);
    expect(launcher?.open).not.toHaveBeenCalled();
  });

  it('opens a document with nothing to view on its page', () => {
    opener.open(note('n'));
    opener.open(doc('e', 'File', { 'file:content': null }));

    expect(navigateByUrl.mock.calls).toEqual([['/doc/n'], ['/doc/e']]);
    expect(launcher?.open).not.toHaveBeenCalled();
  });

  it('opens a document in the trash on its page', () => {
    opener.open({ ...pdf('a'), isTrashed: true });

    expect(navigateByUrl).toHaveBeenCalledWith('/doc/a');
    expect(launcher?.open).not.toHaveBeenCalled();
  });

  it('opens a search result (no file read) in the viewer, which reads it in full', () => {
    const results = [
      { uid: 'a', type: 'File', title: 'Report', path: '/ws/a' },
      { uid: 'n', type: 'Note', title: 'Notes', path: '/ws/n' },
      { uid: 'p', type: 'Picture', title: 'Photo', path: '/ws/p' },
    ];

    opener.open(results[2], { among: results });

    expect(opened()).toEqual({ files: ['a', 'p'], file: 'p' });
    const file = launcher?.open.mock.calls[0][0].file as NuxeoDocument;
    expect(file).toMatchObject({ uid: 'p', type: 'Picture', title: 'Photo', path: '/ws/p' });
    // No `file:content`: the viewer reads the document in full before showing it.
    expect('file:content' in file.properties).toBe(false);
  });

  it('opens a search result whose type has no file on its page', () => {
    opener.open({ uid: 'n', type: 'Note', title: 'Notes' });

    expect(navigateByUrl).toHaveBeenCalledWith('/doc/n');
    expect(launcher?.open).not.toHaveBeenCalled();
  });

  it('reads an entry known by its id alone, then opens it by what it is', () => {
    getFullDocument.mockReturnValueOnce(of(pdf('a'))).mockReturnValueOnce(of(folder('f')));

    opener.open({ uid: 'a' });
    opener.open({ uid: 'f' });

    expect(getFullDocument.mock.calls).toEqual([['a'], ['f']]);
    expect(opened().file).toBe('a');
    expect(navigateByUrl).toHaveBeenCalledWith('/browse/ws/f');
  });

  it('opens the document page when an entry known by its id alone cannot be read', () => {
    getFullDocument.mockReturnValue(throwError(() => new Error('403')));

    opener.open({ uid: 'x' });

    expect(navigateByUrl).toHaveBeenCalledWith('/doc/x');
    expect(launcher?.open).not.toHaveBeenCalled();
  });

  it('goes to a page the way the caller says, when it says', () => {
    const navigate = vi.fn();

    opener.open(folder('f'), { navigate });
    opener.open(note('n'), { navigate });

    expect(navigate.mock.calls).toEqual([['/browse/ws/f'], ['/doc/n']]);
    expect(navigateByUrl).not.toHaveBeenCalled();
  });

  it('drops a read that another open overtook: it neither opens over nor navigates away', () => {
    const slowA = new Subject<NuxeoDocument>();
    const slowX = new Subject<NuxeoDocument>();
    getFullDocument.mockReturnValueOnce(slowA).mockReturnValueOnce(slowX);

    opener.open({ uid: 'a' });
    opener.open(pdf('b'));
    slowA.next(pdf('a'));
    expect(launcher?.open).toHaveBeenCalledTimes(1);
    expect(opened().file).toBe('b');

    opener.open({ uid: 'x' });
    opener.open(pdf('c'));
    slowX.error(new Error('403'));
    expect(navigateByUrl).not.toHaveBeenCalled();
  });

  it('drops a read when the viewer is opened by something else before it answers', () => {
    // Browse opens the viewer through the launcher directly, not through the opener.
    const slowA = new Subject<NuxeoDocument>();
    const slowX = new Subject<NuxeoDocument>();
    getFullDocument.mockReturnValueOnce(slowA).mockReturnValueOnce(slowX);

    opener.open({ uid: 'a' });
    openElsewhere(7);
    slowA.next(pdf('a'));

    opener.open({ uid: 'x' });
    openElsewhere(8);
    slowX.error(new Error('403'));

    expect(launcher?.open).not.toHaveBeenCalled();
    expect(navigateByUrl).not.toHaveBeenCalled();
  });

  it('drops a read when the viewer is opened and closed again before it answers', () => {
    // Closed when the read started and closed when it answers: only the opening in between says
    // the user moved on.
    const slowA = new Subject<NuxeoDocument>();
    const slowX = new Subject<NuxeoDocument>();
    getFullDocument.mockReturnValueOnce(slowA).mockReturnValueOnce(slowX);

    opener.open({ uid: 'a' });
    openElsewhere(7);
    launcher?.session.set(null);
    slowA.next(pdf('a'));

    opener.open({ uid: 'x' });
    openElsewhere(8);
    launcher?.session.set(null);
    slowX.error(new Error('403'));

    expect(launcher?.open).not.toHaveBeenCalled();
    expect(navigateByUrl).not.toHaveBeenCalled();
  });

  it('still opens a read that answers while the same viewer stays on screen', () => {
    const slow = new Subject<NuxeoDocument>();
    getFullDocument.mockReturnValue(slow);
    launcher?.session.set({ id: 3 });

    opener.open({ uid: 'a' });
    slow.next(pdf('a'));

    expect(opened().file).toBe('a');
  });

  it('drops a read when the application goes to another page before it answers', () => {
    const slowA = new Subject<NuxeoDocument>();
    const slowX = new Subject<NuxeoDocument>();
    getFullDocument.mockReturnValueOnce(slowA).mockReturnValueOnce(slowX);

    opener.open({ uid: 'a' });
    routerEvents.next(new NavigationStart(1, '/tasks'));
    slowA.next(pdf('a'));

    opener.open({ uid: 'x' });
    routerEvents.next(new NavigationStart(2, '/dashboard'));
    slowX.error(new Error('403'));

    expect(launcher?.open).not.toHaveBeenCalled();
    expect(navigateByUrl).not.toHaveBeenCalled();
  });

  it('reads list entries of a custom type first: a custom folder is left out, a custom file kept', () => {
    getFullDocument.mockImplementation((uid: string) =>
      of(
        uid === 'kf'
          ? { ...doc('kf', 'ContractFolder', {}, '/ws/kf'), facets: ['Folderish'] }
          : {
              ...doc('kd', 'Contract', {
                'file:content': { name: 'c.pdf', 'mime-type': 'application/pdf' },
              }),
              facets: [],
            },
      ),
    );
    const results = [
      { uid: 'a', type: 'File', path: '/ws/a', title: 'A' },
      { uid: 'kf', type: 'ContractFolder', path: '/ws/kf', title: 'Contracts' },
      { uid: 'kd', type: 'Contract', path: '/ws/kd', title: 'Contract' },
      { uid: 'b', type: 'File', path: '/ws/b', title: 'B' },
    ];

    opener.open(results[0], { among: results });

    expect(getFullDocument.mock.calls).toEqual([['kf'], ['kd']]);
    expect(opened()).toEqual({ files: ['a', 'kd', 'b'], file: 'a' });
  });

  it('keeps a list entry it could not read, as the list has it', () => {
    getFullDocument.mockReturnValue(throwError(() => new Error('403')));
    const results = [
      { uid: 'a', type: 'File', path: '/ws/a' },
      { uid: 'kd', type: 'Contract', path: '/ws/kd' },
    ];

    opener.open(results[0], { among: results });

    expect(opened()).toEqual({ files: ['a', 'kd'], file: 'a' });
  });

  it('does not open over a page the application went to while list entries were read', () => {
    const slow = new Subject<NuxeoDocument>();
    getFullDocument.mockReturnValue(slow);

    opener.open(pdf('a'), { among: [pdf('a'), { uid: 'kd', type: 'Contract', path: '/ws/kd' }] });
    routerEvents.next(new NavigationStart(1, '/tasks'));
    slow.next({ ...doc('kd', 'Contract', { 'file:content': null }), facets: [] });
    slow.complete();

    expect(launcher?.open).not.toHaveBeenCalled();
  });

  it('opens the Collections container and a Collection-faceted folder as the document page does', () => {
    opener.open({ uid: 'cs', type: 'Collections', path: '/ws/cs' });
    opener.open({ uid: 'cf', type: 'Folder', path: '/ws/cf', facets: ['Collection'] });

    expect(navigateByUrl.mock.calls).toEqual([['/browse/ws/cs'], ['/collections/cf']]);
    expect(launcher?.open).not.toHaveBeenCalled();
  });

  it('leaves the Collections container out of the viewer’s files', () => {
    const list = [pdf('a'), { uid: 'cs', type: 'Collections', path: '/ws/cs' }];

    opener.open(list[0], { among: list });

    expect(opened().files).toEqual(['a']);
  });

  it('encodes each folder name in the Browse address', () => {
    opener.open(folder('f'));
    opener.open({ uid: 'g', type: 'Folder', path: '/ws/Q&A #1?; draft' });

    expect(navigateByUrl.mock.calls[1]).toEqual(['/browse/ws/Q%26A%20%231%3F%3B%20draft']);
  });

  it('reads a search result of a custom type first, so a custom folder opens in Browse', () => {
    getFullDocument.mockReturnValue(
      of({ ...doc('k', 'ContractFolder', {}, '/ws/k'), facets: ['Folderish'] }),
    );

    opener.open({ uid: 'k', type: 'ContractFolder', path: '/ws/k', title: 'Contracts' });

    expect(getFullDocument).toHaveBeenCalledWith('k');
    expect(navigateByUrl).toHaveBeenCalledWith('/browse/ws/k');
    expect(launcher?.open).not.toHaveBeenCalled();
  });

  it('reads nothing for a packaged file type or a listing that carries its facets', () => {
    opener.open({ uid: 'a', type: 'File', path: '/ws/a' });
    opener.open({ uid: 'k', type: 'ContractFile', path: '/ws/k', facets: ['Downloadable'] });

    expect(getFullDocument).not.toHaveBeenCalled();
    expect(launcher?.open).toHaveBeenCalledTimes(2);
  });

  it('opens a Picture read without its views in the viewer, which reads them', () => {
    // A collection's members are read with `dublincore,file`: no `picture:views`.
    const picture = doc('p', 'Picture', { 'file:content': null });

    opener.open(picture, { among: [picture, pdf('a')] });

    expect(navigateByUrl).not.toHaveBeenCalled();
    expect(opened()).toEqual({ files: ['p', 'a'], file: 'p' });
  });

  it('opens a file on its page where no page hosts the viewer', () => {
    setup(false);

    opener.open(pdf('a'));

    expect(navigateByUrl).toHaveBeenCalledWith('/doc/a');
  });
});
