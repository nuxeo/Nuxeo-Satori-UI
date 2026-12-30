#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
  write('declare class Fixture {}');
  const initial = run(['--update']);
  assert.equal(initial.status, 0, `${initial.stdout}${initial.stderr}`);
  return { write, run, snapshot };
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
    'metadata-only',
    `import * as material from '@angular/material/select';
declare class Fixture {
    static ɵcmp: i0.ɵɵComponentDeclaration<Fixture, "fixture", never, {}, {}, never, never, true, [typeof material.MatSelect]>;
    static ɵfac: i0.ɵɵFactoryDeclaration<Fixture, [typeof material.MatSelect]>;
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
