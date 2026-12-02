import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';

import { formatFiles, workspaceRoot, type Tree } from '@nx/devkit';

import { NUXEO_SCHEMAS, TYPE } from '../app-layout/generator';
import {
  addLabels,
  attribute,
  checkCommand,
  contributeApp,
  generatorCommand,
  generatorHost,
  humanize,
  isRecord,
  listOption,
  markupOnly,
  modelExportCommand,
  parseJson,
  readAppPackage,
  writeJson,
  XPATH,
  type AppPackage,
} from '../app-package/package-files';

export interface AppModelSchema {
  package: string;
  type: string;
  properties?: string | string[];
  schema?: string;
  prefix?: string;
  pageProvider?: string;
  where?: string;
  sort?: string;
  pageSize?: number;
  aggregates?: string | string[];
  buckets?: number;
  attachments?: boolean;
  facets?: string | string[];
  model?: string;
  schemaless?: boolean;
  folder?: boolean;
  subtypes?: string | string[];
  force?: boolean;
}

/**
 * Nuxeo's own document types, which a stand-in must not take the name of: contributed again, the
 * stand-in would replace the platform's on the server it is installed on.
 */
const NUXEO_TYPES = new Set([
  'Annotation',
  'Audio',
  'Collection',
  'Collections',
  'Comment',
  'DefaultSearch',
  'Document',
  'Domain',
  'Favorites',
  'File',
  'Folder',
  'Note',
  'OrderedFolder',
  'Picture',
  'Root',
  'Section',
  'SectionRoot',
  'TemplateRoot',
  'UserWorkspacesRoot',
  'Video',
  'Workspace',
  'WorkspaceRoot',
]);

/**
 * Schemas the platform's own types carry besides `NUXEO_SCHEMAS`, which a stand-in of the same
 * name would replace: a picture's, a note's, a task's, a collection's and the like.
 */
const PLATFORM_SCHEMAS = new Set([
  'audio',
  'collection',
  'collectionMember',
  'comment',
  'dublincore',
  'image_metadata',
  'note',
  'picture',
  'publishing',
  'task',
  'thumbnail',
  'video',
  'webcontainer',
]);

/** Prefixes Nuxeo's own schemas, or its system properties, write their properties with. */
const NUXEO_PREFIXES = new Set([
  'collection',
  'collectionMember',
  'comment',
  'common',
  'dc',
  'ecm',
  'file',
  'files',
  'note',
  'nt',
  'nxtag',
  'picture',
  'relatedtext',
  'thumb',
  'uid',
]);

/**
 * Whether `where` is one condition: its parentheses balanced outside its literals, quoted either
 * way with a backslash escaping, and none closed before it is opened. `x) OR (y` would break out
 * of the `AND (...)` it is written into, and with it the page provider's own conditions on
 * versions, proxies and the trash.
 */
function isOneCondition(where: string): boolean {
  let depth = 0;
  let quote = '';
  for (let i = 0; i < where.length; i++) {
    const c = where[i];
    if (quote !== '') {
      if (c === '\\') i++;
      else if (c === quote) quote = '';
      continue;
    }
    if (c === "'" || c === '"') quote = c;
    else if (c === '(') depth++;
    else if (c === ')' && --depth < 0) return false;
  }
  return depth === 0 && quote === '';
}

/** A schema's name, and the prefix its properties are written with. */
const SCHEMA = /^[a-z][a-z0-9_]{0,63}$/;
const PREFIX = /^[a-z][a-z0-9]{0,31}$/;
/** A property's name in a schema. */
const PROPERTY = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
/** A value an enumerated string may take: written in the schema and in the pages that test it. */
const VALUE = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,63}$/;
/** A page provider's name, as a queue names it. */
const PAGE_PROVIDER = /^[A-Za-z][A-Za-z0-9_.-]{0,127}$/;
/** The simple types a stand-in property may have, and a list of each but `boolean`. */
const SIMPLE = ['string', 'long', 'double', 'boolean', 'date'];
/**
 * A checklist's entries, as layout version 2's checklist card reads them (layout-v2.md, section
 * 7, and `CHECKLIST_SUBFIELDS` in libs/shared/app-definition): one entry per item done or under
 * way, its id, whether it is done, who did it and the day.
 */
const CHECKLIST = { item: 'string', done: 'boolean', doneBy: 'string', doneOn: 'date' } as const;
/** A facet's name, as a doctype names one. */
const FACET = /^[A-Za-z][A-Za-z0-9_-]{0,127}$/;
/**
 * Nuxeo's own facets that bring no schema, which a stand-in type may declare without a content
 * model describing them. `Versionable` keeps versions, and is given the `uid` schema too, whose
 * major and minor numbers a version's label is made of, as Nuxeo's `File` has them both.
 */
const PLATFORM_FACETS = new Set([
  'Commentable',
  'HiddenInNavigation',
  'NotFulltextIndexable',
  'Orderable',
  'Publishable',
  'Versionable',
]);
/** Nuxeo's `uid` schema, as the export describes it: no prefix, its properties named `uid:`. */
const UID = {
  name: 'uid',
  fields: { uid: 'string', major_version: 'long', minor_version: 'long' },
};
/** The property types a terms aggregate groups by value: not a date or a double, which range. */
const BUCKETED = /^(?:string|long|integer|boolean)(?:\[\])?$/;
/** An aggregate's id, which a facet sends back as a parameter's name. */
const AGGREGATE = /^[A-Za-z][A-Za-z0-9_]{0,127}$/;
/** The class the platform's `default_search` is replaced with: it reads the search index. */
const SEARCH_PAGE_PROVIDER = 'org.nuxeo.ecm.platform.query.nxql.SearchServicePageProvider';

interface Property {
  readonly name: string;
  /** One of `SIMPLE`, `checklist`, `document`, or `complex`, a value of subfields. */
  readonly type: string;
  /** A list of the type: a `complex` one is a list of values, each of its subfields. */
  readonly list: boolean;
  readonly values: readonly string[];
  /** A `complex` property's subfields, in the order written. */
  readonly fields?: readonly Property[];
}

/**
 * `--properties`, one property each: split at its commas outside braces, so that a complex
 * property's subfields, `parties:complex[]{name,role}`, stay in it. A list is one property per
 * item, as `listOption` reads one.
 */
function propertyList(value: string | readonly string[] | undefined): string[] {
  if (typeof value !== 'string') return listOption(value);
  const items: string[] = [];
  let depth = 0;
  let start = 0;
  for (let at = 0; at < value.length && depth >= 0; at++) {
    const c = value[at];
    if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === ',' && depth === 0) {
      items.push(value.slice(start, at));
      start = at + 1;
    }
  }
  if (depth !== 0) {
    throw new Error(
      `--properties: "${value}" opens or closes a brace it does not match: a complex property's subfields are written in one pair, such as parties:complex[]{name,role}.`,
    );
  }
  items.push(value.slice(start));
  return items.map((item) => item.trim()).filter((item) => item !== '');
}

/**
 * A complex property, `name:complex{sub,...}` or `name:complex[]{sub,...}`, a value or a list of
 * values of subfields, each written as a property is, but simple: `street`, `share:double`,
 * `role=Buyer|Seller`. `null` for a property written with no braces.
 */
function parseComplex(text: string): Property | null {
  if (!/[{}]/.test(text)) return null;
  const braced = /^([^{}]*)\{([^{}]*)\}$/.exec(text.trim());
  const head = braced === null ? null : /^([^:=]+):\s*complex\s*(\[\])?$/.exec(braced[1].trim());
  const name = head?.[1].trim() ?? '';
  if (braced === null || head === null || !PROPERTY.test(name)) {
    throw new Error(
      `--properties: "${text}" has subfields, and only a complex property does, its subfields in one pair of braces: <name>:complex{<subfield>,...}, such as address:complex{street,city}, or <name>:complex[]{<subfield>,...} for a list.`,
    );
  }
  const fields = listOption(braced[2]).map((each) => parseProperty(each, name));
  if (fields.length === 0) {
    throw new Error(`--properties: "${name}" is complex, and lists no subfield in its braces.`);
  }
  const twice = fields.find((f, i) => fields.findIndex((g) => g.name === f.name) !== i);
  if (twice) throw new Error(`--properties: "${name}" lists the subfield "${twice.name}" twice.`);
  return { name, type: 'complex', list: head[2] !== undefined, values: [], fields };
}

