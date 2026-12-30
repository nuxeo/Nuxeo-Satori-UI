import { Clipboard } from '@angular/cdk/clipboard';
import { LocationStrategy } from '@angular/common';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { firstValueFrom, of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DocumentDetailService, type NuxeoDocument } from '@nuxeo/satori-platform/nuxeo-client';

import {
  DocumentActionsService,
  linkOpensAlone,
  linkOpensInViewer,
  linkPage,
  viewLinkUrl,
} from './document-actions.service';

const doc = (overrides: Partial<NuxeoDocument>): NuxeoDocument =>
  ({
    uid: 'u-1',
    title: 'Contract',
    type: 'File',
    path: '/default-domain/workspaces/Legal/Contract',
    properties: {},
    ...overrides,
  }) as NuxeoDocument;

describe('DocumentActionsService', () => {
  let service: DocumentActionsService;
  const copy = vi.fn(() => true);
  const fetchBlob = vi.fn(() => of(new Blob(['x'])));

  beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: Clipboard, useValue: { copy } },
        { provide: DocumentDetailService, useValue: { fetchBlob } },
        {
          provide: LocationStrategy,
          useValue: {
            getBaseHref: () => '/',
            prepareExternalUrl: (url: string) => `/app${url}`,
            path: () => '',
            onPopState: () => () => undefined,
          },
        },
      ],
    });
    service = TestBed.inject(DocumentActionsService);
  });

  it('links every document by its id alone, so a move or a rename does not break the link', () => {
    const pdf = doc({
      properties: { 'file:content': { name: 'Contract.pdf', 'mime-type': 'application/pdf' } },
    });
    // Load-bearing: `/doc/u-1` is the old document page, and a folder's path breaks when it moves.
    expect(new URL(service.documentLink(pdf)).pathname).toBe('/app/view/u-1');
    expect(service.documentLink(pdf)).not.toContain('Legal');
    for (const other of [
      doc({}),
      doc({ type: 'Folder', path: '/default-domain/workspaces/Legal', uid: 'f-1' }),
      doc({ type: 'Collection', uid: 'c-1' }),
      doc({ type: 'Favorites', uid: 'fav-1', path: '/default-domain/UserWorkspaces/me/Favorites' }),
      { ...pdf, isVersion: true },
      { ...pdf, isTrashed: true },
    ]) {
      expect(new URL(service.documentLink(other)).pathname).toBe(`/app/view/${other.uid}`);
    }
  });

  it('opens from a link in the viewer only a file it can show, in a folder, not a version or trashed', () => {
    const pdf = doc({
      properties: { 'file:content': { name: 'Contract.pdf', 'mime-type': 'application/pdf' } },
    });
    expect(linkOpensInViewer(pdf)).toBe(true);
    expect(linkOpensInViewer(doc({}))).toBe(false);
    expect(linkOpensInViewer({ ...pdf, isVersion: true })).toBe(false);
    expect(linkOpensInViewer({ ...pdf, isTrashed: true })).toBe(false);
    expect(linkOpensInViewer({ ...pdf, path: '' })).toBe(false);
    expect(linkOpensInViewer(doc({ type: 'Folder' }))).toBe(false);
  });

  it('opens alone in the viewer a file it can show that is in the trash or a version, and nothing else', () => {
    const pdf = doc({
      properties: { 'file:content': { name: 'Contract.pdf', 'mime-type': 'application/pdf' } },
    });
    expect(linkOpensAlone({ ...pdf, isTrashed: true })).toBe(true);
    expect(linkOpensAlone({ ...pdf, isVersion: true })).toBe(true);
    // Neither: the link opens it over its folder instead.
    expect(linkOpensAlone(pdf)).toBe(false);
    // Nothing for the viewer to show, trashed or not.
    expect(linkOpensAlone(doc({ isTrashed: true }))).toBe(false);
    expect(linkOpensAlone(doc({ type: 'Folder', isTrashed: true }))).toBe(false);
  });

  it('keeps an id that is not a plain word to one segment of the address', () => {
    expect(viewLinkUrl('a/b?c')).toBe('/view/a%2Fb%3Fc');
  });

  it('names a page past 1 in a query, which the hash-routed address keeps (NXSAT-936)', () => {
    // Load-bearing: the old link had no page at all.
    expect(viewLinkUrl('u-1', 5)).toBe('/view/u-1?page=5');
    expect(viewLinkUrl('u-1', 1)).toBe('/view/u-1');
    expect(viewLinkUrl('u-1', null)).toBe('/view/u-1');
    expect(viewLinkUrl('u-1')).toBe('/view/u-1');
    const url = new URL(service.documentLink(doc({}), 5));
    expect(url.pathname).toBe('/app/view/u-1');
    expect(url.searchParams.get('page')).toBe('5');
  });

  it('reads a link’s page only as a whole number from 1 (NXSAT-936)', () => {
    expect(linkPage('5')).toBe(5);
    expect(linkPage('12')).toBe(12);
    for (const bad of [null, undefined, '', '0', '-2', '2.5', '05', 'abc', '1e3', ['5'], 5]) {
      expect(linkPage(bad)).toBeNull();
    }
    expect(linkPage('9'.repeat(20))).toBeNull();
  });

  it('puts the link on the clipboard, and says whether it got there', () => {
    expect(service.copyLink(doc({}))).toBe(true);
    expect(copy).toHaveBeenCalledWith(expect.stringMatching(/\/view\/u-1$/));

    copy.mockReturnValueOnce(false);
    expect(service.copyLink(doc({}))).toBe(false);
  });

  it('puts any text on the clipboard, as several links one to a line', () => {
    expect(service.copyText('a\nb')).toBe(true);
    expect(copy).toHaveBeenCalledWith('a\nb');
  });

  it('previews a document on its page', () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);

    service.preview(doc({}));

    expect(navigate).toHaveBeenCalledWith('/doc/u-1');
  });

  it('downloads the file under its own name', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    const names: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      names.push(this.download);
    });

    await firstValueFrom(
      service.download(doc({ properties: { 'file:content': { name: 'contract-final.pdf' } } })),
    );

    expect(fetchBlob).toHaveBeenCalledWith('u-1', { clientReason: 'download' });
    expect(names).toEqual(['contract-final.pdf']);
    click.mockRestore();
  });
});
