#!/usr/bin/env node
/**
 * The mechanisable part of a pre-PR review.
 *
 *   node scripts/pre-pr-review.mjs            # the whole working tree's changed files
 *   node scripts/pre-pr-review.mjs --base <ref>
 *   node scripts/pre-pr-review.mjs --all      # every file, not just the diff
 *
 * ## Why these checks and not others
 *
 * Built from the reviewer findings on the PR Review analysis page, classified by *why* they were
 * missed rather than what they were. The distribution said something useful: almost none were
 * logic errors. In every case the author understood the problem and wrote code that solved it,
 * and what went wrong was the gap between what the code does and what the author believed it
 * does — invisible from the inside, because the belief is what produced the code.
 *
 * So the checks worth automating are the ones that **compare two artifacts** rather than
 * inspect one. Three classes are mechanisable that way and are implemented here:
 *
 *   silent-failure    an error path that reports success
 *   broken-reference  a link or path that does not resolve
 *   false-claim       (partly) docs naming a command or file that does not exist
 *
 * Three runtime constructions are checked as well, on the lines a branch adds. They were found
 * by mining every Copilot inline review comment on the repository's pull requests, and are
 * described above `prototypeLookup` below:
 *
 *   prototype-lookup  a plain-object dictionary read with a key the program did not choose
 *   joined-id         an id joined from parts that may contain its separator
 *   write-cut-off     a user-requested write piped through `takeUntilDestroyed`
 *
 * The other classes — `proxy-check`, `unenforced-guarantee`, `stale-prose`, and the runtime
 * bug hunt (late answers, per-item state, partial failure, …) — need judgement and
 * live in `.cursor/skills/pre-pr-review/SKILL.md`. They are the majority, which is worth
 * stating plainly: **a green run here is not a review.** It clears the floor so a reader spends
 * their attention on the three classes a grep cannot see.
 *
 * Per-class counts are deliberately not repeated here; the ones that were had already gone
 * stale against the page. `npm run review:analysis -- stats` reads them from the record.
 */

import { readFileSync, existsSync, statSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';

const repoRoot = resolve(import.meta.dirname, '..');
const argv = process.argv.slice(2);
const arg = (n) => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : null);
const base = arg('base') ?? 'origin/main';
const all = argv.includes('--all');

/** @type {{file:string,line:number,rule:string,message:string}[]} */
const findings = [];
const report = (file, line, rule, message) => findings.push({ file, line, rule, message });

/**
 * Fail closed, and say what git said.
 *
 * This used to return `''` on any failure, which made every git error indistinguishable from
 * "nothing changed". A missing or mistyped `--base` made both `merge-base` and the diff fail,
 * and an otherwise clean tree was reported as a passing zero-file review — the checker's most
 * reassuring output produced by its inability to see any code at all.
 */
function git(args) {
  try {
    // A large branch's `diff -U0` runs to tens of megabytes; the default 1 MB buffer made it
    // fail with ENOBUFS, which this function then reported as a git failure.
    return execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8', maxBuffer: 1 << 30 });
  } catch (error) {
    const detail = String(error.stderr ?? '').trim() || error.message;
    console.error(`\ngit ${args.join(' ')} failed:\n  ${detail}\n`);
    process.exit(1);
  }
}

/**
 * `git` for the one question whose failure is itself an answer: two refs can legitimately have
 * no common ancestor, and the documented fallback below is to diff from `base` directly. Every
 * other call goes through `git` and stops the run.
 */
function gitOptional(args) {
  try {
    return execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8' });
  } catch {
    return '';
  }
}

/**
 * Only what *this* branch changed.
 *
 * `git diff <base>` reports files that differ in either direction, so once the base moves
 * ahead it lists other people's work too — the first run of this file reported three findings
 * in a file the branch had never touched, which is how a tool earns the reputation of being
 * noise. Diffing from the merge base asks the question that was meant: what did I change?
 */
const mergeBase = gitOptional(['merge-base', base, 'HEAD']).trim() || base;
/**
 * Untracked-but-not-ignored files, in both modes.
 *
 * Neither mode could see them: the diff modes read git diffs, which say nothing about a file
 * git has never heard of, and `--all` used bare `ls-files`, which lists the index. So a
 * newly authored script or document — the most likely place for a new defect, and the normal
 * state of a file until the moment it is staged — was reported as a clean tree. Same reason
 * and same call as `scripts/review-guardrails.mjs`, which learned this earlier.
 */
const untracked = () => git(['ls-files', '--others', '--exclude-standard']).split('\n');

const touched = (
  all
    ? [...git(['ls-files']).split('\n'), ...untracked()]
    : [
        ...git(['diff', '--name-only', `${mergeBase}..HEAD`, '--']).split('\n'),
        ...git(['diff', '--name-only', '--cached']).split('\n'),
        ...git(['diff', '--name-only']).split('\n'),
        ...untracked(),
      ]
)
  .map((f) => f.trim())
  .filter(Boolean)
  .filter((f, i, a) => a.indexOf(f) === i);