/**
 * `name[:type][=value|value...]`, as `--properties` writes each one; `checklist` and `document`
 * types too, and a complex property (`parseComplex`). `subfield` names the complex property a
 * subfield is read for, which takes a simple type only.
 */
function parseProperty(text: string, subfield?: string): Property {
  const complex = subfield === undefined ? parseComplex(text) : null;
  if (complex !== null) return complex;
  const of = subfield === undefined ? '' : `, a subfield of "${subfield}",`;
  const match = /^([^:=]+)(?::([^=]+))?(?:=(.*))?$/.exec(text.trim());
  const name = match?.[1]?.trim() ?? '';
  if (!PROPERTY.test(name)) {
    throw new Error(
      `--properties: "${text}"${of} must be <name>, <name>:<type> or <name>=<value>|<value>, its name letters, digits and "_".`,
    );
  }
  const written = (match?.[2] ?? 'string').trim();
  const list = written.endsWith('[]');
  const type = list ? written.slice(0, -2) : written;
  if (
    subfield === undefined &&
    (type === 'checklist' || type === 'document') &&
    !list &&
    match?.[3] === undefined
  )
    return { name, type, list: false, values: [] };
  if (type === 'complex' && subfield === undefined) {
    throw new Error(
      `--properties: "${name}" is complex, and names no subfield: write them in braces, such as ${name}:complex{street,city}, or ${name}:complex[]{name,role} for a list.`,
    );
  }
  if (!SIMPLE.includes(type) || (list && type === 'boolean')) {
    throw new Error(
      subfield === undefined
        ? `--properties: "${name}" has the type "${written}"; a stand-in property is ${SIMPLE.join(', ')}, or a list of one but boolean, such as string[]; checklist, a checklist card's entries; document, another record's id; or complex, with its subfields in braces, such as address:complex{street,city}.`
        : `--properties: "${name}"${of} has the type "${written}"; a subfield is ${SIMPLE.join(', ')}, or a list of one but boolean, such as string[].`,
    );
  }
  const values =
    match?.[3] === undefined
      ? []
      : match[3]
          .split('|')
          .map((value) => value.trim())
          .filter((value) => value !== '');
  if (match?.[3] !== undefined && (type !== 'string' || list || values.length === 0)) {
    throw new Error(
      `--properties: "${name}"${of} lists values; only a single string may, such as status=Draft|Active.`,
    );
  }
  const badValue = values.find((value) => !VALUE.test(value));
  if (badValue !== undefined) {
    throw new Error(
      `--properties: "${badValue}", a value of "${name}", must be letters, digits, " ", ".", "_" and "-".`,
    );
  }
  if (new Set(values).size !== values.length) {
    throw new Error(`--properties: "${name}" lists a value twice.`);
  }
  return { name, type, list, values };
}

/** A property as the content model describes it: its type, or a complex one's subfields. */
function described(
  property: Property,
):
  | string
  | { type: string; fields: Record<string, string> }
  | { type: string; constraints: { name: string; parameters: Record<string, string> }[] } {
  if (property.type === 'checklist') return { type: 'complex[]', fields: { ...CHECKLIST } };
  // A subfield is simple, so described as its type alone, as the export describes one.
  if (property.type === 'complex')
    return {
      type: property.list ? 'complex[]' : 'complex',
      fields: Object.fromEntries(
        (property.fields ?? []).map((field) => [
          field.name,
          `${field.type}${field.list ? '[]' : ''}`,
        ]),
      ),
    };
  // Another record's id, as Nuxeo's documentResolver stores it: app-layout shows it as a link.
  if (property.type === 'document')
    return {
      type: 'string',
      constraints: [{ name: 'documentResolver', parameters: { store: 'id' } }],
    };
  return `${property.type}${property.list ? '[]' : ''}`;
}

/** `text` safe inside an XML element or a double-quoted attribute. */
function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * A simple property's element, `indent` before each line: its type, a list's through its named
 * list type, or a string of the values it takes.
 */
function simpleElement(property: Property, indent: string): string {
  if (property.values.length > 0) {
    return (
      `${indent}<xs:element name="${property.name}">\n` +
      `${indent}  <xs:simpleType>\n` +
      `${indent}    <xs:restriction base="xs:string">\n` +
      property.values
        .map((value) => `${indent}      <xs:enumeration value="${escapeXml(value)}" />\n`)
        .join('') +
      `${indent}    </xs:restriction>\n` +
      `${indent}  </xs:simpleType>\n` +
      `${indent}</xs:element>\n`
    );
  }
  const written = property.list ? `nxs:${property.type}List` : `xs:${property.type}`;
  return `${indent}<xs:element name="${property.name}" type="${written}" />\n`;
}

/** A complex value's type, `name`, a sequence of its subfields' elements. */
function complexType(name: string, fields: readonly Property[]): string {
  return (
    `  <xs:complexType name="${name}">\n` +
    '    <xs:sequence>\n' +
    fields.map((field) => simpleElement(field, '      ')).join('') +
    '    </xs:sequence>\n' +
    '  </xs:complexType>\n'
  );
}

/**
 * A list of complex values, as Nuxeo reads one from a schema: an element of a type whose sequence
 * is any number of `entry` elements, each of the entry's type. A checklist's, `<name>Entries` of
 * `<name>Entry`, is one.
 */
function entriesElement(name: string, fields: readonly Property[]): string {
  const entries = `${name}Entries`;
  const entry = `${name}Entry`;
  return (
    `  <xs:element name="${name}" type="nxs:${entries}" />\n` +
    `  <xs:complexType name="${entries}">\n` +
    '    <xs:sequence>\n' +
    `      <xs:element name="entry" type="nxs:${entry}" minOccurs="0" maxOccurs="unbounded" />\n` +
    '    </xs:sequence>\n' +
    '  </xs:complexType>\n' +
    complexType(entry, fields)
  );
}

/** The checklist's entries as subfields, as `entriesElement` writes them. */
const CHECKLIST_FIELDS: readonly Property[] = Object.entries(CHECKLIST).map(([name, type]) => ({
  name,
  type,
  list: false,
  values: [],
}));

/**
 * The schema file: each property an element, a list through a named list type, a complex one
 * through a type of its subfields, `<name>Type`, or of each entry, `<name>Entry`.
 */
function schemaFile(
  pkgName: string,
  schema: string,
  type: string,
  properties: readonly Property[],
): string {
  const namespace = `http://www.nuxeo.org/ecm/project/schemas/${pkgName}/${schema}`;
  // The list types the properties and their subfields name, each once.
  const simple = properties.flatMap((p) => (p.type === 'complex' ? (p.fields ?? []) : [p]));
  const lists = [...new Set(simple.filter((p) => p.list).map((p) => p.type))];
  const listTypes = lists.map(
    (item) =>
      `  <xs:simpleType name="${item}List">\n    <xs:list itemType="xs:${item}" />\n  </xs:simpleType>\n`,
  );
  const elements = properties.map((property) => {
    if (property.type === 'checklist') {
      return (
        `  <!-- A checklist card's entries: one per item done or under way. -->\n` +
        entriesElement(property.name, CHECKLIST_FIELDS)
      );
    }
    if (property.type === 'complex' && property.list) {
      return (
        `  <!-- A list of values, each of the subfields of ${property.name}Entry. -->\n` +
        entriesElement(property.name, property.fields ?? [])
      );
    }
    if (property.type === 'complex') {
      return (
        `  <xs:element name="${property.name}" type="nxs:${property.name}Type" />\n` +
        complexType(`${property.name}Type`, property.fields ?? [])
      );
    }
    if (property.type === 'document') {
      return (
        `  <!-- Another record's id, which Nuxeo resolves to the document it names. -->\n` +
        `  <xs:element name="${property.name}">\n` +
        '    <xs:simpleType>\n' +
        '      <xs:restriction base="xs:string" ref:resolver="documentResolver" ref:store="id" />\n' +
        '    </xs:simpleType>\n' +
        '  </xs:element>\n'
      );
    }
    return simpleElement(property, '  ');
  });
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<!-- STAND-IN, until a real model arrives: the fictional ${schema} schema of the ${type} type,\n` +
    '     written by the app-model generator. Replace it with the real one, and the layouts and the\n' +
    '     queues follow its property names. -->\n' +
    '<xs:schema\n' +
    `  targetNamespace="${namespace}"\n` +
    '  xmlns:xs="http://www.w3.org/2001/XMLSchema"\n' +
    (properties.some((property) => property.type === 'document')
      ? '  xmlns:ref="http://www.nuxeo.org/ecm/schemas/core/external-references/"\n'
      : '') +
    `  xmlns:nxs="${namespace}">\n\n` +
    (listTypes.length > 0 ? `${listTypes.join('\n')}\n` : '') +
    elements.join('') +
    '</xs:schema>\n'
  );
}

/**
 * The search document's schema: one list of texts per aggregate, named exactly as the aggregate is.
 * A facet's chosen buckets come back as named parameters, each named after its aggregate, such as
 * `wo_priority_agg=["Urgent"]`; the server writes each into the field of that name, and the
 * aggregate reads its selection from it.
 */
function searchSchemaFile(
  pkgName: string,
  schema: string,
  type: string,
  fields: readonly string[],
): string {
  const namespace = `http://www.nuxeo.org/ecm/project/schemas/${pkgName}/${schema}`;
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<!-- STAND-IN, written by the app-model generator: the search document of the ${type} type's\n` +
    '     page providers of the search index. It is never saved. Each field holds the buckets a\n' +
    "     person chose in a facet, and is named exactly as its aggregate is, in the page provider's\n" +
    '     aggregates. -->\n' +
    '<xs:schema\n' +
    `  targetNamespace="${namespace}"\n` +
    '  xmlns:xs="http://www.w3.org/2001/XMLSchema"\n' +
    `  xmlns:nxs="${namespace}">\n\n` +
    '  <xs:simpleType name="stringList">\n    <xs:list itemType="xs:string" />\n  </xs:simpleType>\n\n' +
    fields.map((field) => `  <xs:element name="${field}" type="nxs:stringList" />\n`).join('') +
    '</xs:schema>\n'
  );
}

