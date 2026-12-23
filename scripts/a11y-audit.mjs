#!/usr/bin/env node
/**
 * Launcher for the Hyland a11y Audit CLI (`@hylandsoftware/a11y-audit`) against this repository.
 *
 * Phase 3 of `docs/a11y-toolkit-harness-plan.md`. **Optional and local**: the deep, per-flow review
 * a developer runs for a feature, after the automatic `h.a11yCheck` observations. It is not part of
 * the evidence run, a git hook or CI.
 *
 *   npm run a11y:audit -- check                 what is missing, and the command that fixes it
 *   npm run a11y:audit -- new                   record and audit a flow (interactive, needs a display)
 *   npm run a11y:audit -- rerun  <ticket>       run an audit again, headless
 *   npm run a11y:audit -- export <ticket>       copy its report out of the repository
 *
 * `<ticket>` is the audit's slug: name the audit with the ticket id (`NXSAT-123`) in the wizard and
 * pass the same id here. The CLI lowercases it.
 *
 * ## What it decides, and why (Phase 0 and 3 findings, 2026-12-23)
 *
 * - **Runs under Node 26 in its own process.** The CLI declares `>=26 <27`; this repository is
 *   pinned to Node 24 (Angular 22 refuses 26). It is found by explicit path, never by whatever
 *   `node` the shell has, and is never installed into the repository (`package.json`, lockfile).
 * - **No Claude unless asked.** The CLI's refine and troubleshoot steps send the recorded flow to
 *   Claude Code, and `--ai-fixes` sends source excerpts. Both are off by default here: `--with-claude`
 *   and `--ai-fixes` are explicit. (The CLI's own `demo` is scripted and spends nothing; real audits
 *   are not.)
 * - **Generic mode, this repository.** `--mode generic --repo <root>`, so it never mistakes this
 *   repository for hxp-frontend-apps.
 * - **Starts nothing.** The app and Nuxeo must already be up (`npm run beta:backend`,
 *   `npx nx serve nuxeo-ui`); `check` says so. It never touches Docker or a dev server.
 * - **Export never copies the session.** `.a11y-audit/<slug>/auth.json` holds the signed-in
 *   session. Only the `report/` folder leaves the repository, to
 *   `$AGENTIC_UI_EVIDENCE_DIR/a11y-audit/<ticket>/<timestamp>/`, like other evidence.
 *
 * Exit codes: 0 done, 1 the CLI failed, 2 a precondition is not met (nothing was run).
 */

import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REQUIRED_MAJOR = 26;
export const PACKAGE = '@hylandsoftware/a11y-audit';
export const INSTALL = `nvm use ${REQUIRED_MAJOR} && npm i -g ${PACKAGE} --@hylandsoftware:registry=https://npm.pkg.github.com (needs a read:packages token in your npm config)`;
export const COMMANDS = ['check', 'new', 'rerun', 'export'];

/** Audit slugs become folder names and CLI arguments: ids only, so `../x` cannot escape. */
export function slugFor(ticket) {
  if (typeof ticket !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(ticket)) return null;
  return ticket.toLowerCase();
}

/**
 * The arguments for the CLI. Pure, so the decisions about what it may do are testable.
 *
 * @param {'new' | 'rerun'} command
 * @param {{ slug?: string, repo: string, withClaude?: boolean, aiFixes?: boolean, headed?: boolean }} o
 */
export function buildCliArgs(
  command,
  { slug, repo, withClaude = false, aiFixes = false, headed = false },
) {
  /** @type {string[]} */
  const args = [];
  if (command === 'rerun') args.push('rerun', '--feature', slug ?? '', '--ci');
  // `new` has no `--feature`: with one the CLI resumes an audit instead of creating it.
  args.push('--repo', repo, '--mode', 'generic');
  if (!withClaude) args.push('--no-claude');
  if (aiFixes) args.push('--ai-fixes');
  if (headed) args.push('--headed');
  return args;
}

/**
 * Find a Node 26: an explicit override, the running one, nvm's, then the one on `PATH`.
 *
 * @param {object} io replaced by the self-test
 * @returns {{ node: string, how: string } | null}
 */