/**
 * Generated mirrors of `.cursor/`, which must not be reviewed.
 *
 * `.claude/` and `.agent/` are byte-identical copies produced by `mirror-agent-config.mjs`.
 * Scanning them reported every finding three times and attributed it to a file that is not the
 * source, so the fix a reader was sent to make would have been overwritten by the next sync.
 * Syncing the mirrors also drags 74 untouched files into the diff, which turned a focused
 * review into a wall — and a tool whose output is mostly noise is a tool whose output is
 * skimmed. Findings in a mirrored skill are reported against `.cursor/`, where they belong.
 */
const GENERATED = /^\.(claude|agent)\//;

const files = touched.filter(
  (f) =>
    !GENERATED.test(f) &&
    existsSync(resolve(repoRoot, f)) &&
    statSync(resolve(repoRoot, f)).isFile(),
);

/**
 * Markdown this change **removed or renamed away**.
 *
 * The line above drops anything that no longer exists, which is right for a scanner that
 * reads file contents and wrong for the link check: deleting `docs/x.md` breaks every link to
 * it, and all of those live in files this diff did not touch, so the run was clean while the
 * change it was judging had broken the tree. Deletions are the one case where the blast radius
 * is outside the diff, so when there are any, the link check widens to every tracked
 * Markdown file. That is affordable — a few hundred files, a regex each — and it is the only
 * way the rule can see what it claims to cover.
 */
const deletedMarkdown = touched.filter(
  (f) => f.endsWith('.md') && !existsSync(resolve(repoRoot, f)),
);
const linkScanFiles = deletedMarkdown.length
  ? [...git(['ls-files', '*.md']).split('\n'), ...untracked().filter((f) => f.endsWith('.md'))]
      .map((f) => f.trim())
      .filter((f) => f && existsSync(resolve(repoRoot, f)))
      .filter((f, i, a) => a.indexOf(f) === i)
  : files.filter((f) => f.endsWith('.md'));

const read = (f) => readFileSync(resolve(repoRoot, f), 'utf8');
const lineOf = (text, index) => text.slice(0, index).split('\n').length;

/**
 * One pass over the source producing two views, both the same length as the input so every
 * offset and line number is shared:
 *
 *   `code`   strings, template literals **and** comments blanked — what patterns run against
 *   `prose`  strings blanked, comments kept — what the rationale check reads
 *
 * Two views rather than one because the two questions are opposites, and every version that
 * tried to answer both from a single string was wrong in one direction or the other:
 *
 * - Raw source flagged this file's own documentation, which names the swallow pattern as an
 *   example. A checker that fires on its own prose is one people switch off. → blank strings.
 * - An apostrophe in a comment is not a quote. `// don't discard this` opened a quoted region
 *   that ran to the end of the file and hid every subsequent defect — in most prose. → track
 *   comment state.
 * - Keeping comment text in the matched view reintroduced the first problem. → blank comments
 *   in `code`.
 * - Reading raw text for the rationale check then meant a `//` **inside a string** counted as
 *   a comment, so `fetch('https://example').catch(() => {})` was excused by its own URL.
 *   → give the rationale check `prose`, where that `//` is blanked and real comments are not.
 * - Every quote outside a comment was a string opener, but a regex literal can contain one:
 *   `const pattern = /isn't/;` opened a region that swallowed the next `.catch(() => {})`.
 *   This file is itself full of `/…['"]…/`, so the rule was blind to its own neighbourhood.
 *   → lex regex literals too.
 *
 * Whether `/` starts a regex or divides is not decidable from one character, so the usual
 * heuristic is used: it is a regex when the previous significant character is one that cannot
 * end an expression (`(,=:[!&|?{};` or a line start), or the previous word is `return`,
 * `typeof`, `case` or `in`. Division always follows a value, so the two do not overlap in
 * practice. Escapes and character classes are tracked, because `/[/]/` and `/\//` both
 * contain a `/` that does not close the literal.
 */
function maskSource(text) {
  let code = '';
  let prose = '';
  let quote = null;
  let comment = null; // 'line' | 'block'
  let regex = null; // { inClass: boolean }

  /** Could a `/` here begin a regex literal rather than divide? */
  const regexCanStart = () => {
    const before = code.replace(/\s+$/, '');
    if (!before) return true;
    const last = before[before.length - 1];
    if ('(,=:[!&|?{};+-*%~^<>'.includes(last)) return true;
    return /\b(return|typeof|case|in|of|do|else|yield|await|void|delete)$/.test(before);
  };

  const both = (c) => {
    code += c;
    prose += c;
  };

  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];

    if (comment) {
      if (comment === 'line' && c === '\n') {
        comment = null;
        both(c);
        continue;
      }
      if (comment === 'block' && c === '*' && text[i + 1] === '/') {
        code += '  ';
        prose += '*/';
        i += 1;
        comment = null;
        continue;
      }
      code += c === '\n' ? c : ' ';
      prose += c;
      continue;
    }

    if (regex) {
      if (c === '\\') {
        code += '  ';
        prose += '  ';
        i += 1;
        continue;
      }
      if (c === '[') regex.inClass = true;
      else if (c === ']') regex.inClass = false;
      else if (c === '/' && !regex.inClass) {
        regex = null;
        both(c);
        continue;
      }
      const blank = c === '\n' ? c : ' ';
      code += blank;
      prose += blank;
      continue;
    }

    if (quote) {
      if (c === '\\') {
        code += '  ';
        prose += '  ';
        i += 1;
        continue;
      }
      if (c === quote) {
        quote = null;
        both(c);
        continue;
      }
      const blank = c === '\n' ? c : ' ';
      code += blank;
      prose += blank;
      continue;
    }

    if (c === '/' && (text[i + 1] === '/' || text[i + 1] === '*')) {
      comment = text[i + 1] === '/' ? 'line' : 'block';
      code += '  ';
      prose += c + text[i + 1];
      i += 1;
      continue;
    }
    if (c === '/' && regexCanStart()) {
      regex = { inClass: false };
      both(c);
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      quote = c;
      both(c);
      continue;
    }
    both(c);
  }
  return { code, prose };
}

