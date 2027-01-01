import type { Provider } from '@angular/core';
import { applicationConfig, type Meta, type StoryObj } from '@storybook/angular';
import { of, throwError, type Observable } from 'rxjs';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';

import { BrowseService, type NuxeoDocument } from '@nuxeo/satori-platform/nuxeo-client';

import { NxsDocumentTreeComponent } from './document-tree.component';

function folder(uid: string, path: string, title: string, type = 'Folder'): NuxeoDocument {
  return {
    uid,
    title,
    type,
    path,
    lastModified: '',
    properties: {},
    facets: ['Folderish'],
  } as NuxeoDocument;
}

const ROOT = {
  uid: 'root',
  title: 'Root',
  type: 'Root',
  path: '/',
  lastModified: '',
  properties: {},
} as NuxeoDocument;
const DOMAINS = [
  folder('domain', '/default-domain', 'Domain', 'Domain'),
  folder('archive-domain', '/archive-domain', 'Archive domain', 'Domain'),
];
const CHILDREN: Record<string, NuxeoDocument[]> = {
  domain: [
    folder('workspaces', '/default-domain/workspaces', 'Workspaces', 'WorkspaceRoot'),
    folder('sections', '/default-domain/sections', 'Sections', 'SectionRoot'),
  ],
  workspaces: [
    folder('claims', '/default-domain/workspaces/claims', 'Claims', 'Workspace'),
    folder('legal', '/default-domain/workspaces/legal', 'Legal', 'Workspace'),
  ],
  claims: [folder('2026', '/default-domain/workspaces/claims/2026', '2026')],
};
const HOLD_FOLDERS = new Set(['domain', 'workspaces', 'claims']);

/** A repository answered from memory; `fail` names a folder whose folders fail with that status. */
function repository(fail?: { uid: string; status: number }, rootStatus?: number): Provider {
  return {
    provide: BrowseService,
    useValue: {
      getNavTreeBootstrap: (): Observable<unknown> =>
        rootStatus
          ? throwError(() => ({ status: rootStatus }))
          : of({ root: ROOT, entries: DOMAINS }),
      getNavTreeChildren: (doc: NuxeoDocument): Observable<unknown> =>
        fail?.uid === doc.uid
          ? throwError(() => ({ status: fail.status }))
          : of({ entries: CHILDREN[doc.uid] ?? [] }),
      getFolderIdsWithSubfolders: (uids: readonly string[]) =>
        of(new Set(uids.filter((uid) => HOLD_FOLDERS.has(uid)))),
    },
  };
}

/**
 * The repository's folders, expanded down to the folder on screen, which is marked as the current
 * page. These stories answer from memory instead of Nuxeo; choosing a folder only records it.
 */
const meta: Meta<NxsDocumentTreeComponent> = {
  title: 'Navigation/Document tree',
  component: NxsDocumentTreeComponent,
  tags: ['autodocs'],
  decorators: [applicationConfig({ providers: [repository()] })],
  parameters: { layout: 'padded' },
  args: { label: 'Folders', currentPath: '/', navigate: fn() },
  argTypes: {
    label: {
      control: 'text',
      description: 'The tree’s accessible name, already translated. Required.',
    },
    mode: {
      control: 'inline-radio',
      options: ['drill', 'expand'],
      description:
        '`drill` is the nav drawer’s tree, one folder at a time. `expand` is the page tree of the design, whole from the root.',
    },
    rootLabel: { control: 'text', description: 'The root row’s name, already translated.' },
    showIcons: { control: 'boolean', description: 'A folder icon before each name.' },
    indent: { control: 'number', description: 'The indent of each level, in pixels.' },
    currentPath: {
      control: 'select',
      options: [
        '/',
        '/default-domain',
        '/default-domain/workspaces',
        '/default-domain/workspaces/claims',
      ],
      description: 'The folder on screen: the tree expands to it and marks it.',
    },
    navigate: { control: false, description: 'The folder chosen. The root arrives with path "/".' },
  },
  render: (args) => ({
    props: args,
    template: `<div style="width: 300px"><nxs-document-tree [label]="label" [mode]="mode ?? 'drill'" [rootLabel]="rootLabel ?? null" [showIcons]="showIcons ?? false" [indent]="indent ?? 16" [currentPath]="currentPath" (navigate)="navigate($event)" /></div>`,
  }),
};

