#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const baseline = `
import { CdkOverlayOrigin, ConnectedPosition } from '@angular/cdk/overlay';
import { MatAutocompleteSelectedEvent } from '@angular/material/autocomplete';
import { MatCheckboxChange } from '@angular/material/checkbox';
import { MatChipInputEvent } from '@angular/material/chips';
import { ErrorStateMatcher } from '@angular/material/core';
import { MatDatepickerInputEvent, MatDatepickerIntl } from '@angular/material/datepicker';
import { MatDialog, MatDialogConfig, MatDialogRef } from '@angular/material/dialog';
import { Sort } from '@angular/material/sort';
// Used, so the walk reaches every grandfathered name: an unused import publishes nothing.
export declare interface Baseline {
    a: CdkOverlayOrigin; b: ConnectedPosition; c: MatAutocompleteSelectedEvent;
    d: MatCheckboxChange; e: MatChipInputEvent; f: ErrorStateMatcher;
    g: MatDatepickerInputEvent<unknown>; h: MatDatepickerIntl; i: MatDialog;
    j: MatDialogConfig; k: MatDialogRef<unknown>; l: Sort;
}
`;

// Run the real CLI against a disposable built package. Only the build command is stubbed:
// these controls test declaration inspection and snapshot writes, not Angular compilation.
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'api-surface-selftest-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const scripts = join(root, 'scripts', 'beta-harness');
  const dist = join(root, 'dist', 'libs', 'platform');
  const docs = join(root, 'docs', 'api');
  for (const dir of [scripts, dist, docs]) mkdirSync(dir, { recursive: true });
  symlinkSync(
    join(import.meta.dirname, '..', '..', 'node_modules'),
    join(root, 'node_modules'),
    'junction',
  );
  const script = join(scripts, 'api-surface.mjs');
  copyFileSync(new URL('./api-surface.mjs', import.meta.url), script);
  writeFileSync(
    join(scripts, 'package-command.mjs'),
    `export function spawnToolSync() { return { status: 0 }; }\n`,
  );
  writeFileSync(
    join(dist, 'package.json'),
    JSON.stringify({
      name: '@nuxeo/satori-platform',
      exports: { '.': { types: './index.d.ts' } },
    }),
  );
  const declaration = join(dist, 'index.d.ts');
  const snapshot = join(docs, 'platform.api.md');
  const write = (source) =>
    writeFileSync(declaration, `${baseline}\n${source}\nexport { Fixture };\n`);
  const run = (args = []) =>
    spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: 'utf8' });
  // A second declaration file beside the entry point, reached only through a relative import.
  const writeLocal = (name, source) => writeFileSync(join(dist, name), source);
  write('declare class Fixture {}');
  const initial = run(['--update']);
  assert.equal(initial.status, 0, `${initial.stdout}${initial.stderr}`);
  return { write, writeLocal, run, snapshot };
}

for (const [module, name, alias, importKind] of [
  ['@angular/material/select', 'MatSelectChange', 'material', ''],
  ['@angular/cdk/drag-drop', 'CdkDragDrop', 'cdk', 'type '],
  ['@hylandsoftware/satori-ui', 'ButtonComponent', '$satori', ''],
]) {
  for (const args of [[], ['--update']]) {
    test(`rejects ${importKind}namespace ${module} ${name} ${args.join(' ')}`, (t) => {
      const { write, run, snapshot } = fixture(t);
      const before = readFileSync(snapshot, 'utf8');
      write(`
import ${importKind}* as ${alias} from '${module}';
declare class Fixture {
    static ɵcmp: i0.ɵɵComponentDeclaration<Fixture, "fixture", never, {}, {}, never, never, true, [typeof ${alias}.ImplementationOnly]>;
    change(event: ${alias}.${name}): void;
}
`);
      const result = run(args);
      assert.equal(result.status, 1, `${result.stdout}${result.stderr}`);
      assert.match(result.stderr, /A third-party component type is now part of the published API/);
      assert.ok(result.stderr.includes(`${module} ${name}`), result.stderr);
      assert.equal(readFileSync(snapshot, 'utf8'), before, 'must not absorb the forbidden type');
    });
  }
}

for (const [label, source] of [
  [
    'merged declarations',
    `interface Fixture { change(event: material.MatSelectChange): void; }