// ---------------------------------------------------------------- silent-failure

/**
 * An error path that reports success.
 *
 * Five findings, and two of them were the *same* flaw in a sibling call that had been fixed
 * one round earlier — a `curl` in an upload helper and a `curl` in the remote-link POST. That
 * is the argument for a grep rather than a habit.
 */
function silentFailure(file) {
  const text = read(file);
  const { code, prose } = maskSource(text);

  // Shell and docs only. In JavaScript a `curl …` is inside a string, and the masking above
  // is what stops that being reported — but the command it documents is still worth checking
  // when it appears in a fenced block, which is how the skills ship theirs.
  //
  // Backslash continuations are joined first, by replacing the `\` and the newline with two
  // spaces. Two characters for two, so every offset survives and `lineOf` still reports the
  // line `curl` is on. Without it `[^\n]*` stopped at the first physical newline, and since a
  // real write is almost always wrapped — the upload helper in `fix-bug/SKILL.md` puts `-F` on
  // the next line — the check only ever saw the first line of the command it was judging.
  // Deleting that helper's `--fail-with-body` left `writes` false and the gate green.
  const joined = text.replace(/\\\n/g, '  ');
  const curls = /\.(sh|md|mdc)$/.test(file)
    ? [...joined.matchAll(/curl\s+(-[A-Za-z-]+\s+|--[a-z-]+(=\S+)?\s+)*[^\n]*/g)]
    : [];
  for (const m of curls) {
    const cmd = m[0];
    const writes = /-X\s*(POST|PUT|PATCH|DELETE)|(^|\s)(-F|--form|-d|--data)\b/.test(cmd);

    // `--fail`/`--fail-with-body` make curl itself exit non-zero. `-w '%{http_code}'` does
    // not: it only *prints* the status, so a write that returned 500 was classified as
    // guarded while the script sailed past it — the same shape of defect the rule exists to
    // catch, inside the rule. It counts only when something downstream tests the status.
    // Complete option tokens. `/--fail\b/` also matches `--fail-early`, because `\b` succeeds
    // before a hyphen — and `--fail-early` does not make an HTTP error fail, it only aborts a
    // multi-transfer run sooner, so a write carrying it alone was cleared.
    const failsHard = /(?:^|\s)(?:--fail|--fail-with-body|-[A-Za-z]*f[A-Za-z]*)(?=\s|$)/.test(cmd);

    // `%{http_code}` specifically, for both option spellings. A bare `--write-out` can emit
    // anything: `--write-out '%{url_effective}'` compared with `!=` used to read as an
    // HTTP-error guard, so a 500 passed.
    const printsStatus = /(?:-w|--write-out)[=\s]+['"]?[^'"\n]*%\{http_code\}/.test(cmd);

    // "Something downstream tests it" has to mean *this* variable, in *this* condition.
    // Two earlier attempts were too loose. The first looked for any test operator in the
    // following lines and cleared an unguarded write because the *next* command checked its
    // own status. The second required the variable and an operator to both appear, but
    // independently — so `echo "$status"` followed by `[ "$retry" -eq 1 ]` satisfied it. The
    // reference and the operator now have to sit inside one test expression.
    // The optional quote is load-bearing. `var=$(curl …)` was recognised but `var="$(curl …)"`
    // was not, and the quoted form is the one everything in this repo actually writes — so the
    // rule flagged two calls that capture `%{http_code}` and branch on it, which is the very
    // remedy its own message recommends. A checker that reports the recommended fix as a defect
    // is a checker whose output gets skimmed and then ignored.
    const captured = /(\w+)=["']?(?:\$\(|`)\s*$/.exec(joined.slice(0, m.index));
    const after = joined
      .slice(m.index + cmd.length)
      .split('\n')
      .slice(0, 6)
      .join('\n');
    let statusTested = false;
    if (printsStatus && captured !== null) {
      const ref = `\\$\\{?${captured[1]}\\}?`;
      const op = '(?:-eq|-ne|-ge|-gt|-lt|-le|==|!=|=~)';
      statusTested =
        new RegExp(
          `(?:\\[\\[?|\\btest\\b)[^\\n\\]]*(?:${ref}\\s*"?\\s*${op}|${op}\\s*"?\\s*${ref})`,
        ).test(after) || new RegExp(`\\bcase\\s+"?${ref}`).test(after);
    }

    if (writes && !failsHard && !statusTested) {
      report(
        file,
        lineOf(text, m.index),
        'silent-failure',
        'curl writes but cannot fail: `-s` exits 0 on HTTP 4xx/5xx. Add --fail-with-body, or capture %{http_code} and branch on it.',
      );
    }
  }

  // A rejection swallowed whole. An empty handler discards the reason as well as the failure.
  for (const m of code.matchAll(
    /\.catch\(\s*\(\s*\)\s*=>\s*(\{\s*\}|null|undefined|void 0)\s*\)/g,
  )) {
    const line = lineOf(code, m.index);
    // `prose`, not the raw text: a `//` inside a string is not a comment, and reading raw
    // source let `fetch('https://example').catch(() => {})` excuse itself with its own URL.
    const context = prose
      .split('\n')
      .slice(Math.max(0, line - 4), line)
      .join('\n');
    // A comment saying why is the difference between a decision and an oversight.
    if (!/\/\/|\/\*/.test(context)) {
      report(
        file,
        line,
        'silent-failure',
        'empty `.catch()` with no comment: the failure and its reason are both discarded. Handle it, or say in a comment why losing it is correct.',
      );
    }
  }
}

// ---------------------------------------------------------------- broken-reference

/**
 * A relative link that does not resolve. One finding, and it shipped in four places at once.
 *
 * Every relative target, not only the ones written `./` or `../`. The first version required
 * that prefix, which is the least common way to write a same-directory link: a plain
 * `[text](07-risks.md)` — the form the `AGENTS/` and `docs/` trees actually use — was never
 * checked at all, so the rule could not catch a broken link in the majority of the links it
 * claimed to cover.
 *
 * Excluded, because they are not paths this repo can resolve: anything with a URL scheme,
 * protocol-relative `//host`, root-relative `/path` (resolved by the docs site, not the
 * filesystem), and pure `#anchor` fragments.
 */
function brokenReference(file) {
  if (!file.endsWith('.md')) return;
  const text = read(file);
  for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    const raw = m[1];
    if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) continue; // http:, mailto:, tel:
    if (raw.startsWith('//') || raw.startsWith('/') || raw.startsWith('#')) continue;
    const target = resolve(repoRoot, dirname(file), raw.split('#')[0]);
    if (!existsSync(target)) {
      report(file, lineOf(text, m.index), 'broken-reference', `link does not resolve: ${raw}`);
    }
  }
}