/** The model component as it starts: its own, so that it can be replaced whole. */
function modelComponent(name: string): string {
  return `<?xml version="1.0"?>
<!--
  STAND-IN MODEL, written by the app-model generator for a demo, until a real model arrives.

  Everything here is fictional: the document types, schemas and page providers the package's
  layouts, queues and home name, and nothing more. When a real model arrives, from Studio or a
  model package, this file and schemas/ are replaced by it, and the layouts follow its property
  names. Records of these types must be deleted from a server before its model goes: a document
  whose type is gone cannot be read.

  Its own component, apart from the configuration one, so that it can be replaced whole. It
  contributes nothing to org.nuxeo.agentic.ui.config, so it needs none of Satori's defaults.
-->
<component name="${name}" version="1.0">
  <!-- Registers after the platform's own types, as a Studio project's bundle does. -->
  <require>org.nuxeo.runtime.started</require>
</component>
`;
}

/**
 * `xml` with `entry` added to its extension of `target`'s `point`, which is added before
 * `</component>` when there is none. Read as the pipeline reads a component (`markupOnly`).
 */
function addToExtension(
  xml: string,
  file: string,
  target: string,
  point: string,
  entry: string,
): string {
  const markup = markupOnly(xml);
  const lines = entry
    .split('\n')
    .map((line) => (line === '' ? '' : `    ${line}`))
    .join('\n');
  for (const match of markup.matchAll(/<extension\b(?:[^>"']|"[^"]*"|'[^']*')*>/g)) {
    const [tag] = match;
    if (
      tag.endsWith('/>') ||
      attribute(tag, 'target') !== target ||
      attribute(tag, 'point') !== point
    )
      continue;
    const start = match.index ?? 0;
    // `</extension >` closes it too, as the pipeline reads an end tag.
    const found = /<\/extension[ \t\r\n]*>/.exec(markup.slice(start));
    const close = found === null ? -1 : start + found.index;
    if (close < 0) throw new Error(`${file}: its ${point} extension is never closed.`);
    const lineStart = markup.lastIndexOf('\n', close) + 1;
    const before = markup.slice(lineStart, close).trim() === '' ? lineStart : close;
    return `${xml.slice(0, before)}${lines}\n${xml.slice(before)}`;
  }
  const end = markup.lastIndexOf('</component>');
  if (end < 0) throw new Error(`${file} has no </component>.`);
  const lineStart = markup.lastIndexOf('\n', end) + 1;
  return (
    `${xml.slice(0, lineStart)}\n` +
    `  <extension target="${target}" point="${point}">\n${lines}\n  </extension>\n` +
    xml.slice(lineStart)
  );
}

/** The start tags named `element` in `markup` whose `name` is `name`. */
function named(markup: string, element: string, name: string): RegExpMatchArray[] {
  return [
    ...markup.matchAll(
      new RegExp(`<${element}(?=[ \\t\\r\\n/>])(?:[^>"']|"[^"]*"|'[^']*')*>`, 'g'),
    ),
  ].filter(([tag]) => attribute(tag, 'name') === name);
}

/**
 * The manifest with `component` first in its `Nuxeo-Component` header, before the configuration
 * component, as the kits list theirs; unchanged when it names it already.
 */
function withComponent(manifest: string, file: string, component: string): string {
  const eol = manifest.includes('\r\n') ? '\r\n' : '\n';
  const lines = manifest.split(/\r?\n/);
  const at = lines.findIndex((line) => /^Nuxeo-Component:/i.test(line));
  if (at < 0) throw new Error(`${file} has no Nuxeo-Component header to add ${component} to.`);
  let end = at + 1;
  while (end < lines.length && lines[end].startsWith(' ')) end++;
  const value =
    lines[at].slice(lines[at].indexOf(':') + 1) +
    lines
      .slice(at + 1, end)
      .map((line) => line.slice(1))
      .join('');
  const components = value
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '');
  if (components.includes(component)) return manifest;
  lines.splice(at, end - at, `Nuxeo-Component: ${[component, ...components].join(',')}`);
  return lines.join(eol);
}

/** A page provider of the search index over a type: its search document, and its aggregates. */
interface Search {
  /** `<Type>Search`, never saved, as `DefaultSearch` is `default_search`'s. */
  readonly document: string;
  /** Its schema, `<schema>_search`, with its prefix and its file. */
  readonly schema: string;
  readonly prefix: string;
  readonly file: string;
  /** Each aggregate's id, `<prefix>_<name>_agg`, and the property it groups by. */
  readonly aggregates: readonly { readonly id: string; readonly property: string }[];
}

/**
 * What a page provider of the search index over `type` needs: a search document, that document's
 * schema, named after the type's own, and a terms aggregate for each property `--aggregates` names.
 * The properties are the type's, from this run's `--properties` or from `content-model.json`, so
 * an aggregate on a property the type does not have is refused here rather than answered empty.
 */
function searchOf(
  tree: Tree,
  options: {
    readonly type: string;
    readonly written?: {
      readonly schema: string;
      readonly prefix: string;
      readonly properties: readonly Property[];
    };
    readonly aggregated: readonly string[];
    readonly modelJson: string;
  },
): Search {
  const { type, written, aggregated, modelJson } = options;
  const fields = new Map<string, string>();
  // The type's own schema, which its search document is named after: the first the model gives
  // it, so that a schema added to the type later names no second search document; else, for a
  // type this run writes, the one it writes.
  let own: { schema: string; prefix: string } | undefined;
  if (written) {
    for (const property of written.properties) {
      const kind = described(property);
      fields.set(`${written.prefix}:${property.name}`, typeof kind === 'string' ? kind : kind.type);
    }
  }
  const text = tree.read(modelJson, 'utf-8');
  const model = text === null ? undefined : parseJson(text, modelJson);
  const doctypes = isRecord(model) && isRecord(model['doctypes']) ? model['doctypes'] : {};
  const schemas = isRecord(model) && Array.isArray(model['schemas']) ? model['schemas'] : [];
  const doctype = doctypes[type];
  if (isRecord(doctype) && Array.isArray(doctype['schemas'])) {
    for (const name of doctype['schemas']) {
      const entry = schemas.find((each) => isRecord(each) && each['name'] === name);
      if (typeof name !== 'string' || !isRecord(entry) || !isRecord(entry['fields'])) continue;
      const declared = [entry['prefix'], entry['@prefix']].find(
        (prefix): prefix is string => typeof prefix === 'string' && prefix !== '',
      );
      const prefix = declared ?? name;
      for (const [field, kind] of Object.entries(entry['fields'])) {
        const xpath = `${prefix}:${field}`;
        if (!fields.has(xpath))
          fields.set(
            xpath,
            typeof kind === 'string'
              ? kind
              : isRecord(kind) && typeof kind['type'] === 'string'
                ? kind['type']
                : 'complex',
          );
      }
      if (own === undefined && !NUXEO_SCHEMAS.includes(name)) own = { schema: name, prefix };
    }
  }
  if (own === undefined && written) own = { schema: written.schema, prefix: written.prefix };
  if (own === undefined) {
    throw new Error(
      `--aggregates name ${type}'s properties, and ${modelJson} does not describe ${type} with a schema of its own: write its --properties first.`,
    );
  }
  const aggregates = aggregated.map((property) => {
    const kind = fields.get(property);
    if (kind === undefined) {
      throw new Error(`--aggregates: "${property}" is not a property of ${type}.`);
    }
    if (!BUCKETED.test(kind)) {
      throw new Error(
        `--aggregates: "${property}" is a ${kind} property, and a terms aggregate groups by value: give a text, a whole number or a yes or no, or a list of one.`,
      );
    }
    return { id: `${property.replace(':', '_')}_agg`, property };
  });
  // A facet's chosen buckets go back as a parameter named after the aggregate, which a "." or a
  // "-" cannot be (app-definition-v2.md, section 4).
  const badId = aggregates.find((aggregate) => !AGGREGATE.test(aggregate.id));
  if (badId !== undefined) {
    throw new Error(
      `--aggregates: "${badId.property}" would make the aggregate "${badId.id}", which a facet cannot send back: an aggregate is a letter, then letters, digits and "_".`,
    );
  }
  const search: Search = {
    document: `${type}Search`,
    schema: `${own.schema}_search`,
    prefix: `${own.prefix}search`,
    file: `${own.schema}search.xsd`,
    aggregates,
  };
  if (!TYPE.test(search.document) || NUXEO_TYPES.has(search.document)) {
    throw new Error(
      `The search document of ${type} would be ${search.document}, which is not a type a stand-in may write: choose another --type.`,
    );
  }
  if (!SCHEMA.test(search.schema) || !PREFIX.test(search.prefix)) {
    throw new Error(
      `The search document's schema would be ${search.schema}, written ${search.prefix}:, longer than a schema's name or prefix may be: give ${type} a shorter --schema and --prefix.`,
    );
  }
  return search;
}

/**
 * A page provider that reads the search index, as the platform's `default_search` is replaced
 * with, so that it answers the aggregates a queue's facets and a home's figures name. Its
 * condition is `app-model`'s other page providers' own.
 */
function searchPageProvider(
  name: string,
  type: string,
  where: string | undefined,
  sort: { readonly column: string; readonly ascending: boolean },
  pageSize: number,
  search: Search,
  buckets: number,
): string {
  return (
    `<genericPageProvider name="${name}"\n    class="${SEARCH_PAGE_PROVIDER}">\n` +
    `  <searchDocumentType>${search.document}</searchDocumentType>\n` +
    '  <whereClause>\n' +
    '    <fixedPart>\n' +
    `      ecm:primaryType = '${type}'${where ? ` AND (${escapeXml(where)})` : ''}\n` +
    '      AND ecm:isVersion = 0 AND ecm:isProxy = 0 AND ecm:isTrashed = 0\n' +
    '    </fixedPart>\n' +
    '  </whereClause>\n' +
    '  <aggregates>\n' +
    search.aggregates
      .map(
        (aggregate) =>
          `    <aggregate id="${aggregate.id}" type="terms" parameter="${aggregate.property}">\n` +
          `      <field schema="${search.schema}" name="${aggregate.id}" />\n` +
          '      <properties>\n' +
          `        <property name="size">${buckets}</property>\n` +
          '      </properties>\n' +
          '    </aggregate>\n',
      )
      .join('') +
    '  </aggregates>\n' +
    `  <sort column="${sort.column}" ascending="${sort.ascending}" />\n` +
    `  <pageSize>${pageSize}</pageSize>\n` +
    '  <maxPageSize>100</maxPageSize>\n' +
    '</genericPageProvider>'
  );
}

/** A schema as a content model describes it, by its name. */
type DescribedSchema = Record<string, unknown> & { readonly name: string };

/**
 * What each of `facets` brings, the schemas a content model describes it with: the first of
 * `sources` that describes it, the kit's own model first; or none, for one of Nuxeo's own facets
 * that bring no schema. A facet no source describes is refused, since the layouts naming its
 * properties could not be held to it.
 */
function describedFacets(
  facets: readonly string[],
  sources: readonly { readonly model: unknown; readonly from: string }[],
): Map<string, DescribedSchema[]> {
  const found = new Map<string, DescribedSchema[]>();
  for (const facet of facets) {
    let brought: DescribedSchema[] | undefined;
    for (const { model, from } of sources) {
      const list = isRecord(model) && Array.isArray(model['facets']) ? model['facets'] : [];
      const entry = list.find((item) => isRecord(item) && item['name'] === facet);
      if (!isRecord(entry)) continue;
      const schemas = entry['schemas'] === undefined ? [] : entry['schemas'];
      if (
        !Array.isArray(schemas) ||
        !schemas.every(
          (each) => isRecord(each) && typeof each['name'] === 'string' && isRecord(each['fields']),
        )
      ) {
        throw new Error(
          `${from} describes the facet ${facet} otherwise than a content model does, { name, schemas: [{ name, prefix, fields }] }.`,
        );
      }
      brought = schemas as DescribedSchema[];
      break;
    }
    if (brought === undefined && PLATFORM_FACETS.has(facet)) brought = [];
    if (brought === undefined) {
      throw new Error(
        `--facets: "${facet}" is not one of Nuxeo's own facets that bring no schema (${[...PLATFORM_FACETS].join(', ')}), and no content model given describes it. Give --model, one that does, such as the model of a server with the add-on that registers it, ${generatorHost() === 'configuration' ? 'written by satori model pull' : "exported into the checkout's tmp/ with npm run app-package:model"}.`,
      );
    }
    found.set(facet, brought);
  }
  return found;
}

/** The content model file `--model` names, read: from the workspace's root unless absolute. */
function readModelFile(path: string): unknown {
  const file = isAbsolute(path) ? path : resolve(workspaceRoot, path);
  if (!existsSync(file)) throw new Error(`--model ${path} does not exist.`);
  return parseJson(readFileSync(file, 'utf-8'), path);
}

/**
 * `xml` with each of `lines`, a `<facet>` or a `<schema>` of `type`'s doctype, that it does not
 * hold yet, added before its `</doctype>`, and each of `subtypes` it does not list yet added to
 * its `<subtypes>`, which is added when there is none: for a type that extends Folder.
 */
function addedToDoctype(
  xml: string,
  file: string,
  type: string,
  lines: readonly string[],
  subtypes: readonly string[],
): string {
  const markup = markupOnly(xml);
  const [doctype] = named(markup, 'doctype', type);
  const start = doctype.index ?? 0;
  if (doctype[0].endsWith('/>')) {
    throw new Error(
      `${file} writes the type ${type} as an empty element: give it its schemas first.`,
    );
  }
  const found = /<\/doctype[ \t\r\n]*>/.exec(markup.slice(start));
  if (found === null) throw new Error(`${file}: the type ${type} is never closed.`);
  const close = start + found.index;
  const body = markup.slice(start, close);
  if (subtypes.length > 0 && attribute(doctype[0], 'extends') !== 'Folder') {
    throw new Error(
      `--subtypes are what a folder's Create menu offers, and ${type} in ${file} does not extend Folder.`,
    );
  }
  const missing = lines.filter((line) => {
    const [, element = '', name = ''] = /^<(\w+) name="([^"]+)"/.exec(line) ?? [];
    return named(body, element, name).length === 0;
  });
  const opened = /<subtypes(?=[ \t\r\n>])[^>]*>/.exec(body);
  const subtypesClose = opened === null ? -1 : body.indexOf('</subtypes>', opened.index);
  const listed = (name: string) =>
    opened !== null &&
    new RegExp(`<type>\\s*${name}\\s*</type>`).test(body.slice(opened.index, subtypesClose));
  const newSubtypes = subtypes.filter((name) => !listed(name));
  /** The indentation of the line `at` is on, when only it is on it before `at`. */
  const indentAt = (at: number) => {
    const before = markup.slice(markup.lastIndexOf('\n', at - 1) + 1, at);
    return /^[ \t]*$/.test(before) ? before : null;
  };
  const outer = indentAt(close) ?? '    ';
  const inner = `${outer}  `;
  /** `text` with `added`, each on a line of its own, before the line `at` is on. */
  const insert = (text: string, at: number, added: readonly string[], indent: string) => {
    const lineStart = markup.lastIndexOf('\n', at - 1) + 1;
    const where = indentAt(at) === null ? at : lineStart;
    const block = added.map((line) => `${indent}${line}\n`).join('');
    return `${text.slice(0, where)}${indentAt(at) === null ? `\n${block}` : block}${text.slice(where)}`;
  };
  let out = xml;
  // The later place first, so the earlier keeps its offset.
  const atEnd = [
    ...missing,
    ...(opened === null && newSubtypes.length > 0
      ? ['<subtypes>', ...newSubtypes.map((name) => `  <type>${name}</type>`), '</subtypes>']
      : []),
  ];
  if (atEnd.length > 0) out = insert(out, close, atEnd, inner);
  if (opened !== null && newSubtypes.length > 0) {
    const at = start + subtypesClose;
    out = insert(
      out,
      at,
      newSubtypes.map((name) => `<type>${name}</type>`),
      `${indentAt(at) ?? inner}  `,
    );
  }
  return out;
}

