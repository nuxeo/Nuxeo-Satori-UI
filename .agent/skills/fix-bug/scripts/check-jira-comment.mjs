#!/usr/bin/env node
//
// Check a draft Jira comment before it is shown to the user and posted.
//
//   node check-jira-comment.mjs <comment.md>               check a file (use - for stdin)
//   node check-jira-comment.mjs --allow-long <issue.md>    same checks, no length limit (a sub-task
//                                                          or backend ticket description)
//   node check-jira-comment.mjs --self-test                prove the checks fire, and stay quiet on a good comment
//
// A Jira comment is read by QA, product and support. It must be short, in plain language,
// and free of the agent's working detail: commit hashes, local paths, branch names, gate
// numbers, harness files, timings, container names, model names and internal plan ids.
// The rules are in .cursor/skills/fix-bug/SKILL.md, Phase 7.5.
//
// Exit codes: 0 clean, 1 findings, 2 usage error.

import { readFileSync } from 'node:fs';

const MAX_LINES = 12; // non-empty lines
const MAX_CHARS = 1200;

/** Each rule: an id, what the reader should do instead, and a pattern tested per line. */
const RULES = [
  {
    id: 'commit-hash',
    advice: 'drop the commit hash; link the PR instead',
    // 7-40 hex characters with at least one digit, so plain words ("defaced") do not match.
    // A whole hex token only. A run bordered by a hyphen is a segment of a UUID (a prototype or
    // artifact link), not a commit, so it is not matched.
    test: (line) =>
      /(?<![0-9a-f-])(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}(?![0-9a-f-])/i.test(line),
  },
  {
    id: 'local-path',
    advice: 'drop the local machine path; say what the reader should open instead',
    test: (line) =>
      /(^|[\s(`'"])(~\/|\/Users\/|\/home\/|\/private\/|\/tmp\/|[A-Za-z]:\\Users\\)/.test(line) ||
      /\$(EVID|NX_[A-Z_]+|HOME|REPO_ROOT)\b/.test(line),
  },
  {
    id: 'branch-name',
    advice: 'drop the branch or worktree name; the PR link is enough',
    test: (line) =>
      /\b(feature|fix|chore|hotfix|release|integration|refs\/heads)\/[A-Za-z0-9._\/-]+/.test(
        line,
      ) || /\bworktrees?\b/i.test(line),
  },
  {
    id: 'gate-numbers',
    advice: 'drop gate, test and coverage numbers; they belong in the PR',
    test: (line) =>
      /\bbeta:(gate|evidence|api|state)\b/.test(line) ||
      /\b(lint|typecheck|guardrails|negative control|verdict)\b/i.test(line) ||
      /\bcoverage\b/i.test(line) ||
      /\b\d+\s*\/\s*\d+\s*(pass(ed)?|tests?|checks?)\b/i.test(line) ||
      /\b\d+\s+(tests?|specs?)\s+pass/i.test(line) ||
      /\b(tests?|specs?)\s*:\s*\d+\s+pass(ed)?\b/i.test(line),
  },
  {
    id: 'harness-file',
    advice: 'drop the log or harness file name; attach images or recordings only',
    test: (line) =>
      /\b[\w.-]+\.(log|jsonl|mjs|cjs|spec\.ts|vtt)\b/.test(line) ||
      /\b(STORY\.md|manifest\.json|contact-sheet|scenes file)\b/i.test(line),
  },
  {
    id: 'metrics',
    advice: 'drop timings and metrics; the reader does not need them',
    test: (line) => /\b(agent-metrics|wall[- ]clock|per-phase|time budget)\b/i.test(line),
  },
  {
    id: 'infrastructure',
    advice:
      'drop container names and image digests; describe the setup in plain words if it matters',
    test: (line) =>
      /\bsha256:[0-9a-f]+/i.test(line) || /\b(docker|container|nuxeo-opensearch)\b/i.test(line),
  },
  {
    id: 'model-name',
    advice: 'drop the model or tool name',
    test: (line) => /\b(claude-[a-z0-9-]+|opus|sonnet|haiku|gpt-\d)\b/i.test(line),
  },
  {
    id: 'plan-id',
    advice: 'drop internal plan ids; say what the item is in words',
    test: (line) => /\b(ST\d+[a-z]?|Q\d{1,2}[a-z]?|Phase \d+(\.\d+)?)\b/.test(line),
  },
];

export function checkComment(text, { allowLong = false } = {}) {
  const findings = [];
  const lines = text.split(/\r?\n/);
  lines.forEach((line, index) => {
    for (const rule of RULES) {
      if (rule.test(line))
        findings.push({ line: index + 1, id: rule.id, advice: rule.advice, text: line.trim() });
    }
  });
  if (allowLong) return findings;
  const nonEmpty = lines.filter((l) => l.trim() !== '').length;
  if (nonEmpty > MAX_LINES) {
    findings.push({
      line: 0,
      id: 'too-long',
      advice: `keep it to ${MAX_LINES} lines or fewer (it has ${nonEmpty}); move detail to the PR`,
      text: '',
    });
  }
  if (text.length > MAX_CHARS) {
    findings.push({
      line: 0,
      id: 'too-long',
      advice: `keep it under ${MAX_CHARS} characters (it has ${text.length}); move detail to the PR`,
      text: '',
    });
  }
  return findings;
}

function report(findings) {
  for (const f of findings) {
    const where = f.line ? `line ${f.line}` : 'comment';
    console.log(`  ${where}  [${f.id}]  ${f.advice}${f.text ? `\n           > ${f.text}` : ''}`);
  }
}

function selfTest() {
  const good = [
    '**What changed:** the Properties panel now saves Title and Description inline, and keeps them after a reload.',
    '',
    '**How to try it:** open a file in Browse, choose Show details, then Edit. Change the title, Save, and reload the page.',
    '',
    '**Not covered:** editing Image info is not possible yet; the server does not allow it.',
    '',
    '**PR:** https://github.com/nuxeo/Nuxeo-Satori-UI/pull/123',
    '',
    '**Prototype:** https://claude.ai/public/artifacts/550e8400-e29b-41d4-a716-446655440000',
  ].join('\n');

  const bad = {
    'commit-hash': 'Fixed in 5a488273f.',
    'local-path': 'Evidence is in ~/Desktop/agentic-ui-evidence/NXSAT-1/fix/.',
    'branch-name': 'Branch NXSAT-1 is feature/nxsat-1-panel.',
    'gate-numbers': 'beta:gate 11 PASS, e2e 10/10 passed, coverage 92%.',
    'harness-file': 'See e2e-details-panel-final.log.',
    metrics: 'Wall clock 3 h, see the per-phase table.',
    infrastructure: 'Ran against the nuxeo container, image sha256:abc123.',
    'model-name': 'Written by claude-opus-5-5.',
    'plan-id': 'ST3 is done; Q14 is still open.',
  };

  let failed = 0;
  const goodFindings = checkComment(good);
  if (goodFindings.length) {
    failed += 1;
    console.log('FAIL  a good comment was flagged:');
    report(goodFindings);
  } else {
    console.log('ok    a good comment passes');
  }
  for (const [id, sample] of Object.entries(bad)) {
    const hit = checkComment(sample).some((f) => f.id === id);
    console.log(`${hit ? 'ok  ' : 'FAIL'}  ${id} is caught`);
    if (!hit) failed += 1;
  }
  const long = Array.from(
    { length: MAX_LINES + 1 },
    (_, i) => `Line ${i + 1} of a comment that is too long.`,
  ).join('\n');
  const longHit = checkComment(long).some((f) => f.id === 'too-long');
  console.log(`${longHit ? 'ok  ' : 'FAIL'}  too-long is caught`);
  if (!longHit) failed += 1;
  const longAllowed = !checkComment(long, { allowLong: true }).some((f) => f.id === 'too-long');
  console.log(`${longAllowed ? 'ok  ' : 'FAIL'}  --allow-long lifts the length limit`);
  if (!longAllowed) failed += 1;
  const hashStillCaught = checkComment(bad['commit-hash'], { allowLong: true }).some(
    (f) => f.id === 'commit-hash',
  );
  console.log(`${hashStillCaught ? 'ok  ' : 'FAIL'}  --allow-long still runs the other checks`);
  if (!hashStillCaught) failed += 1;
  // A UUID link is not a commit hash, with or without --allow-long (a QA sub-task links the
  // prototype); a full 40-character hash still is.
  const uuidLink =
    'Prototype: https://claude.ai/public/artifacts/550e8400-e29b-41d4-a716-446655440000';
  const uuidClean = [false, true].every(
    (allowLong) => !checkComment(uuidLink, { allowLong }).some((f) => f.id === 'commit-hash'),
  );
  console.log(`${uuidClean ? 'ok  ' : 'FAIL'}  a UUID link is not taken for a commit hash`);
  if (!uuidClean) failed += 1;
  const fullHash = checkComment('Merged as 5a488273f0c1d2e3b4a5968778695a4b3c2d1e0f.').some(
    (f) => f.id === 'commit-hash',
  );
  console.log(`${fullHash ? 'ok  ' : 'FAIL'}  a full 40-character hash is still caught`);
  if (!fullHash) failed += 1;
  // The "Tests: N passed" form a test runner prints, as well as "N tests pass".
  const runnerSummary = checkComment('Tests: 12 passed, all green.').some(
    (f) => f.id === 'gate-numbers',
  );
  console.log(`${runnerSummary ? 'ok  ' : 'FAIL'}  a "Tests: N passed" summary is caught`);
  if (!runnerSummary) failed += 1;

  console.log(failed ? `\n${failed} self-test check(s) failed` : '\nself-test passed');
  return failed ? 1 : 0;
}

function main(argv) {
  const args = argv.slice(2);
  const allowLong = args[0] === '--allow-long';
  const arg = allowLong ? args[1] : args[0];
  if (!arg || arg === '--help' || arg === '-h') {
    console.error('usage: check-jira-comment.mjs [--allow-long] <file.md | -> | --self-test');
    return 2;
  }
  if (arg === '--self-test') return selfTest();
  let text;
  try {
    text = readFileSync(arg === '-' ? 0 : arg, 'utf8');
  } catch (error) {
    console.error(`cannot read ${arg}: ${error.message}`);
    return 2;
  }
  const findings = checkComment(text, { allowLong });
  if (!findings.length) {
    console.log('Jira comment: clean');
    return 0;
  }
  console.log(`Jira comment: ${findings.length} finding(s)`);
  report(findings);
  return 1;
}

process.exitCode = main(process.argv);
