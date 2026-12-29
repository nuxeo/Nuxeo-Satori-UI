import type {
  NxsColumnFilterDefinition,
  NxsColumnFilterOption,
  NxsColumnFilterValue,
  NxsDateRangeFilterValue,
} from '@nuxeo/satori-platform/components';
import { PACKAGED_BROWSE_COLUMNS, descriptorLabel } from '@nuxeo/satori-platform/extensions';
import {
  formatHierarchicalL10nLabel,
  type BrowseFlag,
  type BrowseFolderFilters,
  type BrowseService,
  type BrowseSizeBand,
  type DirectoryService,
  type NuxeoUser,
  type UserService,
} from '@nuxeo/satori-platform/nuxeo-client';
import { map, of, type Observable } from 'rxjs';

/**
 * The columns a collection's member list offers: the ones every document list shares (the packaged
 * descriptors), in their order. Name is always shown.
 */
const MEMBER_COLUMN_DESCRIPTORS = [...PACKAGED_BROWSE_COLUMNS].sort(
  (a, b) => (a.order ?? 0) - (b.order ?? 0),
);

/** Every column key the list can show, in order. */
export const MEMBER_COLUMN_KEYS: readonly string[] = MEMBER_COLUMN_DESCRIPTORS.map(
  (column) => column.field,
);

/** The columns shown until the user chooses: those the descriptors do not hide. */
export const DEFAULT_MEMBER_COLUMN_KEYS: readonly string[] = MEMBER_COLUMN_DESCRIPTORS.filter(
  (column) => !column.hiddenByDefault,
).map((column) => column.field);

/** Name is the row's identity: the picker offers it, ticked and locked. */
export const REQUIRED_MEMBER_COLUMN_KEYS: readonly string[] = ['title'];

/** Each column's name in the active language. */
export function memberColumnLabels(
  translate: (key: string) => string,
): ReadonlyMap<string, string> {
  return new Map(
    MEMBER_COLUMN_DESCRIPTORS.map((column) => [column.field, descriptorLabel(column, translate)]),
  );
}

/**
 * The filters each column's header offers, as in Browse: a text filter and a Type button on the
 * name (until the Type column is shown, when the filter moves onto that column), dates on Created
 * and Modified, checkbox lists elsewhere. Version has none; the design has none for it.
 *
 * `label` names a column, `text` a string of this page.
 */
export function memberFilterDefinitions(
  label: (field: string) => string,
  text: (key: string) => string,
  typeColumnShown: boolean,
): Readonly<Record<string, readonly NxsColumnFilterDefinition[]>> {
  const list = (key: string, title: string, searchable = false): NxsColumnFilterDefinition => ({
    key,
    kind: 'options',
    title,
    searchable,
  });
  return {
    title: [
      {
        key: 'title',
        kind: 'text',
        title: label('title'),
        fieldLabel: text('filter-name-field'),
      },
      ...(typeColumnShown
        ? []
        : [
            {
              key: 'type',
              kind: 'options' as const,
              title: label('type'),
              buttonLabel: label('type'),
            },
          ]),
    ],
    type: [list('type', label('type'))],
    modified: [{ key: 'modified', kind: 'date-range', title: label('modified') }],
    created: [{ key: 'created', kind: 'date-range', title: label('created') }],
    author: [list('author', text('filter-author-title'), true)],
    lastContributor: [list('contributor', label('lastContributor'), true)],
    size: [list('size', text('filter-size-title'))],
    state: [list('state', label('state'))],
    nature: [list('nature', label('nature'), true)],
    coverage: [list('coverage', label('coverage'), true)],
    subjects: [list('subjects', label('subjects'), true)],
    flags: [list('flags', label('flags'))],
  };
}

function strings(value: NxsColumnFilterValue | undefined): readonly string[] {
  return Array.isArray(value) ? (value as readonly string[]) : [];
}

function range(value: NxsColumnFilterValue | undefined): NxsDateRangeFilterValue | null {
  return value !== undefined && typeof value === 'object' && !Array.isArray(value)
    ? (value as NxsDateRangeFilterValue)
    : null;
}