/** The configuration component's `name`, which the model component's is made from. */
function componentName(tree: Tree, pkg: AppPackage): string {
  const markup = markupOnly(tree.read(pkg.component, 'utf-8') ?? '');
  const tag = /<component(?=[ \t\r\n/>])(?:[^>"']|"[^"]*"|'[^']*')*>/.exec(markup)?.[0];
  const name = tag === undefined ? undefined : attribute(tag, 'name');
  if (!name) throw new Error(`${pkg.component} has no <component name="...">.`);
  return name;
}

/** Nuxeo's own schemas, as a server describes them, for a stand-in type's content model. */
const COMMON = { name: 'common', fields: { icon: 'string', 'icon-expanded': 'string' } };
const DUBLIN_CORE = {
  name: 'dublincore',
  prefix: 'dc',
  '@prefix': 'dc',
  fields: {
    contributors: 'string[]',
    coverage: 'string',
    created: 'date',
    creator: 'string',
    description: 'string',
    expired: 'date',
    format: 'string',
    issued: 'date',
    language: 'string',
    lastContributor: 'string',
    modified: 'date',
    nature: 'string',
    publisher: 'string',
    rights: 'string',
    source: 'string',
    subjects: 'string[]',
    title: 'string',
    valid: 'date',
  },
};
/** Nuxeo's own `files` schema, a record's attachments, as the export describes it: no prefix. */
const FILES = { name: 'files', fields: { files: { type: 'complex[]', fields: { file: 'blob' } } } };

/**
 * Write a stand-in model into an app definition package: the document type, its schema and its
 * page providers that a demo's layouts and queues name, for a server that has none of them yet,
 * as the Payers, brand assets and contracts kits carry theirs. **For a demo only.** A customer's
 * model is Studio's or a model package's, already on their server; the app builder skill writes
 * configuration, and reads the model.
 *
 * - **`--properties`** writes the type: `bundle/schemas/<schema>.xsd`, with each property an
 *   element (`name`, `name:long`, `name:string[]`, or `status=Draft|Active` for a string of those
 *   values), and in the model component, `bundle/OSGI-INF/<name>-model.xml`, the schema, the type
 *   (extending `Document`, with `common`, `dublincore` and its schema, so it opens as a record
 *   page) and the default lifecycle. **`--attachments`** gives a new type Nuxeo's `files` schema
 *   too, `files:files`, where the document page's Attachments panel adds a record's files: it
 *   still opens as a record page, since only `file` and `note` keep a record's own view.
 * - **A complex property,** `address:complex{street,city}` or a list of them,
 *   `parties:complex[]{name,role=Buyer|Seller}`, is an element of a type of its subfields, as a
 *   checklist's entries are (`steps:checklist`), and is described in `content-model.json` with its
 *   subfields, so that `app-layout` shows it as an address or a table.
 * - **A schema added to a type the package has:** `--properties` with a `--schema` the type does
 *   not list yet writes that schema and adds it to the type, in the model component and in
 *   `content-model.json`, so a checklist may be kept in a schema of its own, as the vehicle kit's
 *   `vehicledeal_docs` is, with nothing written by hand. The type's first schema is left as it is.
 * - **`--pageProvider`** writes a page provider over the type, reading the repository so that it
 *   lists a write at once: `SELECT * FROM Document WHERE ecm:primaryType = '<Type>'`, `--where`'s
 *   condition, and no version, proxy or trashed record. A `?` in it is a parameter, bound as a
 *   quoted, escaped literal. A queue has no open record, so a queue's needs none.
 * - **`--aggregates`**, with `--pageProvider`, writes it from the search index instead, as the
 *   platform's `default_search` is, since only the index answers aggregates, which a queue's
 *   facets and a home's figures name. Each property, `<prefix>:<name>`, one of the type's, gets a
 *   terms aggregate, `<prefix>_<name>_agg`; the type gets a search document, `<Type>Search`, never
 *   saved, whose schema holds each aggregate's chosen buckets in a field of the same name. The
 *   index lags a write by about a second.
 * - **The model component** is the bundle's own, apart from the configuration one, so that it can
 *   be replaced whole; it is listed first in the manifest's `Nuxeo-Component`.
 * - **`content-model.json`**, beside `bundle/`, describes the type in the shape
 *   `npm run app-package:model` exports, so that `app-layout`, `app-form` and the pipeline's
 *   `--model` can be given it before any server has the package. A server's own export replaces it
 *   once the package is installed.
 * - **The schema's heading in the Properties panel,** `layout.schema.<schema>` in `labels/en.json`,
 *   the type's name made readable, "Damage claim": without it the panel heads the section with the
 *   schema's name, "Damageclaim", and `kit-schema-labels.spec.ts` fails the kit. A text there
 *   already is kept.
 *
 * Nothing here is installed. Installing the package into a Nuxeo is the person's decision.
 */
export default async function appModelGenerator(tree: Tree, options: AppModelSchema) {
  const pkg = readAppPackage(tree, options.package);
  const type = options.type ?? '';
  if (!TYPE.test(type)) {
    throw new Error(`--type "${options.type}" must be a document type's name, such as Contract.`);
  }
  if (NUXEO_TYPES.has(type)) {
    throw new Error(
      `--type "${type}" is one of Nuxeo's own types: a stand-in of that name would replace the platform's. Choose another, such as Acme${type}.`,
    );
  }
  const properties = propertyList(options.properties).map((text) => parseProperty(text));
  const facets = listOption(options.facets);
  const subtypes = listOption(options.subtypes);
  const schemaless = options.schemaless === true;
  const folder = options.folder === true;
  if (
    properties.length === 0 &&
    options.pageProvider === undefined &&
    facets.length === 0 &&
    subtypes.length === 0 &&
    !schemaless &&
    !folder
  ) {
    throw new Error(
      'Give the type its properties with --properties, a page provider over it with --pageProvider, facets with --facets, or write it with no schema of its own, --schemaless, or as a --folder.',
    );
  }
  if (schemaless && properties.length > 0) {
    throw new Error(
      '--schemaless writes a type with no schema of its own, and --properties writes its schema: give one of the two.',
    );
  }
  const badFacet = facets.find((facet) => !FACET.test(facet));
  if (badFacet !== undefined) throw new Error(`--facets: "${badFacet}" is not a facet's name.`);
  const twiceFacet = facets.find((facet, i) => facets.indexOf(facet) !== i);
  if (twiceFacet !== undefined) throw new Error(`--facets lists "${twiceFacet}" twice.`);
  if (facets.includes('Folderish')) {
    throw new Error(
      '--facets: Folderish makes a folder, which is more than a facet: write the type with --folder, which extends Folder, and --subtypes for what its Create menu offers.',
    );
  }
  if (options.model !== undefined && facets.length === 0) {
    throw new Error('--model describes the facets --facets names: give those too.');
  }
  const badSubtype = subtypes.find((name) => !TYPE.test(name));
  if (badSubtype !== undefined)
    throw new Error(`--subtypes: "${badSubtype}" is not a document type's name.`);
  const twiceSubtype = subtypes.find((name, i) => subtypes.indexOf(name) !== i);
  if (twiceSubtype !== undefined) throw new Error(`--subtypes lists "${twiceSubtype}" twice.`);
  const repeated = properties.find((p, i) => properties.findIndex((q) => q.name === p.name) !== i);
  if (repeated) throw new Error(`--properties lists "${repeated.name}" twice.`);
  const schema = options.schema ?? type.toLowerCase().replace(/[^a-z0-9_]/g, '');
  if (!SCHEMA.test(schema) || NUXEO_SCHEMAS.includes(schema) || PLATFORM_SCHEMAS.has(schema)) {
    throw new Error(
      `--schema "${schema}" must be lower-case letters, digits and "_", starting with a letter, and not one of Nuxeo's own schemas.`,
    );
  }
  // A prefix has no "_", which a schema's name may.
  const prefix = options.prefix ?? schema.replace(/_/g, '');
  if (!PREFIX.test(prefix) || NUXEO_PREFIXES.has(prefix)) {
    throw new Error(
      `--prefix "${prefix}" must be lower-case letters and digits, starting with a letter, at most 32, and not a prefix Nuxeo's own schemas write with.`,
    );
  }
  if (properties.length === 0 && (options.schema ?? options.prefix) !== undefined) {
    throw new Error('--schema and --prefix name the schema --properties writes: give those too.');
  }
  if (properties.length === 0 && !schemaless && !folder && options.attachments) {
    throw new Error(
      '--attachments gives the type --properties, --schemaless or --folder writes the files schema: give one of those too.',
    );
  }
  const pageProvider = options.pageProvider;
  if (pageProvider !== undefined && !PAGE_PROVIDER.test(pageProvider)) {
    throw new Error(`--pageProvider "${pageProvider}" is not a page provider's name.`);
  }
  if (
    pageProvider === undefined &&
    (options.where ?? options.sort ?? options.pageSize) !== undefined
  ) {
    throw new Error(
      '--where, --sort and --pageSize describe a page provider: give its --pageProvider too.',
    );
  }
  const where = options.where?.replace(/\s+/g, ' ').trim();
  if (
    where !== undefined &&
    (where === '' ||
      /\border\s+by\b/i.test(where) ||
      where.includes(']]>') ||
      !isOneCondition(where))
  ) {
    throw new Error(
      `--where "${options.where}" must be one NXQL condition, such as contract:status = 'Active', its parentheses and quotes closed, with no ORDER BY: the order is --sort's.`,
    );
  }
  let sort = { column: 'dc:modified', ascending: false };
  if (options.sort !== undefined) {
    const match = /^([^:\s]+:[^:\s]+)(?::(asc|desc))?$/.exec(options.sort.trim());
    if (!match || !XPATH.test(match[1])) {
      throw new Error(`--sort "${options.sort}" must be <prefix>:<name>, or <prefix>:<name>:desc.`);
    }
    sort = { column: match[1], ascending: match[2] !== 'desc' };
  }
  const pageSize = options.pageSize ?? 50;
  if (!(Number.isInteger(pageSize) && pageSize >= 1 && pageSize <= 100)) {
    throw new Error(`--pageSize ${pageSize} must be a whole number from 1 to 100.`);
  }
  const aggregated = listOption(options.aggregates);
  if (aggregated.length > 0 && pageProvider === undefined) {
    throw new Error('--aggregates describe a page provider: give its --pageProvider too.');
  }
  // Nuxeo's own default, ten: a facet then lists the ten most frequent values, and no more.
  const buckets = options.buckets ?? 10;
  if (options.buckets !== undefined && aggregated.length === 0) {
    throw new Error('--buckets is how many buckets each of --aggregates answers: give those too.');
  }
  if (!(Number.isInteger(buckets) && buckets >= 1 && buckets <= 1000)) {
    throw new Error(`--buckets ${buckets} must be a whole number from 1 to 1000.`);
  }
  if (aggregated.length > 0 && where?.includes('?')) {
    throw new Error(
      `--where "${options.where}" takes a parameter, and a page provider with --aggregates is a queue's, which has no record to fill it.`,
    );
  }
  const badAggregate = aggregated.find((xpath) => !XPATH.test(xpath));
  if (badAggregate !== undefined) {
    throw new Error(`--aggregates: "${badAggregate}" must be a property, <prefix>:<name>.`);
  }
  const twice = aggregated.find((xpath, i) => aggregated.indexOf(xpath) !== i);
  if (twice !== undefined) throw new Error(`--aggregates lists "${twice}" twice.`);

  const pkgName = pkg.component
    .slice(pkg.component.lastIndexOf('/') + 1)
    .replace(/-config\.xml$/, '');
  const modelFile = `${pkg.root}/bundle/OSGI-INF/${pkgName}-model.xml`;
  const manifestFile = `${pkg.root}/bundle/META-INF/MANIFEST.MF`;
  const schemaPath = `${pkg.root}/bundle/schemas/${schema}.xsd`;
  const modelName = `${componentName(tree, pkg)}.model`;
  const modelJson = `${pkg.root}/content-model.json`;
  const search =
    aggregated.length > 0
      ? searchOf(tree, {
          type,
          written: properties.length > 0 ? { schema, prefix, properties } : undefined,
          aggregated,
          modelJson,
        })
      : undefined;
  let xml = tree.read(modelFile, 'utf-8') ?? modelComponent(modelName);
  const markup = markupOnly(xml);
  const written: string[] = [];
  // The search schema's file is the search document's alone: another schema read from it, such as
  // a type's own schema that happens to be named so, would be written over.
  // A file there already is written again only when it is this search schema's, as an earlier run
  // registered it: one no entry reads, or one written by hand for something else, is left alone.
  const schemaTags = search
    ? [...markup.matchAll(/<schema(?=[ \t\r\n/>])(?:[^>"']|"[^"]*"|'[^']*')*>/g)]
    : [];
  const readFrom = (tag: string) => attribute(tag, 'src') === `schemas/${search?.file}`;
  const taken = schemaTags.some(
    ([tag]) => readFrom(tag) && attribute(tag, 'name') !== search?.schema,
  );
  const ours = schemaTags.some(
    ([tag]) => readFrom(tag) && attribute(tag, 'name') === search?.schema,
  );
  if (
    search &&
    (taken ||
      schemaPath === `${pkg.root}/bundle/schemas/${search.file}` ||
      (!ours && tree.exists(`${pkg.root}/bundle/schemas/${search.file}`)))
  ) {
    throw new Error(
      `schemas/${search.file}, where the search document's schema ${search.schema} goes, is another schema's, or a file no entry of ${modelFile} registers as ${search.schema}: give the type another --schema, or register or remove the file.`,
    );
  }

  // Whether the type has Nuxeo's files schema, its attachments: given when it is first written,
  // and kept, as the component has it, when its own schema is written again.
  let attachments = options.attachments === true;
  const hasType = named(markup, 'doctype', type).length > 0;
  /** Whether this run writes the type anew: its schema, none of its own, or a folder. */
  const writesType = properties.length > 0 || schemaless || folder;
  if (hasType && (schemaless || folder)) {
    throw new Error(
      `${modelFile} has the type ${type} already, and --schemaless and --folder write a new one: give --facets or --subtypes alone to add to it.`,
    );
  }
  if (!hasType && !writesType && (facets.length > 0 || subtypes.length > 0)) {
    throw new Error(
      `${modelFile} has no type ${type} to add ${facets.length > 0 ? '--facets' : '--subtypes'} to: write it first, with --properties, --schemaless or --folder, or give them then.`,
    );
  }
  const modelText = tree.read(modelJson, 'utf-8');
  const kitModel = modelText === null ? undefined : parseJson(modelText, modelJson);
  // What each facet brings, as a content model describes it: the kit's own, the one --model names,
  // or none, for the platform's own that bring no schema.
  const facetSchemas = describedFacets(facets, [
    { model: kitModel, from: modelJson },
    ...(options.model === undefined
      ? []
      : [{ model: readModelFile(options.model), from: options.model }]),
  ]);
  const versionable = facets.includes('Versionable');
  // The type's doctype in the component, up to its end tag, when it has one.
  const typeBody = (() => {
    if (!hasType) return '';
    const [doctype] = named(markup, 'doctype', type);
    const close = markup.indexOf('</doctype>', doctype.index ?? 0);
    return close < 0 ? '' : markup.slice(doctype.index ?? 0, close);
  })();
  /**
   * Whether `--properties` writes a schema of its own that a type the package has does not list
   * yet, which `--schema` names: added to the type, as a checklist of a schema of its own is,
   * beside the one the type was first written with. Nothing of the type's is written again.
   */
  const addsSchema =
    hasType &&
    properties.length > 0 &&
    options.schema !== undefined &&
    named(typeBody, 'schema', schema).length === 0;
  if (properties.length > 0) {
    // --force writes again what the type has; a --schema it has not, given with it, is likelier a
    // misspelt name than a schema to add.
    if (addsSchema && options.force) {
      throw new Error(
        `--force writes again a schema the type has, and ${type} in ${modelFile} has no schema ${schema}: give the --schema it has, or leave --force out to add ${schema} to it.`,
      );
    }
    if (hasType && !addsSchema && !options.force) {
      throw new Error(
        `${modelFile} has the type ${type} already. Pass --force to write its schema again from --properties, or give --schema a name the type does not have to add a schema to it.`,
      );
    }
    if (hasType) {
      // Written again only as the schema the type already has: another would be a schema no type
      // lists. Added, the type lists it below.
      if (!addsSchema && named(typeBody, 'schema', schema).length === 0) {
        throw new Error(
          `The type ${type} in ${modelFile} has no schema ${schema}: give its --schema to write it again, or a new one to add to it.`,
        );
      }
      const hasFiles = named(typeBody, 'schema', 'files').length > 0;
      if (attachments && !hasFiles) {
        throw new Error(
          `The type ${type} in ${modelFile} has no files schema, and --properties writes a schema of its own only: give --attachments when the type is first written.`,
        );
      }
      attachments = hasFiles;
    }
    const schemaEntries = named(markup, 'schema', schema).filter(
      ([tag]) => attribute(tag, 'src') !== undefined,
    );
    if ((!hasType || addsSchema) && (schemaEntries.length > 0 || tree.exists(schemaPath))) {
      throw new Error(
        `The schema ${schema} is in ${pkg.root} already, for another type. Give this one --schema.`,
      );
    }
    // Two schemas written with one prefix would name one property twice, and Nuxeo registers
    // neither as the package means.
    const samePrefix = [
      ...markup.matchAll(/<schema(?=[ \t\r\n/>])(?:[^>"']|"[^"]*"|'[^']*')*>/g),
    ].find(
      ([tag]) =>
        attribute(tag, 'src') !== undefined &&
        attribute(tag, 'prefix') === prefix &&
        attribute(tag, 'name') !== schema,
    );
    if (samePrefix !== undefined) {
      throw new Error(
        `${modelFile} registers the schema ${attribute(samePrefix[0], 'name')} with the prefix ${prefix} already: give ${schema} another --prefix.`,
      );
    }
    if (schemaEntries.length === 0) {
      xml = addToExtension(
        xml,
        modelFile,
        'org.nuxeo.ecm.core.schema.TypeService',
        'schema',
        `<schema name="${schema}" prefix="${prefix}" src="schemas/${schema}.xsd" />`,
      );
    } else if (schemaEntries.some(([tag]) => attribute(tag, 'prefix') !== prefix)) {
      throw new Error(
        `${modelFile} registers the schema ${schema} with another prefix. Give the same --prefix, or change it there.`,
      );
    }
    tree.write(schemaPath, schemaFile(pkgName, schema, type, properties));
    written.push(schemaPath);
  }
  // A folder's subtypes are types the package's model has, or Nuxeo's own.
  const modelTypes =
    isRecord(kitModel) && isRecord(kitModel['doctypes']) ? kitModel['doctypes'] : {};
  const unknownSubtype = subtypes.find(
    (name) => !NUXEO_TYPES.has(name) && !Object.hasOwn(modelTypes, name) && name !== type,
  );
  if (unknownSubtype !== undefined) {
    throw new Error(
      `--subtypes: "${unknownSubtype}" is no type of ${modelJson}, nor one of Nuxeo's own: write it with app-model first, in the same call.`,
    );
  }
  const facetLines = [
    ...(versionable ? ['<schema name="uid" />'] : []),
    ...facets.map((facet) => `<facet name="${facet}" />`),
  ];
  if (!hasType && writesType) {
    const subtypesLines =
      folder && subtypes.length > 0
        ? ['<subtypes>', ...subtypes.map((name) => `  <type>${name}</type>`), '</subtypes>']
        : [];
    if (!folder && subtypes.length > 0) {
      throw new Error(
        "--subtypes are what a folder's Create menu offers: write the type with --folder too.",
      );
    }
    const comment = folder
      ? '<!-- A folder: its Create menu offers its subtypes. -->\n'
      : attachments
        ? `<!-- Not a folder, and holds no file of its own: its attachments are files:files. So it\n` +
          `     opens as a record page. -->\n`
        : `<!-- Not a folder and holds no file, so it opens as a record page. -->\n`;
    xml = addToExtension(
      xml,
      modelFile,
      'org.nuxeo.ecm.core.schema.TypeService',
      'doctype',
      comment +
        `<doctype name="${type}" extends="${folder ? 'Folder' : 'Document'}">\n` +
        [
          // A folder has Nuxeo's common and dublincore from Folder; a document's are written.
          ...(folder ? [] : ['<schema name="common" />', '<schema name="dublincore" />']),
          ...(attachments ? ['<schema name="files" />'] : []),
          ...(properties.length > 0 ? [`<schema name="${schema}" />`] : []),
          ...facetLines,
          ...subtypesLines,
        ]
          .map((line) => `  ${line}\n`)
          .join('') +
        '</doctype>',
    );
    xml = addToExtension(
      xml,
      modelFile,
      'org.nuxeo.ecm.core.lifecycle.LifeCycleService',
      'types',
      `<types>\n  <type name="${type}">default</type>\n</types>`,
    );
  } else if (hasType && (addsSchema || facets.length > 0 || subtypes.length > 0)) {
    xml = addedToDoctype(
      xml,
      modelFile,
      type,
      [...(addsSchema ? [`<schema name="${schema}" />`] : []), ...facetLines],
      subtypes,
    );
  }

  if (pageProvider !== undefined) {
    const existing = [
      ...named(markupOnly(xml), 'coreQueryPageProvider', pageProvider),
      ...named(markupOnly(xml), 'genericPageProvider', pageProvider),
    ];
    if (existing.length > 0 && !options.force) {
      throw new Error(
        `${modelFile} has the page provider ${pageProvider} already. Pass --force to write it again.`,
      );
    }
    const parameters = where?.includes('?') ?? false;
    const element = search
      ? searchPageProvider(pageProvider, type, where, sort, pageSize, search, buckets)
      : `<coreQueryPageProvider name="${pageProvider}">\n` +
        `  <pattern${parameters ? ' quoteParameters="true" escapeParameters="true"' : ''}>\n` +
        `    SELECT * FROM Document WHERE ecm:primaryType = '${type}'${where ? ` AND (${escapeXml(where)})` : ''}\n` +
        '    AND ecm:isVersion = 0 AND ecm:isProxy = 0 AND ecm:isTrashed = 0\n' +
        '  </pattern>\n' +
        `  <sort column="${sort.column}" ascending="${sort.ascending}" />\n` +
        `  <pageSize>${pageSize}</pageSize>\n` +
        '  <maxPageSize>100</maxPageSize>\n' +
        '</coreQueryPageProvider>';
    if (existing.length > 0) {
      // Written again in its place: from its start tag to its end tag, its own line kept.
      const current = markupOnly(xml);
      const at = existing[0].index ?? 0;
      const tagName = existing[0][0].startsWith('<coreQueryPageProvider')
        ? 'coreQueryPageProvider'
        : 'genericPageProvider';
      // An empty element ends at its own tag; else at its end tag, `</name >` included.
      const end = existing[0][0].endsWith('/>')
        ? { at: at + existing[0][0].length, length: 0 }
        : (() => {
            const found = new RegExp(`</${tagName}[ \\t\\r\\n]*>`).exec(current.slice(at));
            return found === null ? null : { at: at + found.index, length: found[0].length };
          })();
      if (end === null)
        throw new Error(`${modelFile}: the page provider ${pageProvider} is never closed.`);
      const indent = current.slice(current.lastIndexOf('\n', at) + 1, at);
      const replaced = element.split('\n').join(`\n${/^[ \t]*$/.test(indent) ? indent : '    '}`);
      xml = `${xml.slice(0, at)}${replaced}${xml.slice(end.at + end.length)}`;
    } else {
      xml = addToExtension(
        xml,
        modelFile,
        'org.nuxeo.ecm.platform.query.api.PageProviderService',
        'providers',
        element,
      );
    }
  }
  if (search) {
    // The search document's schema holds a field for each aggregate of every page provider of the
    // type's that reads the index, so the fields it had are kept.
    const searchPath = `${pkg.root}/bundle/schemas/${search.file}`;
    const had = [
      ...(tree.read(searchPath, 'utf-8') ?? '').matchAll(/<xs:element name="([^"]+)"/g),
    ].map(([, field]) => field);
    const fields = [...new Set([...had, ...search.aggregates.map((aggregate) => aggregate.id)])];
    tree.write(searchPath, searchSchemaFile(pkgName, search.schema, type, fields));
    written.push(searchPath);
    const registered = named(markupOnly(xml), 'schema', search.schema).filter(
      ([tag]) => attribute(tag, 'src') !== undefined,
    );
    if (registered.length === 0) {
      xml = addToExtension(
        xml,
        modelFile,
        'org.nuxeo.ecm.core.schema.TypeService',
        'schema',
        `<schema name="${search.schema}" prefix="${search.prefix}" src="schemas/${search.file}" />`,
      );
    } else if (
      registered.some(
        ([tag]) =>
          attribute(tag, 'src') !== `schemas/${search.file}` ||
          attribute(tag, 'prefix') !== search.prefix,
      )
    ) {
      throw new Error(
        `${modelFile} registers the schema ${search.schema} otherwise than as ${search.prefix}, from schemas/${search.file}: change it there.`,
      );
    }
    if (named(markupOnly(xml), 'doctype', search.document).length === 0) {
      xml = addToExtension(
        xml,
        modelFile,
        'org.nuxeo.ecm.core.schema.TypeService',
        'doctype',
        `<!-- The search document of ${type}'s page providers of the search index, as DefaultSearch\n` +
          "     is default_search's. Never saved: it holds the buckets a queue's facets send back. No\n" +
          '     folder lists it among its subtypes, and it is hidden from navigation. -->\n' +
          `<doctype name="${search.document}" extends="Document">\n` +
          '  <facet name="HiddenInNavigation" />\n' +
          `  <schema name="${search.schema}" />\n` +
          '</doctype>',
      );
    }
  }
  tree.write(modelFile, xml);
  written.unshift(modelFile);

  const manifest = tree.read(manifestFile, 'utf-8');
  if (manifest === null) throw new Error(`${pkg.root} has no ${manifestFile}.`);
  const listed = withComponent(manifest, manifestFile, `OSGI-INF/${pkgName}-model.xml`);
  if (listed !== manifest) {
    tree.write(manifestFile, listed);
    written.push(manifestFile);
  }

  // The content model, in the shape the export writes, for the generators and the pipeline: the
  // type's entry kept as it was, with what this run gave it, so that a schema or a facet another
  // run added stays.
  if (writesType || facets.length > 0) {
    const current = kitModel === undefined ? { doctypes: {}, facets: [], schemas: [] } : kitModel;
    if (
      !isRecord(current) ||
      !isRecord(current['doctypes']) ||
      !Array.isArray(current['schemas'])
    ) {
      throw new Error(
        `${modelJson} is not a content model, { doctypes, facets, schemas }, to add ${type} to.`,
      );
    }
    if (!Array.isArray(current['facets'])) current['facets'] = [];
    const doctypes = current['doctypes'] as Record<string, unknown>;
    const entry = isRecord(doctypes[type]) ? doctypes[type] : undefined;
    const names = (value: unknown): string[] =>
      Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
    const unique = (list: readonly string[]) => [...new Set(list)];
    doctypes[type] = {
      parent:
        typeof entry?.['parent'] === 'string' ? entry['parent'] : folder ? 'Folder' : 'Document',
      facets: unique([...names(entry?.['facets']), ...(folder ? ['Folderish'] : []), ...facets]),
      schemas: unique([
        ...(entry ? names(entry['schemas']) : ['common', 'dublincore']),
        ...(attachments ? ['files'] : []),
        ...(properties.length > 0 ? [schema] : []),
        ...(versionable ? ['uid'] : []),
        ...[...facetSchemas.values()].flatMap((list) => list.map((each) => each.name)),
      ]),
    };
    const schemas = current['schemas'] as unknown[];
    const nameOf = (item: unknown) => (isRecord(item) ? item['name'] : undefined);
    for (const own of [
      COMMON,
      DUBLIN_CORE,
      ...(attachments ? [FILES] : []),
      ...(versionable ? [UID] : []),
      ...[...facetSchemas.values()].flat(),
    ]) {
      if (!schemas.some((item) => nameOf(item) === own.name)) schemas.push(own);
    }
    const facetList = current['facets'] as unknown[];
    for (const [facet, brought] of [
      ...(folder ? [['Folderish', []] as const] : []),
      ...facetSchemas.entries(),
    ]) {
      if (!facetList.some((item) => nameOf(item) === facet))
        facetList.push({ name: facet, schemas: brought });
    }
    if (properties.length > 0) {
      const own = {
        name: schema,
        prefix,
        '@prefix': prefix,
        fields: Object.fromEntries(
          properties.map((property) => [property.name, described(property)]),
        ),
      };
      const at = schemas.findIndex((item) => nameOf(item) === schema);
      if (at >= 0) schemas[at] = own;
      else schemas.push(own);
    }
    writeJson(tree, modelJson, current);
    written.push(modelJson);
  }

  // The heading of the schema's section in the Properties panel, which a type with no `metadata`
  // layout generates: `layout.schema.<schema>`, by the schema's name, else the name made readable,
  // "Damageclaim" (layout-v2.md, section 1). From the type's name; a text the kit gave is kept. A
  // schema added to the type is named apart from the type's first: `vehicledeal_docs` of
  // VehicleDeal, "Vehicle deal docs", for the person to name otherwise.
  const heading = `layout.schema.${schema}`;
  const headingText = !addsSchema
    ? humanize(type)
    : schema.startsWith(`${type.toLowerCase()}_`)
      ? `${humanize(type)} ${schema.slice(type.length + 1).replace(/_/g, ' ')}`
      : humanize(schema);
  const keptHeading =
    properties.length > 0 && addLabels(tree, pkg, { [heading]: headingText }).length > 0;
  if (properties.length > 0) {
    written.push(`${pkg.config}/labels/en.json`);
    // labels/en.json is a file the app registry serves: named, if the component contributes the app.
    contributeApp(tree, pkg, { create: false });
  }

  await formatFiles(tree);

  return () => {
    console.log(`
Wrote the stand-in model, for a demo:

  ${written.join('\n  ')}

  Type:           ${addsSchema ? `${type}, a schema added to it, ${schema} (${prefix}:), ${properties.length} properties` : properties.length > 0 ? `${type}, schema ${schema} (${prefix}:), ${properties.length} properties${attachments ? ', and its attachments, files:files' : ''}` : writesType ? `${type}, ${folder ? 'a folder' : 'no schema of its own'}${attachments ? ', and its attachments, files:files' : ''}` : `${type}${facets.length > 0 || subtypes.length > 0 ? ', added to' : ', unchanged'}`}
${facets.length > 0 ? `  Facets:         ${facets.join(', ')}${versionable ? ', with the uid schema its versions are numbered in' : ''}\n` : ''}${subtypes.length > 0 ? `  Subtypes:       ${subtypes.join(', ')}, which its Create menu offers\n` : ''}
  Page provider:  ${pageProvider === undefined ? 'none' : search ? `${pageProvider}, of the search index, with the aggregates ${search.aggregates.map((aggregate) => aggregate.id).join(', ')}` : pageProvider}
${properties.length > 0 ? `  Heading:        ${heading} in labels/en.json, the Properties panel's heading for the schema${keptHeading ? ', its text kept as labels/en.json had it' : `, "${headingText}"`}\n` : ''}
${search ? `\nA queue on ${pageProvider} filters by these aggregates: give app-queue --facets, each by its id\nor by its property, ${search.aggregates.map((aggregate) => aggregate.property).join(',')}, which writes each facet and its name. A home's\nfigure may count one's buckets.\n` : ''}
Lay the type out against the content model beside it:

  ${generatorCommand('app-layout', pkg.root, [
    ['type', type],
    ['model', modelJson],
  ])}
  ${checkCommand(pkg.root, { model: modelJson })}

Nothing is installed: installing the package into a Nuxeo is the person's decision. Once it is,
export the server's own model with ${modelExportCommand()}, and use that.
`);
  };
}
