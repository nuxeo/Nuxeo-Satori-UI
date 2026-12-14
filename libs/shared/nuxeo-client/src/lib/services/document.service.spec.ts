import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { NuxeoDocument, NuxeoDocumentList } from '../models/document.model';
import { DocumentService } from './document.service';
import { NuxeoApiBase } from './nuxeo-api-base';

const list = (uids: string[]): NuxeoDocumentList =>
  ({
    entries: uids.map((uid) => ({ uid, title: uid }) as NuxeoDocument),
    totalSize: uids.length,
    currentPageSize: uids.length,
    currentPageIndex: 0,
    numberOfPages: 1,
  }) as NuxeoDocumentList;

describe('DocumentService', () => {
  const nxqlSearch = vi.fn();
  let service: DocumentService;

  beforeEach(() => {
    vi.clearAllMocks();
    nxqlSearch.mockReturnValue(of(list([])));
    TestBed.configureTestingModule({
      providers: [{ provide: NuxeoApiBase, useValue: { nxqlSearch } }],
    });
    service = TestBed.inject(DocumentService);
  });

  describe('getRecentlyViewed', () => {
    it('asks for the first page of the user’s documents, without the file schema, by default', async () => {
      await firstValueFrom(service.getRecentlyViewed('jdoe'));

      const [query, pageSize, headers, pageIndex] = nxqlSearch.mock.calls[0];
      expect(query).toContain("dc:creator = 'jdoe'");
      expect(pageSize).toBe(10);
      expect(headers).toEqual({ properties: 'dublincore' });
      expect(pageIndex).toBe(0);
    });

    it('asks for another page, and for each document’s size, when told to', async () => {
      await firstValueFrom(service.getRecentlyViewed('jdoe', 25, { pageIndex: 3, withFile: true }));

      const [, pageSize, headers, pageIndex] = nxqlSearch.mock.calls[0];
      expect(pageSize).toBe(25);
      expect(headers).toEqual({ properties: 'dublincore,file' });
      expect(pageIndex).toBe(3);
    });
  });

  describe('getByIds', () => {
    it('asks for nothing when there are no ids', async () => {
      expect(await firstValueFrom(service.getByIds([]))).toEqual([]);
      expect(nxqlSearch).not.toHaveBeenCalled();
    });

    it('asks for the documents with these ids, with the file schema, and quotes each id', async () => {
      nxqlSearch.mockReturnValue(of(list(['a', 'b'])));

      await firstValueFrom(service.getByIds(['a', "b'c"]));

      const [query, pageSize, headers] = nxqlSearch.mock.calls[0];
      expect(query).toBe("SELECT * FROM Document WHERE ecm:uuid IN ('a', 'b''c')");
      expect(pageSize).toBe(2);
      expect(headers).toEqual({ properties: 'dublincore,file' });
    });

    it('gives them in the order the ids were given, and leaves out one that no longer resolves', async () => {
      // The server answers in its own order, and has no "b".
      nxqlSearch.mockReturnValue(of(list(['c', 'a'])));

      const docs = await firstValueFrom(service.getByIds(['a', 'b', 'c']));

      expect(docs.map((doc) => doc.uid)).toEqual(['a', 'c']);
    });
  });
});