// ---------------------------------------------------------------- false-claim

/**
 * Docs naming something that does not exist.
 *
 * Partial cover for `false-claim`: it cannot tell whether prose is *true*, but it can tell
 * whether the command it tells you to run is real. Four findings were claims contradicted by
 * the tree, including a PR body citing a file that had never been changed.
 */
let pkgScripts = null;

/** npm options that take no value, so the next word is still a candidate script name. */
const NPM_FLAG_OPTIONS = new Set([
  '-s',
  '--silent',
  '-q',
  '--quiet',
  '-d',
  '--verbose',
  '--if-present',
  '--ignore-scripts',
  '--foreground-scripts',
  '--json',
  '--parseable',
]);
/** npm options that take the next word as their value when written without `=`. */
const NPM_VALUE_OPTIONS = new Set([
  '--script-shell',
  '--loglevel',
  '--userconfig',
  '--registry',
  '--cache',
]);
/** npm options that change which `package.json` the script is looked up in. */
const NPM_MANIFEST_OPTIONS = new Set([
  '-w',
  '--workspace',
  '-ws',
  '--workspaces',
  '--include-workspace-root',
  '--prefix',
  '-C',
]);

/**
 * The script name in the words after `npm run`, skipping the options before it —
 * `--silent config:dev`, `--registry https://r.example test`.
 *
 * Returns `null`, so the command goes unchecked, for an option that points npm at another
 * manifest — this check reads only the root `package.json` — and for an option it does not
 * recognise. Guessing an unknown option's arity would either name the wrong word as the script or
 * skip past a missing one, and npm's own option table is not a dependency of this repository.
 */
function npmRunScript(words) {
  const tokens = words.split(/\s+/).filter(Boolean);
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (!token.startsWith('-')) return /^[a-z0-9:._-]+/i.exec(token)?.[0] ?? null;
    const name = token.split('=')[0];
    if (NPM_MANIFEST_OPTIONS.has(name)) return null;
    if (NPM_FLAG_OPTIONS.has(token)) continue;
    if (token.includes('=') && (NPM_FLAG_OPTIONS.has(name) || NPM_VALUE_OPTIONS.has(name)))
      continue;
    if (NPM_VALUE_OPTIONS.has(token)) {
      i += 1;
      continue;
    }
    return null;
  }
  return null;
}

// Regression cases for the parser, run on every invocation so it cannot regress unnoticed.
for (const [words, want] of [
  ['beta:gate', 'beta:gate'],
  ['--silent config:dev -- --manifest x', 'config:dev'],
  ['--workspace docs test', null],
  ['--workspace=docs test', null],
  ['-w docs test', null],
  ['--workspaces test', null],
  ['--prefix=sub test', null],
  ['--loglevel=warn test', 'test'],
  ['--registry https://registry.example/ test', 'test'],
  ['--cache /tmp/npm-cache test', 'test'],
  ['--some-future-option value test', null],
  ['--some-future-option=value test', null],
  ['--json=false test', 'test'],
  ['beta:api -- --update', 'beta:api'],
  ['--silent', null],
]) {
  const got = npmRunScript(words);
  if (got !== want) {
    throw new Error(`pre-pr-review: npmRunScript(${JSON.stringify(words)}) is ${got}, not ${want}`);
  }
}