export default meta;

type Story = StoryObj<NxsDocumentTreeComponent>;

/** At the repository root: the root and its domains, the root marked. */
export const AtTheRoot: Story = {};

export const KeyboardExpansion: Story = {
  args: { currentPath: '/default-domain/workspaces/claims' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const current = await canvas.findByRole('treeitem', { current: 'page' });
    current.focus();
    await expect(current).toHaveAttribute('aria-expanded', 'true');
    await userEvent.keyboard('{ArrowLeft}');
    await waitFor(() => expect(current).toHaveAttribute('aria-expanded', 'false'));
    await expect(current).toHaveFocus();
    await userEvent.keyboard('{ArrowRight}');
    await waitFor(() => expect(current).toHaveAttribute('aria-expanded', 'true'));
    await userEvent.keyboard('{ArrowRight}');
    const child = canvas.getByText('2026').closest('[role="treeitem"]');
    await waitFor(() => expect(child).toHaveFocus());
    await userEvent.keyboard('{ArrowLeft}');
    await waitFor(() => expect(current).toHaveFocus());
    await userEvent.keyboard('{End}');
    const rows = canvas.getAllByRole('treeitem');
    await waitFor(() => expect(rows[rows.length - 1]).toHaveFocus());
    await userEvent.keyboard('{Home}');
    await waitFor(() => expect(rows[0]).toHaveFocus());
  },
};

/**
 * The page tree of the design's Browse (`mode="expand"`): the whole tree from the root, open down to
 * the folder on screen with its siblings kept, a folder icon on each row, 24px per level. A click on
 * a folder opens it and expands its next level; a second click on the open folder folds it.
 */
export const PageTree: Story = {
  args: {
    mode: 'expand',
    rootLabel: 'Repository',
    showIcons: true,
    indent: 24,
    currentPath: '/default-domain/workspaces/claims',
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const current = await canvas.findByRole('treeitem', { current: 'page' });
    await expect(canvas.getByText('Repository')).toBeInTheDocument();
    // The siblings stay in view, which the drawer's tree hides.
    await expect(canvas.getByText('Legal')).toBeInTheDocument();
    await expect(canvas.getByText('Sections')).toBeInTheDocument();
    await expect(current).toHaveAttribute('aria-expanded', 'true');
    const row = current.querySelector(':scope > .nxs-document-tree__row') as HTMLElement;
    await userEvent.click(row);
    await waitFor(() => expect(current).toHaveAttribute('aria-expanded', 'false'));
  },
};

/** Inside a domain: a back row for each ancestor, then Claims alone, marked as the current page. */
export const InsideADomain: Story = {
  args: { currentPath: '/default-domain/workspaces/claims' },
};

/** From the keyboard: Down to Legal, Enter opens it. */
export const FromTheKeyboard: Story = {
  args: { currentPath: '/default-domain/workspaces' },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const current = await canvas.findByRole('treeitem', { current: 'page' });
    current.focus();
    await userEvent.keyboard('{ArrowDown}{ArrowDown}');
    const legal = canvas.getByText('Legal').closest('[role="treeitem"]');
    await waitFor(() => expect(legal).toHaveFocus());
    await userEvent.keyboard('{Enter}');
    await expect(args.navigate).toHaveBeenCalledWith(
      expect.objectContaining({ path: '/default-domain/workspaces/legal' }),
    );
  },
};

/** A folder whose folders the server failed to list: a row says so, and activating it retries. */
export const AFolderThatFailed: Story = {
  args: { currentPath: '/default-domain/workspaces' },
  decorators: [applicationConfig({ providers: [repository({ uid: 'workspaces', status: 500 })] })],
};

/** The tree itself refused: it says the user has no access, and offers no Retry. */
export const TreeRefused: Story = {
  decorators: [applicationConfig({ providers: [repository(undefined, 403)] })],
};