export function findNode26({
  env = process.env,
  execPath = process.execPath,
  version = process.version,
  readDir = (d) => readdirSync(d),
  isFile = (p) => existsSync(p),
  exe = process.platform === 'win32' ? 'node.exe' : 'node',
  nodeVersion = (nodePath) => {
    const r = spawnSync(nodePath, ['--version'], { encoding: 'utf8' });
    return r.status === 0 ? r.stdout.trim() : null;
  },
} = {}) {
  const major = (v) => Number(String(v).replace(/^v/, '').split('.')[0]);
  if (env['A11Y_AUDIT_NODE']) {
    // An override is trusted only after it says it is Node 26. Existing is not enough: pointing it at
    // Node 24 would label that "Node 26" and run the CLI on a runtime it does not support.
    const given = env['A11Y_AUDIT_NODE'];
    if (!isFile(given)) return null;
    return major(nodeVersion(given) ?? '') === REQUIRED_MAJOR
      ? { node: given, how: 'A11Y_AUDIT_NODE' }
      : null;
  }
  if (major(version) === REQUIRED_MAJOR) return { node: execPath, how: 'the running Node' };
  const nvmRoot = join(env['NVM_DIR'] ?? join(homedir(), '.nvm'), 'versions', 'node');
  try {
    const found = readDir(nvmRoot)
      .filter((d) => major(d) === REQUIRED_MAJOR)
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    for (const d of found) {
      const node = join(nvmRoot, d, 'bin', 'node');
      if (isFile(node)) return { node, how: `nvm ${d}` };
    }
  } catch {
    /* no nvm */
  }
  for (const dir of (env['PATH'] ?? '').split(delimiter).filter(Boolean)) {
    const candidate = join(dir, exe);
    const v = nodeVersion(candidate);
    if (v && major(v) === REQUIRED_MAJOR) return { node: candidate, how: 'PATH' };
  }
  return null;
}

/**
 * The CLI's JavaScript entry, from the installed package's own `bin` field.
 *
 * Not the extensionless `a11y-audit` next to Node: that is a symlink to the script on macOS and
 * Linux but a shell shim on Windows (with `a11y-audit.cmd`), and running a shim as JavaScript fails
 * to parse. The package sits under the global prefix, at `<prefix>/lib/node_modules` on macOS and
 * Linux and `<prefix>/node_modules` on Windows, where Node lives in the prefix itself. The Windows
 * layout is from npm's documentation and has not been run.
 *
 * @param {string} node
 * @param {object} [io] replaced by the self-test
 * @returns {string | null}
 */
export function findCli(
  node,
  { isFile = (p) => existsSync(p), readJson = (p) => JSON.parse(readFileSync(p, 'utf8')) } = {},
) {
  const prefixBin = dirname(node);
  const packageDirs = [
    join(dirname(prefixBin), 'lib', 'node_modules', PACKAGE),
    join(prefixBin, 'node_modules', PACKAGE),
  ];
  for (const dir of packageDirs) {
    const manifest = join(dir, 'package.json');
    if (!isFile(manifest)) continue;
    try {
      const bin = readJson(manifest).bin;
      const rel = typeof bin === 'string' ? bin : bin?.['a11y-audit'];
      if (typeof rel !== 'string') continue;
      const entry = resolve(dir, rel);
      if (isFile(entry)) return entry;
    } catch {
      /* unreadable manifest: try the next prefix layout */
    }
  }
  return null;
}

/**
 * Copy `.a11y-audit/<slug>/report/` to `<dest>`, and nothing else from the audit folder.
 *
 * @returns {{ ok: true, to: string, files: number } | { ok: false, reason: string }}
 */
export function exportReport({ repo, slug, dest, now = () => new Date() }) {
  const report = join(repo, '.a11y-audit', slug, 'report');
  if (!existsSync(report) || !statSync(report).isDirectory()) {
    return {
      ok: false,
      reason: `no report at ${report}; run the audit first (npm run a11y:audit -- new)`,
    };
  }
  const stamp = now().toISOString().replace(/[:.]/g, '-');
  const to = join(dest, slug, stamp);
  cpSync(report, to, { recursive: true });
  const count = (d) =>
    readdirSync(d, { withFileTypes: true }).reduce(
      (n, e) => n + (e.isDirectory() ? count(join(d, e.name)) : 1),
      0,
    );
  return { ok: true, to, files: count(to) };
}

/** Where evidence goes: the same root the harness uses. */
export function evidenceRoot(env = process.env) {
  return env['AGENTIC_UI_EVIDENCE_DIR'] ?? join(homedir(), 'Desktop', 'agentic-ui-evidence');
}

async function reachable(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4000), redirect: 'manual' });
    return res.status > 0 && res.status < 500;
  } catch {
    return false;
  }
}