function falseClaim(file) {
  if (!/\.(md|mdc)$/.test(file)) return;
  const text = read(file);
  pkgScripts ??= Object.keys(JSON.parse(read('package.json')).scripts ?? {});

  for (const m of text.matchAll(/npm run((?:[ \t]+[^\s`'"|;&)]+)+)/gi)) {
    const script = npmRunScript(m[1]);
    if (script && !pkgScripts.includes(script)) {
      report(
        file,
        lineOf(text, m.index),
        'false-claim',
        `\`npm run ${script}\` is not a script in package.json`,
      );
    }
  }
  // The extension has to be the end of the path, not a prefix of it: without the boundary,
  // `…/proxy.parity.json` matched as far as `.js` and was then reported as a file that does not
  // exist, naming a path nobody had written. Anchored on a non-path character so a longer
  // extension is left to the next iteration rather than truncated into a false claim.
  for (const m of text.matchAll(
    /(?:^|[\s`(])(scripts\/[A-Za-z0-9/._-]+\.(?:mjs|sh|js))(?![A-Za-z0-9])/g,
  )) {
    if (!existsSync(resolve(repoRoot, m[1]))) {
      report(
        file,
        lineOf(text, m[1] ? m.index : 0),
        'false-claim',
        `references a file that does not exist: ${m[1]}`,
      );
    }
  }
}

// ---------------------------------------------------------------- runtime patterns

/**
 * Three runtime-bug shapes that Copilot review kept finding after every local gate was green,
 * mined from its inline comments across the repository (`AGENTS/08-bug-patterns.md` §33–§35
 * has the examples and the fix shapes). Each is a grep for a construction, not a proof of a bug,
 * so each one accepts a comment saying why the construction is safe here, the same way the empty
 * `.catch()` rule does: a decision written down is not an oversight.
 *
 *   prototype-lookup  a plain-object dictionary read with a key the program did not choose
 *   joined-id         an id or key built by joining values with a separator they may contain
 *   write-cut-off     a user-requested write piped through `takeUntilDestroyed`
 *
 * Only **added** lines are judged in the diff modes. These patterns already exist in older
 * code, and blaming a branch for a line it did not write is how a checker becomes noise; a
 * file the branch touched is not an invitation to audit all of it. `--all` judges every line.
 */
const RUNTIME_SOURCE = /\.(ts|mts|mjs|js)$/;
const NOT_RUNTIME = /(\.spec\.|\.test\.|\.stories\.|selftest|\.d\.ts$|(^|\/)e2e\/|-e2e\/)/;

/** Added line numbers per file since the merge base, or `null` (every line) for `--all`. */
const addedLines = (() => {
  if (all) return null;
  const map = new Map();
  let file = null;
  // The prefixes are forced because the parser below needs `+++ b/…`. Left to the user's
  // config, `diff.noprefix` or `diff.mnemonicPrefix` changed the header, no file was recorded,
  // and every rule judging added lines skipped every line of every tracked file.
  const diff = git([
    'diff',
    '-U0',
    '--no-color',
    '--no-ext-diff',
    '--src-prefix=a/',
    '--dst-prefix=b/',
    '--no-renames',
    mergeBase,
    '--',
  ]);
  for (const line of diff.split('\n')) {
    const header = /^\+\+\+ (?:b\/(.*)|\/dev\/null)$/.exec(line);
    if (header) {
      file = header[1] ?? null;
      if (file && !map.has(file)) map.set(file, new Set());
      continue;
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (hunk && file) {
      const start = Number(hunk[1]);
      const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
      for (let n = start; n < start + count; n += 1) map.get(file).add(n);
    }
  }
  // Fail closed: a file git says gained lines must have had its header parsed, or it would be
  // judged as unchanged. `--numstat` is the reference because it also lists the entries that
  // legitimately have no `+++` header — a binary update (`-`), and a mode-only change, pure
  // rename or empty new file (0 added) — and those must not abort the review. Both commands use
  // `--no-renames`, so a moved file is a deletion plus an addition in each.
  for (const row of git(['diff', '--numstat', '--no-renames', mergeBase, '--']).split('\n')) {
    const [added, , file] = row.split('\t');
    if (!file || !/^\d+$/.test(added) || Number(added) === 0) continue;
    if (existsSync(resolve(repoRoot, file)) && !map.has(file)) {
      console.error(
        `\npre-pr-review: the diff header for ${file} was not parsed; refusing to judge it.\n`,
      );
      process.exit(1);
    }
  }
  return map;
})();
const untrackedSet = new Set(untracked().map((f) => f.trim()));
/** Is this line one the change added? Untracked files are added whole. */
const isAdded = (file, line) =>
  addedLines === null || untrackedSet.has(file) || (addedLines.get(file)?.has(line) ?? false);

/** The comment text in the `count` lines above `line` (1-based), and on it. */
function commentsNear(prose, code, line, count) {
  const from = Math.max(0, line - 1 - count);
  const codeLines = code.split('\n').slice(from, line);
  return (
    prose
      .split('\n')
      .slice(from, line)
      // Comment text is what `prose` kept and `code` blanked.
      // A space is the same in both views, so keep it as a space rather than dropping it:
      // filtering it out turned "own key" into "ownkey" and no rationale ever matched.
      .map((text, i) => [...text].map((c, j) => ((codeLines[i] ?? '')[j] !== c ? c : ' ')).join(''))
      .join(' ')
  );
}

/**
 * A dictionary read with a key the program did not choose.
 *
 * `{}` inherits from `Object.prototype`, so `names[author]` for an author called `constructor`
 * is a function, `toString` is a function, and `__proto__` is an object — none of which is
 * `undefined`, so a `?? fallback` never runs. Seven PRs shipped this; on PR 875 a user named
 * `constructor` broke the comment thread's avatar initials.
 *
 * Collected: names declared as `Record<string, …>` or `{ [k: string]: … }` (including inside
 * `signal<…>`), and names initialised to `{}` — directly or as a signal's or input's initial
 * value. Flagged: a read of one of them with a
 * non-literal index, or a `key in name` test, on a line with no `Object.hasOwn` or
 * `hasOwnProperty`. A `Map`, or `Object.create(null)` at the declaration, is the fix. A member
 * read counts too (`config.labels[key]`), matched by the property name.
 *
 * It sees declarations **in the same file only**. PR 317 read `presales.presets[name]` in a
 * service whose `Record<string, …>` type was declared in another module, and this rule does not
 * flag it — the checklist item in the skill is what covers that case.
 */
function prototypeLookup(file) {
  if (!RUNTIME_SOURCE.test(file) || NOT_RUNTIME.test(file)) return;
  const text = read(file);
  const { code, prose } = maskSource(text);
  const dictionaries = new Set();
  for (const m of code.matchAll(
    /\b([A-Za-z_$][\w$]*)\s*[?!]?\s*(?::|=\s*(?:signal|computed|input|model)\s*)\s*<?\s*(?:Readonly\s*<\s*|Partial\s*<\s*)?(?:Record\s*<\s*string\b|\{\s*(?:readonly\s+)?\[\s*\w+\s*:\s*string\s*\])/g,
  )) {
    dictionaries.add(m[1]);
  }
  for (const m of code.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*\{\s*\}/g)) {
    dictionaries.add(m[1]);
  }
  // A signal or input whose initial value is `{}`, whatever its named type (PR 422:
  // `optionLabels = input<NxsFacetLabels>({})`).
  for (const m of code.matchAll(
    /\b([A-Za-z_$][\w$]*)\s*=\s*(?:signal|input|model)\s*(?:<[^;\n]*>)?\s*\(\s*\{\s*\}/g,
  )) {
    dictionaries.add(m[1]);
  }
  // A null-prototype declaration is the fix; do not report its reads. The binding is the name
  // right before the optional type annotation and the `=`: capturing the first word on the line
  // removed `const` or `private` instead, so the recommended fix still failed the rule. The
  // annotation may not cross a bracket, or `f(a: string) { const names: … =` captures `a`.
  for (const m of code.matchAll(
    /\b([A-Za-z_$][\w$]*)\s*[?!]?\s*(?::[^=;\n(){}]*)?=\s*Object\.create\(\s*null\s*\)/g,
  )) {
    dictionaries.delete(m[1]);
  }
  if (!dictionaries.size) return;
  const names = [...dictionaries].map((n) => n.replace(/\$/g, '\\$')).join('|');
  const lines = code.split('\n');
  const reads = new RegExp(
    `(?<![\\w$])(${names})(?:\\(\\))?(?:\\?\\.)?\\[(?!\\s*['"\`\\d])([^\\]\\n]+)\\](?!\\s*(?:=(?!=)|\\?\\?=|\\|\\|=))`,
    'g',
  );
  const inTest = new RegExp(
    `\\b([\\w$.]+)\\s+in\\s+(?:this\\.)?(${names})(?:\\(\\))?(?![\\w$])`,
    'g',
  );
  for (const [index, lineText] of lines.entries()) {
    const line = index + 1;
    if (!isAdded(file, line)) continue;
    if (/Object\.hasOwn\s*\(|hasOwnProperty/.test(lineText)) continue;
    const hits = [...lineText.matchAll(reads), ...lineText.matchAll(inTest)];
    if (!hits.length) continue;
    if (
      /prototype|own (key|propert)|closed (set|vocabulary)/i.test(
        commentsNear(prose, code, line, 3),
      )
    )
      continue;
    const hit = hits[0];
    report(
      file,
      line,
      'prototype-lookup',
      `\`${hit[0].trim()}\` reads a plain-object dictionary with a key the program did not choose; ` +
        '`constructor`, `toString` and `__proto__` resolve through Object.prototype. Use a Map, ' +
        '`Object.create(null)`, or guard with `Object.hasOwn` — or say in a comment why the keys are closed.',
    );
  }
}

/**
 * An id or key made by joining values with a separator they may themselves contain.
 *
 * `${name}#${n}` gives `a.txt#1` for the second `a.txt` *and* for a file called `a.txt#1`
 * (PR 875: removing one attachment removed the other); `${file}:${line}:${project}` merged
 * two parameterised tests registered at one line (PR 450). The id looks unique in every example
 * its author tried, because the examples did not contain the separator.
 *
 * Flagged: a template literal that is only interpolations and short separators, or an array
 * literal `.join('<sep>')`, in an id or key position — after `id:`/`key =`/`…Key:`, as the
 * argument to `.set/.get/.has/.add/.delete(`, or returned from a function named `…Key`/`…Id`.
 * `JSON.stringify([a, b])` is the fix. Encoding each part is only a fix when the encoding escapes
 * the separator, so it needs the rationale comment too.
 */
function joinedId(file) {
  if (!RUNTIME_SOURCE.test(file) || NOT_RUNTIME.test(file)) return;
  const text = read(file);
  const { code, prose } = maskSource(text);
  const rawLines = text.split('\n');
  // Separators are short runs of punctuation or `_`. `\w` includes `_`, so excluding it as a
  // word character missed `${a}_${b}`, which collides for `['a_b', 'c']` and `['a', 'b_c']`.
  const candidates = [
    ...[...text.matchAll(/`((?:\$\{[^{}`]+\}(?:_|[^\s\w`${}]){1,3})+\$\{[^{}`]+\})`/g)].map(
      (m) => ({
        index: m.index,
      }),
    ),
    ...[...text.matchAll(/\[[^\]\n]+\]\.join\(\s*(['"])(?:_|[^'"\w\s]){1,3}\1\s*\)/g)].map((m) => ({
      index: m.index,
    })),
  ];
  for (const { index } of candidates) {
    // A template literal or array inside a comment is prose, not code.
    if (code[index] !== text[index]) continue;
    const line = lineOf(text, index);
    if (!isAdded(file, line)) continue;
    // Nothing is exempt for what it contains. Whole-tuple `JSON.stringify([a, b])` is not a
    // candidate at all; a part serialised inside a join is (`${JSON.stringify(s)}:${a}:${b}` still
    // collides on `a` and `b`), and so is a part encoded with `encodeURIComponent`, which leaves
    // `-`, `.`, `_`, `~`, `!`, `*`, `'`, `(` and `)` alone. Those need the rationale comment below.
    const before = rawLines[line - 1].slice(0, index - text.lastIndexOf('\n', index - 1) - 1);
    const keyPosition =
      /\b(?:id|key|uid|\w+(?:Id|Key|ID))\s*[?!]?\s*[:=]/.test(before) ||
      /\.(?:set|get|has|add|delete)\(\s*$/.test(before) ||
      /\btrack\s/.test(before) ||
      (/\breturn\s*$/.test(before) &&
        /\b(?:function\s+\w*(?:Key|Id)\b|\w*(?:Key|Id)\s*\([^)]*\)\s*(?::[^{]+)?\{)/.test(
          rawLines.slice(Math.max(0, line - 12), line).join('\n'),
        ));
    if (!keyPosition) continue;
    if (
      /collision|collid|unambiguous|cannot contain|never contain|can.?t contain|separator/i.test(
        commentsNear(prose, code, line, 3),
      )
    )
      continue;
    report(
      file,
      line,
      'joined-id',
      'an id or key joined with a separator its parts may contain — two different tuples can ' +
        'produce one string. Use `JSON.stringify([...])` or a nested Map — or say in a comment why ' +
        'no part can contain the separator (an encoding that escapes it counts).',
    );
  }
}

/**
 * A write the user asked for, cancelled because the component that asked for it went away.
 *
 * `takeUntilDestroyed` is the repo's convention for every subscription, and it is right for a
 * read: nobody needs the answer once the view has gone. On a write it unsubscribes the chain —
 * a Save that stored its properties but never sent its tags, a multi-file upload that stopped
 * part way, a permission write whose confirming read never ran — and the error handler that
 * would have said so is detached with it. PR 875 (Properties panel), 871 (permissions screen),
 * 558 (publish dialog).
 *
 * Flagged: a statement whose observable source calls a write-named method (`save`, `update`,
 * `create`, `delete`, `remove`, `upload`, `add…`, `move`, `rename`, `replace`, `post`, `put`, …)
 * and pipes it through `takeUntilDestroyed`. The fix is to let the write run to its end — owned
 * by a root service, with a handler for the outcome once the view has gone — or to block
 * closing while it runs. A chain whose source hands the work to such an owner, passing it the
 * view's `destroyRef` or an `orphan…` handler, passes; so does a comment above the statement
 * that says how closing is handled (`destroy`, `close`, `cancel`, `outlive`, `orphan`).
 *
 * What it cannot see: writes owned by a child component that closing destroys (PR 871), and a
 * comment that is wrong — PR 558 explained `disableClose`, which browser navigation bypasses.
 */
const WRITE_CALL =
  /\.(?:save|update|create|delete|remove|upload|add[A-Z]\w*|add|attach|detach|trash|untrash|restore|purge|move|copy|replace|rename|publish|submit|send|post|put|patch|lock|unlock|grant|revoke|write|import|set[A-Z]\w*|block|unblock|share|unshare|approve|reject|follow|unfollow|subscribe[A-Z]\w*)\w*\s*\(/;

function writeCutOff(file) {
  if (!RUNTIME_SOURCE.test(file) || NOT_RUNTIME.test(file)) return;
  const text = read(file);
  const { code, prose } = maskSource(text);
  for (const m of code.matchAll(/\btakeUntilDestroyed\s*\(/g)) {
    // Walk back to the start of the chain: a `;` or a block brace at depth 0, an opening brace
    // that encloses us, or the second unmatched `(`/`[`. The first unmatched one is the `pipe(`
    // we are inside and is crossed; the next encloses the whole chain (`subs.add(x.pipe(…))`,
    // `switchMap(() => inner.pipe(…))`), so what precedes it is not this chain's source.
    let depth = 0;
    let start = 0;
    let crossed = 0;
    for (let i = m.index - 1; i >= 0; i -= 1) {
      const c = code[i];
      if (c === ')' || c === ']') depth += 1;
      else if (c === '(' || c === '[') {
        if (depth > 0) depth -= 1;
        else if (++crossed === 2) {
          start = i + 1;
          break;
        }
      } else if (c === '}') {
        if (depth === 0) {
          start = i + 1;
          break;
        }
        depth += 1;
      } else if (c === '{') {
        if (depth === 0) {
          start = i + 1;
          break;
        }
        depth -= 1;
      } else if (c === ';' && depth === 0) {
        start = i + 1;
        break;
      }
    }
    const head = code.slice(start, m.index);
    // Only the source of the chain: what comes before its first `.pipe(`.
    const source = head.slice(
      0,
      head.search(/\.pipe\s*\(/) === -1 ? head.length : head.search(/\.pipe\s*\(/),
    );
    const inner = head.slice(source.length);
    // A write can also be the inner observable of a flattening operator inside the pipe.
    const writes =
      WRITE_CALL.test(source) ||
      (/(?:switchMap|concatMap|mergeMap|exhaustMap)\s*\([^]*?=>[^]*?/.test(inner) &&
        WRITE_CALL.test(inner));
    if (!writes) continue;
    // Handed to an owner that is told the view's lifetime — `run(uid, work, this.destroyRef,
    // orphaned)` — is the fix itself: the view's subscription to the result is a read.
    if (/\bdestroyRef\b|orphan/i.test(source)) continue;
    const line = lineOf(code, m.index);
    if (!isAdded(file, line)) continue;
    const statementLine = lineOf(code, start + (head.length - head.trimStart().length));
    if (
      /destroy|outliv|cancel|clos|orphan|surviv/i.test(commentsNear(prose, code, statementLine, 4))
    )
      continue;
    report(
      file,
      line,
      'write-cut-off',
      'a user-requested write is piped through takeUntilDestroyed: closing the view cancels it ' +
        'part way and detaches its error handler. Let the write finish (owned by a root service, ' +
        'with a handler for the outcome after the view has gone) or block closing while it runs — ' +
        'and say in a comment above which.',
    );
  }
}

// ---------------------------------------------------------------- run

const scanned = files.filter(
  (f) => /\.(mjs|mts|js|ts|sh|md|mdc)$/.test(f) && !f.startsWith('node_modules/'),
);

// `brokenReference` runs over its own file set, because a deletion breaks links in files the
// diff never touched. See `linkScanFiles`.
const RUNS = [
  { check: silentFailure, over: scanned },
  { check: falseClaim, over: scanned },
  { check: brokenReference, over: linkScanFiles.filter((f) => !f.startsWith('node_modules/')) },
  { check: prototypeLookup, over: scanned },
  { check: joinedId, over: scanned },
  { check: writeCutOff, over: scanned },
];

for (const { check, over } of RUNS) {
  for (const f of over) {
    try {
      check(f);
    } catch (err) {
      report(f, 0, 'internal', `check ${check.name} threw: ${err.message}`);
    }
  }
}

console.log(
  `\npre-PR review — ${scanned.length} changed file(s) ${all ? 'across the whole tree' : `since ${mergeBase.slice(0, 8)}`}` +
    (deletedMarkdown.length
      ? `\n  ${deletedMarkdown.length} Markdown file(s) deleted, so links are checked across all ${linkScanFiles.length} tracked Markdown files\n`
      : '\n'),
);

if (findings.length) {
  const byRule = findings.reduce(
    (acc, f) => ({ ...acc, [f.rule]: [...(acc[f.rule] ?? []), f] }),
    {},
  );
  for (const [rule, list] of Object.entries(byRule)) {
    console.log(`  ${rule} — ${list.length}`);
    for (const f of list) console.log(`    ${f.file}:${f.line}\n      ${f.message}`);
    console.log('');
  }
}

console.log(
  findings.length
    ? `FAIL — ${findings.length} finding(s)\n`
    : 'pass — no mechanisable defect found\n',
);
console.log(
  '  This clears the floor; it is not a review. The three largest classes — proxy-check,\n' +
    '  unenforced-guarantee and stale-prose — need judgement, and are the majority of\n' +
    '  everything recorded. Work through the comparisons and the runtime bug hunt in\n' +
    '  .cursor/skills/pre-pr-review/SKILL.md on the diff against the PR base, before every push.\n',
);

process.exit(findings.length ? 1 : 0);
