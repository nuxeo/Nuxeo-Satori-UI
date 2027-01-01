import { Clipboard } from '@angular/cdk/clipboard';
import { LocationStrategy } from '@angular/common';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { firstValueFrom, of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DocumentDetailService, type NuxeoDocument } from '@nuxeo/satori-platform/nuxeo-client';

import { DocumentActionsService } from './document-actions.service';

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

  it('links a document without a file to its page, a folder to Browse and a collection to Collections', () => {
    expect(service.documentLink(doc({}))).toMatch(/\/app\/doc\/u-1$/);
    expect(
      service.documentLink(doc({ type: 'Folder', path: '/default-domain/workspaces/Legal' })),
    ).toMatch(/\/app\/browse\/default-domain\/workspaces\/Legal$/);
    expect(service.documentLink(doc({ type: 'Collection', uid: 'c-1' }))).toMatch(
      /\/app\/collections\/c-1$/,
    );
  });

  describe('a file the viewer can show', () => {
    const pdf = (overrides: Partial<NuxeoDocument> = {}): NuxeoDocument =>
      doc({
        properties: { 'file:content': { name: 'Contract.pdf', 'mime-type': 'application/pdf' } },
        ...overrides,
      });

    it('links it to the viewer over its folder in Browse, where a click on it opens it', () => {
      const url = new URL(service.documentLink(pdf()));
      // Load-bearing: `/doc/u-1` is the old document page.
      expect(url.pathname).toBe('/app/browse/default-domain/workspaces/Legal');
      expect(url.searchParams.get('preview')).toBe('u-1');
    });

    it('keeps the document page for a version or a trashed file, which no folder lists', () => {
      expect(service.documentLink(pdf({ isVersion: true }))).toMatch(/\/app\/doc\/u-1$/);
      expect(service.documentLink(pdf({ isTrashed: true }))).toMatch(/\/app\/doc\/u-1$/);
    });

    it('keeps its folder’s name readable and its own name out of the address', () => {
      const url = new URL(
        service.documentLink(pdf({ path: '/default-domain/workspaces/Legal & Tax/Contract' })),
      );
      expect(decodeURIComponent(url.pathname)).toBe(
        '/app/browse/default-domain/workspaces/Legal & Tax',
      );
    });
  });

  it('links a Favorites document to Browse, as every list opens it', () => {
    expect(
      service.documentLink(
        doc({ type: 'Favorites', path: '/default-domain/UserWorkspaces/me/Favorites' }),
      ),
    ).toMatch(/\/app\/browse\/default-domain\/UserWorkspaces\/me\/Favorites$/);
  });

  it('puts the link on the clipboard, and says whether it got there', () => {
    expect(service.copyLink(doc({}))).toBe(true);
    expect(copy).toHaveBeenCalledWith(expect.stringMatching(/\/doc\/u-1$/));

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