/** What `check` reports: each line names what is missing and the exact fix. Pure of the network. */
export function problems({ node, cli, app, backend, appUrl }) {
  const out = [];
  if (!node) out.push(`Node ${REQUIRED_MAJOR} not found. Fix: nvm install ${REQUIRED_MAJOR}`);
  else if (!cli) out.push(`${PACKAGE} not installed next to ${node}. Fix: ${INSTALL}`);
  if (!app)
    out.push(
      `The app is not answering at ${appUrl}. Fix: npx nx serve nuxeo-ui (in another terminal)`,
    );
  if (!backend) out.push('Nuxeo is not answering. Fix: npm run beta:backend');
  return out;
}

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

async function main(argv) {
  const [command, ...rest] = argv;
  const flags = new Set(rest.filter((a) => a.startsWith('--')));
  const ticket = rest.find((a) => !a.startsWith('--'));
  if (!COMMANDS.includes(command ?? '')) {
    console.error(
      `usage: npm run a11y:audit -- <${COMMANDS.join('|')}> [ticket] [--with-claude] [--ai-fixes] [--headed]`,
    );
    return 2;
  }

  const found = findNode26();
  const cli = found ? findCli(found.node) : null;

  if (command === 'export') {
    const slug = slugFor(ticket);
    if (!slug) {
      console.error('export needs a ticket id such as NXSAT-123 (letters, digits, - and _ only)');
      return 2;
    }
    const r = exportReport({ repo: ROOT, slug, dest: join(evidenceRoot(), 'a11y-audit') });
    if (!r.ok) {
      console.error(r.reason);
      return 2;
    }
    console.log(
      `exported ${r.files} file(s) to ${r.to}\n(the signed-in session stays in .a11y-audit/ and is not copied)`,
    );
    return 0;
  }

  const appUrl = process.env['APP_URL'] ?? 'http://localhost:4200';
  const nuxeoUrl = process.env['NUXEO_URL'] ?? 'http://localhost:8080';
  const [app, backend] = await Promise.all([
    reachable(appUrl),
    reachable(`${nuxeoUrl}/nuxeo/login.jsp`),
  ]);
  const missing = problems({ node: found?.node ?? null, cli, app, backend, appUrl });

  if (command === 'check') {
    console.log(`Node ${REQUIRED_MAJOR}: ${found ? `${found.node} (${found.how})` : 'not found'}`);
    console.log(`${PACKAGE}: ${cli ?? 'not installed'}`);
    console.log(`app ${appUrl}: ${app ? 'answering' : 'not answering'}`);
    console.log(`Nuxeo ${nuxeoUrl}: ${backend ? 'answering' : 'not answering'}`);
    for (const m of missing) console.log(`  MISSING ${m}`);
    return missing.length ? 2 : 0;
  }

  if (missing.length) {
    for (const m of missing) console.error(`precondition not met: ${m}`);
    return 2;
  }

  const slug = command === 'rerun' ? slugFor(ticket) : undefined;
  if (command === 'rerun' && !slug) {
    console.error(
      "rerun needs the audit's ticket id such as NXSAT-123 (letters, digits, - and _ only)",
    );
    return 2;
  }
  const args = buildCliArgs(command, {
    slug,
    repo: ROOT,
    withClaude: flags.has('--with-claude'),
    aiFixes: flags.has('--ai-fixes'),
    headed: flags.has('--headed'),
  });
  if (command === 'new') {
    console.log(
      `Recording needs a display and your hands. In the wizard: name the audit with the ticket id (NXSAT-123),\n` +
        `choose the app URL ${appUrl}, sign in as your Nuxeo user in the window that opens, then use the feature.\n` +
        `Claude steps are ${flags.has('--with-claude') ? 'ON' : 'off'} (--with-claude to enable). Starting a11y-audit...\n`,
    );
  }
  // Node 26 first on PATH too, so anything the CLI starts through `#!/usr/bin/env node` is 26 as well.
  const env = {
    ...process.env,
    PATH: `${dirname(found.node)}${delimiter}${process.env['PATH'] ?? ''}`,
  };
  const child = spawn(found.node, [cli, ...args], { cwd: ROOT, env, stdio: 'inherit' });
  return await new Promise((done) => {
    child.on('error', (err) => {
      console.error(`could not start the CLI: ${err.message}`);
      done(1);
    });
    child.on('exit', (code) => done(code ?? 1));
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(await main(process.argv.slice(2)));
}
