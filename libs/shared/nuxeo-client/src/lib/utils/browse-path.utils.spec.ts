import type { NuxeoDocument } from '../models/document.model';
import {
  browseTreeContextPath,
  cumulativeNuxeoPathPrefixes,
  decodeNuxeoPathSegment,
  documentLocation,
  expandableNuxeoPathPrefixes,
  normalizeNuxeoPath,
  nuxeoBreadcrumbTitles,
  nuxeoPathsEqual,
  nuxeoPathsEqualFlexible,
  parentNuxeoFolderPath,
  parseBrowseNuxeoPathFromRouterUrl,
  toBrowseRouterUrl,
  topLevelNuxeoFolderPath,
  isUserWorkspacePath,
  userWorkspaceOwnerFromPath,
  userWorkspaceRootFromPath,
  shouldShowUserWorkspaceBreadcrumbs,
  userWorkspaceBrowseRouterUrl,
  postTrashBrowseRouterUrl,
  documentNavigationUrl,
  isCollectionDocument,
} from './browse-path.utils';

describe('browse-path.utils', () => {
  describe('decodeNuxeoPathSegment', () => {
    it('decodes percent-encoded segments', () => {
      expect(decodeNuxeoPathSegment('Domain%201')).toBe('Domain 1');
    });

    it('returns the raw segment when decoding fails', () => {
      expect(decodeNuxeoPathSegment('100% done')).toBe('100% done');
    });
  });

  describe('parseBrowseNuxeoPathFromRouterUrl', () => {
    it('returns / for bare browse route', () => {
      expect(parseBrowseNuxeoPathFromRouterUrl('/#/browse')).toBe('/');
      expect(parseBrowseNuxeoPathFromRouterUrl('/browse/')).toBe('/');
    });

    it('extracts nested folder path from hash route', () => {
      expect(parseBrowseNuxeoPathFromRouterUrl('/#/browse/default-domain/workspaces')).toBe(
        '/default-domain/workspaces',
      );
    });

    it('decodes percent-encoded path segments', () => {
      expect(parseBrowseNuxeoPathFromRouterUrl('/#/browse/Domain%201/workspaces')).toBe(
        '/Domain 1/workspaces',
      );
    });
  });

  describe('parentNuxeoFolderPath', () => {
    it('returns parent folder for a file path', () => {
      expect(parentNuxeoFolderPath('/default-domain/workspaces/demo/report.pdf')).toBe(
        '/default-domain/workspaces/demo',
      );
    });
  });

  describe('browseTreeContextPath', () => {
    it('uses document path for folderish containers', () => {
      const workspace = {
        uid: 'ws-1',
        path: '/default-domain/workspaces/demo',
        type: 'Workspace',
        title: 'Demo',
      } as NuxeoDocument;
      expect(browseTreeContextPath(workspace)).toBe('/default-domain/workspaces/demo');
    });

    it('uses parent folder for leaf documents', () => {
      const file = {
        uid: 'file-1',
        path: '/default-domain/workspaces/demo/report.pdf',
        type: 'File',
        title: 'Report',
      } as NuxeoDocument;
      expect(browseTreeContextPath(file)).toBe('/default-domain/workspaces/demo');
    });
  });

  describe('cumulativeNuxeoPathPrefixes', () => {
    it('builds cumulative prefixes for nested paths', () => {
      expect(cumulativeNuxeoPathPrefixes('/default-domain/workspaces/demo')).toEqual([
        '/default-domain',
        '/default-domain/workspaces',
        '/default-domain/workspaces/demo',
      ]);
    });
  });

  describe('cumulativeNuxeoPathPrefixes', () => {
    it('includes the active folder so tree children are visible', () => {
      expect(cumulativeNuxeoPathPrefixes('/domain-5/workspaces')).toEqual([
        '/domain-5',
        '/domain-5/workspaces',
      ]);
    });
  });

  describe('expandableNuxeoPathPrefixes', () => {
    it('excludes the active folder segment', () => {
      expect(expandableNuxeoPathPrefixes('/default-domain/workspaces')).toEqual([
        '/default-domain',
      ]);
    });
  });

  describe('normalizeNuxeoPath', () => {
    it('normalizes trailing slashes', () => {
      expect(normalizeNuxeoPath('/default-domain/')).toBe('/default-domain');
    });
  });

  describe('nuxeoPathsEqualFlexible', () => {
    it('treats spaced and hyphenated domain segments as equal', () => {
      expect(nuxeoPathsEqualFlexible('/Domain 1/workspaces', '/domain-1/workspaces')).toBe(true);
    });

    it('does not throw when a segment contains a literal percent sign', () => {
      expect(() => nuxeoPathsEqualFlexible('/100% done', '/100% done')).not.toThrow();
      expect(nuxeoPathsEqualFlexible('/100% done', '/100% done')).toBe(true);
    });
  });

  describe('nuxeoPathsEqual', () => {
    it('matches paths regardless of segment casing', () => {
      expect(nuxeoPathsEqual('/domain-1/workspaces', '/Domain-1/Workspaces')).toBe(true);
    });
  });

  describe('topLevelNuxeoFolderPath', () => {
    it('returns the first segment for nested paths', () => {
      expect(topLevelNuxeoFolderPath('/Domain-5/workspaces')).toBe('/Domain-5');
    });

    it('returns null at repository root', () => {
      expect(topLevelNuxeoFolderPath('/')).toBeNull();
    });
  });

  describe('toBrowseRouterUrl', () => {
    it('encodes browse routes from repository paths', () => {
      expect(toBrowseRouterUrl('/domain-1/workspaces')).toBe('/browse/domain-1/workspaces');
      expect(toBrowseRouterUrl('/')).toBe('/browse');
    });
  });

  describe('user workspace path helpers', () => {
    const workspacePath = '/default-domain/UserWorkspaces/jdoe/Collections/demo';

    it('detects user workspace paths', () => {
      expect(isUserWorkspacePath(workspacePath)).toBe(true);
      expect(isUserWorkspacePath('/default-domain/workspaces/demo')).toBe(false);
    });

    it('extracts workspace owner and root', () => {
      expect(userWorkspaceOwnerFromPath(workspacePath)).toBe('jdoe');
      expect(userWorkspaceRootFromPath(workspacePath)).toBe('/default-domain/UserWorkspaces/jdoe');
    });

    it('shouldShowUserWorkspaceBreadcrumbs hides other users for non-admins', () => {
      expect(shouldShowUserWorkspaceBreadcrumbs(workspacePath, 'jdoe', false)).toBe(true);
      expect(shouldShowUserWorkspaceBreadcrumbs(workspacePath, 'alice', false)).toBe(false);
      expect(shouldShowUserWorkspaceBreadcrumbs(workspacePath, 'alice', true)).toBe(true);
      expect(
        shouldShowUserWorkspaceBreadcrumbs('/default-domain/workspaces/demo', 'alice', false),
      ).toBe(true);
    });

    it('postTrashBrowseRouterUrl returns parent folder for personal collections', () => {
      expect(postTrashBrowseRouterUrl(workspacePath)).toBe(
        '/browse/default-domain/UserWorkspaces/jdoe/Collections',
      );
      expect(userWorkspaceBrowseRouterUrl(workspacePath)).toBe(
        '/browse/default-domain/UserWorkspaces/jdoe',
      );
    });

    it('postTrashBrowseRouterUrl uses parent when deleting directly under workspace', () => {
      expect(postTrashBrowseRouterUrl('/default-domain/UserWorkspaces/jdoe/my-folder')).toBe(
        '/browse/default-domain/UserWorkspaces/jdoe',
      );
    });

    it('documentNavigationUrl routes Collection to collection view', () => {
      expect(
        documentNavigationUrl({
          uid: 'col-1',
          type: 'Collection',
          path: '/default-domain/UserWorkspaces/jdoe/Collections/demo',
        }),
      ).toBe('/collections/col-1');
    });

    it('documentNavigationUrl uses docTypeHint when create response omits type', () => {
      expect(
        documentNavigationUrl(
          {
            uid: 'col-2',
            type: '',
            path: '/default-domain/UserWorkspaces/jdoe/Collections/demo-2',
          },
          'Collection',
        ),
      ).toBe('/collections/col-2');
    });

    it('documentNavigationUrl routes by Collection facet', () => {
      expect(
        documentNavigationUrl({
          uid: 'col-3',
          type: 'Document',
          facets: ['Collection', 'Folderish'],
          path: '/default-domain/UserWorkspaces/jdoe/Collections/demo-3',
        }),
      ).toBe('/collections/col-3');
    });

    it('isCollectionDocument detects type, facet, and hint', () => {
      expect(isCollectionDocument({ type: 'Collection' })).toBe(true);
      expect(isCollectionDocument({ type: 'File', facets: ['Collection'] })).toBe(true);
      expect(isCollectionDocument({ type: 'File' }, 'Collection')).toBe(true);
      expect(isCollectionDocument({ type: 'File' })).toBe(false);
    });
  });

  describe('documentLocation', () => {
    it('names each folder above the document by its path segment, root left out', () => {
      expect(documentLocation({ path: '/default-domain/workspaces/My%20Claims/a.pdf' })).toEqual([
        'default-domain',
        'workspaces',
        'My Claims',
      ]);
    });

    it('prefers the breadcrumb title of an ancestor and keeps the segment for the rest', () => {
      const ancestor = (path: string, title: string): NuxeoDocument => ({
        uid: path,
        title,
        type: 'Folder',
        path,
        lastModified: '2026-01-01T00:00:00.000Z',
        properties: {},
      });
      expect(
        documentLocation({
          path: '/default-domain/workspaces/claims/a.pdf',
          contextParameters: {
            breadcrumb: { entries: [ancestor('/default-domain/workspaces/claims', 'Claims 2026')] },
          },
        }),
      ).toEqual(['default-domain', 'workspaces', 'Claims 2026']);
    });

    it('is empty for a document with no path or at the root', () => {
      expect(documentLocation(null)).toEqual([]);
      expect(documentLocation({ path: '/a.pdf' })).toEqual([]);
    });
  });

  describe('nuxeoBreadcrumbTitles', () => {
    /** The enricher's own shape: one document entity per ancestor, root-most first. */
    const entry = (path: string, title: string, type = 'Folder'): NuxeoDocument => ({
      uid: path,
      title,
      type,
      path,
      lastModified: '2026-01-01T00:00:00.000Z',
      properties: {},
    });

    it('keys each entry title by its normalized path', () => {
      const titles = nuxeoBreadcrumbTitles({
        contextParameters: {
          breadcrumb: {
            entries: [
              entry('/default-domain', 'Domain', 'Domain'),
              entry('/default-domain/workspaces/', 'Workspaces', 'WorkspaceRoot'),
            ],
          },
        },
      });

      expect([...titles]).toEqual([
        ['/default-domain', 'Domain'],
        ['/default-domain/workspaces', 'Workspaces'],
      ]);
    });

    it('never returns the repository root, so its label stays the caller’s translated one', () => {
      const titles = nuxeoBreadcrumbTitles({
        contextParameters: {
          breadcrumb: {
            entries: [
              entry('/', 'Repository', 'Root'),
              entry('/default-domain', 'Domain', 'Domain'),
            ],
          },
        },
      });

      expect(titles.has('/')).toBe(false);
      expect(titles.get('/default-domain')).toBe('Domain');
    });

    it('omits an entry with a blank title, leaving the caller its own fallback', () => {
      const titles = nuxeoBreadcrumbTitles({
        contextParameters: {
          breadcrumb: { entries: [entry('/default-domain', '   ')] },
        },
      });

      expect(titles.has('/default-domain')).toBe(false);
    });

    it('is empty when the enricher was not requested or answered nothing', () => {
      expect(nuxeoBreadcrumbTitles(null).size).toBe(0);
      expect(nuxeoBreadcrumbTitles({ contextParameters: {} }).size).toBe(0);
      expect(
        nuxeoBreadcrumbTitles({ contextParameters: { breadcrumb: { entries: [] } } }).size,
      ).toBe(0);
    });
  });
});