interface Fixture { label: string; }`,
  ],
  [
    'reachable helper',
    `interface Helper { change(event: material.MatSelectChange): void; }
interface Fixture { helper: Helper; }`,
  ],
]) {
  test(`rejects namespace references in ${label}`, (t) => {
    const { write, run, snapshot } = fixture(t);
    const before = readFileSync(snapshot, 'utf8');
    write(`import * as material from '@angular/material/select';\n${source}`);
    const result = run(['--update']);
    assert.equal(result.status, 1, `${result.stdout}${result.stderr}`);
    assert.ok(result.stderr.includes('@angular/material/select MatSelectChange'), result.stderr);
    assert.equal(readFileSync(snapshot, 'utf8'), before);
  });
}

for (const [label, source, key] of [
  [
    'reachable inline import',
    `declare class Fixture {
    change(event: import('@angular/material/select').MatSelectChange): void;
}`,
    '@angular/material/select MatSelectChange',
  ],
  [
    'reachable named import',
    `import { MatSelectChange } from '@angular/material/select';
declare class Fixture {
    change(event: MatSelectChange): void;
}`,
    '@angular/material/select MatSelectChange',
  ],
  [
    'renamed named import',
    `import { MatSelectChange as Change } from '@angular/material/select';
interface Fixture { change(event: Change): void; }`,
    '@angular/material/select MatSelectChange',
  ],
  [
    'wildcard re-export',
    `export * from '@angular/material/select';
declare class Fixture {}`,
    '@angular/material/select *',
  ],
  [
    'namespace re-export',
    `export * as material from '@angular/material/select';
declare class Fixture {}`,
    '@angular/material/select *',
  ],
  [
    'named re-export',
    `export { MatSelectChange } from '@angular/material/select';
declare class Fixture {}`,
    '@angular/material/select MatSelectChange',
  ],
  [
    'whole namespace (typeof material)',
    `import * as material from '@angular/material/select';
declare const Fixture: typeof material;`,
    '@angular/material/select *',
  ],
  [
    'whole inline module',
    `declare const Fixture: typeof import('@angular/material/select');`,
    '@angular/material/select *',
  ],
  [
    'namespace alias (export import X = ns.Y)',
    `import * as material from '@angular/material/select';
declare namespace Fixture { export import Change = material.MatSelectChange; }`,
    '@angular/material/select MatSelectChange',
  ],
  [
    'import-equals require',
    `import material = require('@angular/material/select');
declare const Fixture: material.MatSelectChange;`,
    '@angular/material/select MatSelectChange',
  ],
]) {
  for (const args of [[], ['--update']]) {
    test(`rejects ${label} ${args.join(' ')}`, (t) => {
      const { write, run, snapshot } = fixture(t);
      const before = readFileSync(snapshot, 'utf8');
      write(source);
      const result = run(args);
      assert.equal(result.status, 1, `${result.stdout}${result.stderr}`);
      assert.ok(result.stderr.includes(key), result.stderr);
      assert.equal(readFileSync(snapshot, 'utf8'), before, 'must not absorb the forbidden type');
    });
  }
}

const localHelper = `import * as material from '@angular/material/select';
export interface Helper { change(event: material.MatSelectChange): void; }
export interface Good { label: string; }
export declare class Meta {
    static ɵcmp: i0.ɵɵComponentDeclaration<Meta, "meta", never, {}, {}, never, never, true, [typeof material.MatSelect]>;
}
`;

for (const [label, source] of [
  ['inline import of a local file', `interface Fixture { helper: import('./helper').Helper; }`],
  [
    'named import of a local file',
    `import { Helper } from './helper';
interface Fixture { helper: Helper; }`,
  ],
  [
    'namespace import of a local file',
    `import * as local from './helper';
