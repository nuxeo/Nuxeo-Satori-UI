#!/usr/bin/env node
/**
 * Controls for `a11y-audit.mjs`, the launcher for the Audit CLI. Each decision that keeps a developer
 * safe has a case where it holds and a case where it must not. No CLI, browser or network is needed.
 *
 * Usage:  node scripts/a11y-audit.selftest.mjs
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildCliArgs,
  exportReport,
  findCli,
  findNode26,
  problems,
  slugFor,
} from './a11y-audit.mjs';

let passed = 0;
const failed = [];
function control(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ok    ${name}`);
  } catch (err) {
    failed.push(name);
    console.log(`  FAIL  ${name}\n        ${err instanceof Error ? err.message : err}`);
  }
}

console.log('a11y-audit launcher controls');

control('Claude steps are off unless --with-claude, and --ai-fixes only when asked', () => {
  assert.ok(buildCliArgs('new', { repo: '/r' }).includes('--no-claude'));
  assert.ok(!buildCliArgs('new', { repo: '/r', withClaude: true }).includes('--no-claude'));
  assert.ok(!buildCliArgs('new', { repo: '/r' }).includes('--ai-fixes'));
  assert.ok(buildCliArgs('new', { repo: '/r', aiFixes: true }).includes('--ai-fixes'));
  // asking for AI fixes does not switch the Claude steps on as a side effect
  assert.ok(buildCliArgs('new', { repo: '/r', aiFixes: true }).includes('--no-claude'));
});

control('generic mode and this repository are always passed', () => {
  const a = buildCliArgs('rerun', { slug: 'nxsat-1', repo: '/the/repo' });
  assert.deepEqual(a.slice(a.indexOf('--repo'), a.indexOf('--repo') + 4), [
    '--repo',
    '/the/repo',
    '--mode',
    'generic',
  ]);
});

control('new has no --feature (it would resume), rerun has --feature and --ci', () => {
  assert.ok(!buildCliArgs('new', { repo: '/r' }).includes('--feature'));
  const r = buildCliArgs('rerun', { slug: 'nxsat-1', repo: '/r' });
  assert.deepEqual(r.slice(0, 4), ['rerun', '--feature', 'nxsat-1', '--ci']);
});

control('ticket ids: valid ones lowercase, anything that could escape a folder is refused', () => {
  assert.equal(slugFor('NXSAT-123'), 'nxsat-123');
  for (const bad of ['../x', 'a/b', '', '-x', 'a b', 'x;rm', undefined, 'a'.repeat(65)]) {
    assert.equal(slugFor(bad), null, String(bad));
  }
});

const io = (over = {}) => ({
  env: { NVM_DIR: '/nvm' },
  version: 'v24.22.1',
  execPath: '/n24',
  nodeVersion: () => null,
  exe: 'node',
  ...over,
});

control('Node 26 is found: the running one, then nvm (highest), then PATH; never Node 24', () => {
  assert.equal(findNode26(io({ version: 'v26.1.0', execPath: '/n26' })).node, '/n26');
  const nvm = findNode26(
    io({ readDir: () => ['v24.22.1', 'v26.9.0', 'v26.15.1'], isFile: () => true }),
  );
  assert.equal(nvm.node, '/nvm/versions/node/v26.15.1/bin/node');
  const onPath = findNode26(
    io({
      readDir: () => ['v24.22.1'],
      isFile: () => false,
      nodeVersion: (p) => (p === '/p/node' ? 'v26.2.0' : 'v24.1.0'),
      env: { NVM_DIR: '/nvm', PATH: '/q:/p' },
    }),
  );
  assert.equal(onPath.how, 'PATH');
  assert.equal(
    findNode26(io({ readDir: () => ['v24.22.1', 'v25.2.0'], isFile: () => true })),
    null,
  );
});

control('an override must exist and must itself report Node 26', () => {
  const env = { A11Y_AUDIT_NODE: '/x/node' };
  assert.equal(findNode26(io({ env, isFile: () => false, nodeVersion: () => 'v26.1.0' })), null);
  const ok = findNode26(io({ env, isFile: () => true, nodeVersion: () => 'v26.1.0' }));
  assert.equal(ok.node, '/x/node');
  assert.equal(ok.how, 'A11Y_AUDIT_NODE');
});

control('an override that exists but is the wrong Node, or will not run, is refused', () => {
  const env = { A11Y_AUDIT_NODE: '/x/node' };
  for (const reported of ['v24.22.1', 'v25.2.0', 'v27.0.0', null, 'garbage']) {
    assert.equal(
      findNode26(io({ env, isFile: () => true, nodeVersion: () => reported })),
      null,
      String(reported),
    );
  }
});

control('on Windows the PATH lookup asks for node.exe, not node', () => {
  const asked = [];
  findNode26(
    io({
      readDir: () => [],
      env: { NVM_DIR: '/nvm', PATH: 'C:\\a' },
      exe: 'node.exe',
      nodeVersion: (p) => (asked.push(p), null),
    }),
  );
  assert.ok(asked.length && asked.every((p) => p.endsWith('node.exe')), asked.join(','));
});

const unixDir = '/p/lib/node_modules/@hylandsoftware/a11y-audit';
const winDir = '/p/bin/node_modules/@hylandsoftware/a11y-audit';
const have =
  (...files) =>
  (f) =>
    files.includes(f);
const manifest = (bin) => () => ({ bin });

control('the CLI entry comes from the package bin field, not the shim next to Node', () => {
  // macOS / Linux layout: <prefix>/lib/node_modules/<pkg>
  assert.equal(
    findCli('/p/bin/node', {
      isFile: have(`${unixDir}/package.json`, `${unixDir}/bin/a11y-audit.mjs`),
      readJson: manifest({ 'a11y-audit': 'bin/a11y-audit.mjs' }),
    }),
    `${unixDir}/bin/a11y-audit.mjs`,
  );
  // Windows layout: <prefix>/node_modules/<pkg>, with a shim named a11y-audit beside node.exe that
  // must never be returned
  const shim = '/p/bin/a11y-audit';
  const win = findCli('/p/bin/node.exe', {
    isFile: have(shim, `${winDir}/package.json`, `${winDir}/bin/a11y-audit.mjs`),
    readJson: manifest('bin/a11y-audit.mjs'),
  });
  assert.equal(win, `${winDir}/bin/a11y-audit.mjs`);
  assert.notEqual(win, shim);
});

control('no CLI is returned when the package, its bin or the file is missing or unreadable', () => {
  assert.equal(findCli('/p/bin/node', { isFile: () => false }), null);
  assert.equal(
    findCli('/p/bin/node', { isFile: have(`${unixDir}/package.json`), readJson: manifest({}) }),
    null,
  );
  assert.equal(
    findCli('/p/bin/node', {
      isFile: have(`${unixDir}/package.json`),
      readJson: manifest('bin/a11y-audit.mjs'),
    }),
    null,
    'the bin file does not exist',
  );
  assert.equal(
    findCli('/p/bin/node', {
      isFile: have(`${unixDir}/package.json`),
      readJson: () => {
        throw new Error('bad json');
      },
    }),
    null,
  );
});

control('every missing precondition is reported with its fix, and none when all is well', () => {
  const none = problems({ node: '/n', cli: '/c', app: true, backend: true, appUrl: 'u' });
  assert.deepEqual(none, []);
  const all = problems({ node: null, cli: null, app: false, backend: false, appUrl: 'http://x' });
  assert.equal(all.length, 3);
  assert.match(all[0], /nvm install 26/);
  assert.match(all[1], /nx serve nuxeo-ui/);
  assert.match(all[2], /beta:backend/);
  assert.match(
    problems({ node: '/n', cli: null, app: true, backend: true, appUrl: 'u' })[0],
    /a11y-audit not installed/,
  );
});

const repo = mkdtempSync(join(tmpdir(), 'a11y-audit-selftest-'));
const dest = mkdtempSync(join(tmpdir(), 'a11y-audit-dest-'));
const audit = join(repo, '.a11y-audit', 'nxsat-1');
mkdirSync(join(audit, 'report', 'site'), { recursive: true });
writeFileSync(join(audit, 'report', 'nxsat-1-a11y-report.html'), '<html></html>');
writeFileSync(join(audit, 'report', 'site', 'shot.png'), 'x');
writeFileSync(join(audit, 'auth.json'), '{"cookies":"SECRET-SESSION"}');
writeFileSync(join(audit, 'recording.spec.ts'), 'secret flow');

control('export copies the report and never the signed-in session or the recording', () => {
  const r = exportReport({
    repo,
    slug: 'nxsat-1',
    dest,
    now: () => new Date('2026-12-23T10:00:00Z'),
  });
  assert.equal(r.ok, true);
  assert.equal(r.files, 2);
  assert.ok(existsSync(join(r.to, 'nxsat-1-a11y-report.html')));
  assert.ok(existsSync(join(r.to, 'site', 'shot.png')));
  for (const leaked of ['auth.json', 'recording.spec.ts']) {
    assert.ok(!existsSync(join(r.to, leaked)), `${leaked} was copied`);
    assert.ok(!existsSync(join(r.to, '..', leaked)), `${leaked} was copied beside it`);
  }
  assert.ok(!readFileSync(join(r.to, 'nxsat-1-a11y-report.html'), 'utf8').includes('SECRET'));
});

control('export of an audit that has no report is refused, and creates nothing', () => {
  const r = exportReport({ repo, slug: 'nxsat-9', dest });
  assert.equal(r.ok, false);
  assert.match(r.reason, /run the audit first/);
  assert.ok(!existsSync(join(dest, 'nxsat-9')));
});

rmSync(repo, { recursive: true, force: true });
rmSync(dest, { recursive: true, force: true });
console.log(`\n${passed} control(s) passed, ${failed.length} failed`);
if (failed.length) {
  console.log(`failed: ${failed.join('; ')}`);
  process.exit(1);
}
