---
name: create-qa-subtask
description: >-
  Draft and, after the user approves it, create the "QA Task" sub-task under a Nuxeo Satori story
  or bug (NXSAT-<id>), so the QA team can plan verification in a sprint. Reads the parent's
  description, comments and linked PRs, then writes what to verify per acceptance criterion, how
  to try it, the agreed differences from the ticket, and where to look for regressions, in plain
  language. Use when asked to "create the QA task", "raise a QA sub-task" or "hand this over to
  QA", and at the end of build-feature (Phase 8.5).
---

# Create a QA sub-task

Adapted from the classic Web UI repo's `jira/create-qa-subtask` skill, for the NXSAT project.

## Constants

- Atlassian cloudId `252cce86-035e-4b0e-abd2-3c002935632f` (site `hyland.atlassian.net`).
- NXSAT convention, read from existing QA sub-tasks:
  - issue type `Sub-task`;
  - summary exactly `QA Task`;
  - parent = the story or bug;
  - component `Satori`;
  - no labels.
- QA findings are logged later by QA as their own sub-tasks titled `[QA finding] …`. Not your job here.

## 1. Read the parent fully

`getJiraIssue` with `fields:["*all"]` (comments included). Collect:

- what the story asks for: the acceptance criteria, numbered;
- decisions taken in the comments that change the behaviour (agreed differences from the ticket);
- the PR links, from the comments and from `getJiraIssueRemoteIssueLinks`;
- the prototype link, if the ticket has one.

If there are no PRs yet, or the work is not finished, say so in the draft. **Do not invent a fix.**

Check that a `QA Task` sub-task does not already exist under the parent (JQL
`parent = <KEY> AND summary ~ "QA Task"`). If one exists, propose an update, not a second task.

## 2. Draft the description

Write it for a tester who has not followed the work. Plain language, user-facing terms. Follow the
Jira writing rules in [`fix-bug`](../fix-bug/SKILL.md) Phase 7.5:

- no commit hashes or branch names;
- no local paths;
- no gate or test numbers;
- no harness file names;
- no internal plan ids.

It is allowed to be longer than a comment, so check it with `--allow-long`.

```markdown
Verify **<KEY> — <story title>**.

- PRs: <links>
- Design: <prototype link, if any>

**What to verify**

- <Acceptance criterion 1, as something a tester can see.>
- <Acceptance criterion 2.>

**How to try it**

1. <Who to sign in as, and any data or setup needed. Or: "No special setup.">
2. <Where to go.>
3. <What to do, and what should happen.>

**Agreed differences from the ticket**

- <A decision from the comments, with the date it was agreed.>

**Check for regressions**

- <Other screens that share the changed parts.>

Results and evidence will be posted as comments on this task.
```

```bash
node .cursor/skills/fix-bug/scripts/check-jira-comment.mjs --allow-long qa-task.md
```

## 3. Show it, then create it

Show the user the draft and wait for a yes. Then `createJiraIssue`:

- `projectKey: "NXSAT"`;
- `issueTypeName: "Sub-task"`;
- `parent: "<KEY>"`;
- `summary: "QA Task"`;
- `description` as drafted, `contentFormat: "markdown"`;
- component `Satori`.

If the create call does not accept the component, set it straight after with `editJiraIssue`.

Read the new issue back (`getJiraIssue`) and confirm the parent, summary and component before
reporting it as created. Report the key and link.

## Do not

- Create anything before the user approves the draft.
- Assign it to anyone unless the user names the person.
- Copy the PR description or the agent's summary into it. QA needs the what and how, not the
  build log.