interface Fixture { helper: local.Helper; }`,
  ],
]) {
  for (const args of [[], ['--update']]) {
    test(`rejects a forbidden type reached through ${label} ${args.join(' ')}`, (t) => {
      const { write, writeLocal, run, snapshot } = fixture(t);
      const before = readFileSync(snapshot, 'utf8');
      writeLocal('helper.d.ts', localHelper);
      write(source);
      const result = run(args);
      assert.equal(result.status, 1, `${result.stdout}${result.stderr}`);
      assert.ok(result.stderr.includes('@angular/material/select MatSelectChange'), result.stderr);
      assert.equal(readFileSync(snapshot, 'utf8'), before, 'must not absorb the forbidden type');
    });
  }
}

for (const [label, helper, source, key] of [
  [
    'a wildcard re-export one file down the re-export chain',
    `export * from '@angular/material/select';\n`,
    `export * from './helper';\ndeclare class Fixture {}`,
    '@angular/material/select *',
  ],
  [
    'a wildcard re-export behind export type *',
    `export * from '@angular/material/select';\n`,
    `export type * from './helper';\ndeclare class Fixture {}`,
    '@angular/material/select *',
  ],
  [
    "a helper's wildcard re-export, named inline",
    `export * from '@angular/material/select';\n`,
    `interface Fixture { change: import('./helper').MatSelectChange; }`,
    '@angular/material/select MatSelectChange',
  ],
  [
    "a helper's wildcard re-export, named through a namespace import",
    `export * from '@angular/material/select';\n`,
    `import * as local from './helper';\ninterface Fixture { change: local.MatSelectChange; }`,
    '@angular/material/select MatSelectChange',
  ],
  [
    "a helper's namespace re-export",
    `export * as material from '@angular/material/select';\n`,
    `declare const Fixture: typeof import('./helper').material;`,
    '@angular/material/select *',
  ],
  [
    "a helper's namespace re-export, member named through a namespace import",
    `export * as material from '@angular/material/select';\n`,
    `import * as local from './helper';\ninterface Fixture { change: local.material.MatSelectChange; }`,
    '@angular/material/select MatSelectChange',
  ],
  [
    "a helper's namespace re-export, member named inline",
    `export * as material from '@angular/material/select';\n`,
    `interface Fixture { change: import('./helper').material.MatSelectChange; }`,
    '@angular/material/select MatSelectChange',
  ],
  [
    "a helper's wildcard re-export, named through a named import",
    `export * from '@angular/material/select';\n`,
    `import { MatSelectChange } from './helper';\ninterface Fixture { change: MatSelectChange; }`,
    '@angular/material/select MatSelectChange',
  ],
  [
    "a helper's wildcard re-export, re-exported by name",
    `export * from '@angular/material/select';\n`,
    `export { MatSelectChange } from './helper';\ndeclare class Fixture {}`,
    '@angular/material/select MatSelectChange',
  ],
  [
    "a helper's named re-export",
    `export { MatSelectChange } from '@angular/material/select';\n`,
    `interface Fixture { change: import('./helper').MatSelectChange; }`,
    '@angular/material/select MatSelectChange',
  ],
]) {
  for (const args of [[], ['--update']]) {
    test(`rejects ${label} ${args.join(' ')}`, (t) => {
      const { write, writeLocal, run, snapshot } = fixture(t);
      const before = readFileSync(snapshot, 'utf8');
      writeLocal('helper.d.ts', helper);
      write(source);
      const result = run(args);
      assert.equal(result.status, 1, `${result.stdout}${result.stderr}`);
      assert.ok(result.stderr.includes(key), result.stderr);
      assert.equal(readFileSync(snapshot, 'utf8'), before, 'must not absorb the forbidden type');
    });
  }
}

for (const args of [[], ['--update']]) {
  test(`rejects a type between quoted comment delimiters ${args.join(' ')}`, (t) => {
    const { write, run, snapshot } = fixture(t);
    const before = readFileSync(snapshot, 'utf8');
    write(`import { MatSelectChange } from '@angular/material/select';