/** A filter's ISO day (`2026-12-28`) as the local-midnight `Date` the query's date filters take. */
function day(iso: string | null | undefined): Date | null {
  const match = iso ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso) : null;
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
}

/** The column filters as the server takes them. */
export function memberFiltersOf(
  values: Readonly<Record<string, NxsColumnFilterValue>>,
): BrowseFolderFilters {
  const title = values['title'];
  const modified = range(values['modified']);
  const created = range(values['created']);
  return {
    text: typeof title === 'string' ? title : '',
    types: strings(values['type']),
    modifiedFrom: day(modified?.from),
    modifiedTo: day(modified?.to),
    createdFrom: day(created?.from),
    createdTo: day(created?.to),
    authors: strings(values['author']),
    contributors: strings(values['contributor']),
    states: strings(values['state']),
    natures: strings(values['nature']),
    coverages: strings(values['coverage']),
    subjects: strings(values['subjects']),
    sizes: strings(values['size']) as readonly BrowseSizeBand[],
    flags: strings(values['flags']) as readonly BrowseFlag[],
  };
}

/** The label a user is offered by: their name, or their id when they have none. */
function userLabel(user: NuxeoUser): string {
  const name = [user.properties?.firstName, user.properties?.lastName]
    .filter((part) => !!part)
    .join(' ')
    .trim();
  return name || user.id;
}

/** What a checkbox-list filter offers, and where it reads it from. */
export interface MemberFilterSources {
  readonly browse: BrowseService;
  readonly users: UserService;
  readonly directory: DirectoryService;
  /** The collection's path: its members' types and contributors are read from it. */
  readonly collectionPath: string;
  readonly lang: string;
  /** A string of this page, by its short key. */
  readonly text: (key: string) => string;
  /** A string of the shared document list (a state's or a flag's wording). */
  readonly listText: (key: string) => string;
}

/**
 * The options of one checkbox-list filter, by the filter's key. Called when its box opens, so a
 * filter nobody opens costs nothing. An unknown key offers nothing.
 */
export function loadMemberFilterOptions(
  key: string,
  sources: MemberFilterSources,
): Observable<readonly NxsColumnFilterOption[]> {
  const { text, listText } = sources;
  switch (key) {
    case 'type':
      return sources.browse
        .getBrowseFolderTypes(sources.collectionPath)
        .pipe(map((types) => types.map((type) => ({ value: type, label: type }))));
    case 'author':
      return sources.users
        .searchUsersPaged('', 100)
        .pipe(
          map((list) =>
            (list.entries ?? []).map((user) => ({ value: user.id, label: userLabel(user) })),
          ),
        );
    case 'contributor':
      return sources.browse
        .getBrowseFolderContributors(sources.collectionPath)
        .pipe(map((ids) => ids.map((id) => ({ value: id, label: id }))));
    case 'state':
      return of(
        ['project', 'approved', 'obsolete', 'deleted'].map((value) => ({
          value,
          label: listText(`state-${value}`),
        })),
      );
    case 'size':
      return of(
        (['small', 'medium', 'large', 'huge'] as const).map((value) => ({
          value,
          label: text(`size-${value}`),
        })),
      );
    case 'flags':
      return of(
        (['locked', 'favorite'] as const).map((value) => ({
          value,
          label: listText(`flag-${value}`),
        })),
      );
    case 'nature':
      return sources.directory.getEntries('nature', sources.lang).pipe(
        map((entries) =>
          entries.map((entry) => ({
            value: entry.id,
            label: entry.displayLabel || entry.label || entry.id,
          })),
        ),
      );
    case 'coverage':
    case 'subjects':
      return sources.directory
        .getAllL10nEntries(key === 'coverage' ? 'l10ncoverage' : 'l10nsubjects')
        .pipe(
          map((entries) =>
            entries
              .map((entry) => {
                const parent = entry.properties.parent;
                const value = parent ? `${parent}/${entry.id}` : entry.id;
                return { value, label: formatHierarchicalL10nLabel(value, entries) };
              })
              .sort((a, b) => a.label.localeCompare(b.label)),
          ),
        );
    default:
      return of([]);
  }
}