type Fixture = "/*" | MatSelectChange | "*/";`);
    const result = run(args);
    assert.equal(result.status, 1, `${result.stdout}${result.stderr}`);
    assert.ok(result.stderr.includes('@angular/material/select MatSelectChange'), result.stderr);
    assert.equal(readFileSync(snapshot, 'utf8'), before, 'must not absorb the forbidden type');
  });
}

test('allows a selective re-export from a file that also forwards a third-party module', (t) => {
  const { write, writeLocal, run } = fixture(t);
  writeLocal(
    'helper.d.ts',
    `export interface Good { label: string; }\nexport * from '@angular/material/select';\n`,
  );
  write(`export { Good } from './helper';\ndeclare class Fixture {}`);
  for (const args of [['--update'], []]) {
    const result = run(args);
    assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
  }
});

for (const [label, source] of [
  [
    'a clean member of a local file',
    `import { Good } from './helper';
interface Fixture { helper: Good; }`,
  ],
  [
    'a local file whose only third-party use is metadata',
    `import { Meta } from './helper';
interface Fixture { meta: Meta; }`,
  ],
]) {
  test(`allows ${label}`, (t) => {
    const { write, writeLocal, run } = fixture(t);
    writeLocal('helper.d.ts', localHelper);
    write(source);
    for (const args of [['--update'], []]) {
      const result = run(args);
      assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
    }
  });
}

for (const [label, source] of [
  [
    'one clean member of a local namespace',
    `import * as material from '@angular/material/select';
declare namespace Helpers {
    interface Good { label: string; }
    interface Bad { event: material.MatSelectChange; }
}
interface Fixture { helper: Helpers.Good; }`,
  ],
  [
    'helper name used only as a member name',
    `import * as material from '@angular/material/select';
interface Helper { change(event: material.MatSelectChange): void; }
interface Fixture { Helper: string; }`,
  ],
  [
    'helper name shadowed by a type parameter',
    `import * as material from '@angular/material/select';
interface Helper { change(event: material.MatSelectChange): void; }
interface Fixture<Helper> { value: Helper; }`,
  ],
  [
    'namespace-looking string literal',
    `import * as material from '@angular/material/select';
type Fixture = "material.MatSelectChange";`,
  ],
  [
    'multi-line metadata-only',
    `import * as material from '@angular/material/select';
declare class Fixture {
    static ɵcmp: i0.ɵɵComponentDeclaration<Fixture, "fixture", never, {
        "label": { "alias": "label"; "required": false; };
    }, {}, never, never, true, [typeof material.MatSelect]>;
}`,
  ],
  [
    'unreachable helper',
    `import * as material from '@angular/material/select';
interface Helper { change(event: material.MatSelectChange): void; }
declare class Fixture {}`,
  ],
  [
    'metadata-only',
    `import * as material from '@angular/material/select';
declare class Fixture {
    static ɵcmp: i0.ɵɵComponentDeclaration<Fixture, "fixture", never, {}, {}, never, never, true, [typeof material.MatSelect]>;
    static ɵfac: i0.ɵɵFactoryDeclaration<Fixture, [typeof material.MatSelect]>;
}`,
  ],
  [
    'named-import metadata-only',
    `import { MatSelect } from '@angular/material/select';
declare class Fixture {
    static ɵcmp: i0.ɵɵComponentDeclaration<Fixture, "fixture", never, {}, {}, never, never, true, [typeof MatSelect]>;
}`,
  ],
  [
    'inline-import metadata-only',
    `declare class Fixture {
    static ɵcmp: i0.ɵɵComponentDeclaration<Fixture, "fixture", never, {}, {}, never, never, true, [typeof import('@angular/material/select').MatSelect]>;
}`,
  ],
  [
    'grandfathered',
    `import * as material from '@angular/material/sort';
declare class Fixture {
    change(event: material.Sort): void;
}`,
  ],
  [
    'unrelated',
    `import * as customer from '@customer/components';
declare class Fixture {
    change(event: customer.Event): void;
}`,
  ],
]) {
  test(`allows ${label} namespace references`, (t) => {
    const { write, run } = fixture(t);
    write(source);
    for (const args of [['--update'], []]) {
      const result = run(args);
      assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
    }
  });
}
