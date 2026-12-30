---
name: raise-backend-ticket
description: >-
  Draft and, after the user approves it, create a Nuxeo Platform (NXP) Jira ticket when a Satori
  UI story or bug needs a server change the client cannot work around, and link it as blocking
  the UI ticket. Use when prior-art research (build-feature Phase 1.6, fix-bug Phase 1.6) shows
  the server lacks an endpoint, operation, enricher or field, and the user agrees that a backend
  ticket is the way forward.
---

# Raise a backend ticket

Adapted from the classic Web UI repo's `jira/raise-backend-jira-ticket` skill, for Satori tickets.

## Before drafting: is it really missing?

A backend ticket that asks for something the server already has wastes a platform team's sprint.
Check all of these first, and write the result down:

1. `AGENTS/02-nuxeo-apis.md` and the running server: endpoints, Automation operations, enrichers,
   page providers.
2. **How the classic Web UI does it** (`nuxeo/nuxeo-web-ui`, `nuxeo/nuxeo-elements`). If the Web UI
   has the feature, the server almost certainly supports it somehow.
3. **A server with the same packages as the target**, not only the local Docker. A 404 locally can
   mean an addon is not installed here. Ask the user which environment is the reference.

Only if all three show the gap, and **the user agrees** a backend change is the answer, go on.

## Constants (from the Web UI skill; check them before relying on them)

- Atlassian cloudId `252cce86-035e-4b0e-abd2-3c002935632f`.
- Project `NXP` (Nuxeo Platform).
- A component is required: read the allowed values with `getJiraIssueTypeMetaWithFields` (project
  `NXP`).
- Tags field `customfield_13956`: add `nxplatform`. This is the custom Tags field, not the built-in
  `labels` field.
- Issue type:
  - `Bug` for a server defect;
  - `Improvement` or `New Feature` for a new capability.
- Link type `Blocks`. With the MCP `createIssueLink` tool, `inwardIssue` is the **blocker** (the new
  NXP ticket) and `outwardIssue` is the **blocked** UI ticket. Raw REST uses the opposite
  convention. Verify the direction after creating.

## Draft

Write it for a platform engineer who has never seen the UI work. Plain language. No commit hashes,
local paths, branch names or gate numbers (check with
`node .cursor/skills/fix-bug/scripts/check-jira-comment.mjs --allow-long backend.md`).

Title: `[Satori UI] <capability the UI needs> (blocks <KEY>)`

```markdown
## Context

Raised from <KEY> (<link>). The Satori UI needs this to <user-facing goal>.

## Problem

<What the UI tries to do, and what the server returns or lacks today. Name the endpoint, operation or field.>

## What we checked

<The API docs, the classic Web UI's implementation, and the servers tested. Say why none of them covers it.>

## Recommended solution

<The concrete change: endpoint, method, request and response shape, or the operation and its parameters.
One primary proposal; one alternative if there is a real one.>

## Acceptance criteria

- [ ] <Observable server behaviour the UI can use.>
- [ ] <Permissions: who may call it, enforced on the server.>
- [ ] <Errors and backward compatibility.>
```

## Show, create, link, verify

1. Show the user the draft. Wait for a yes.
2. `createJiraIssue` in `NXP`, with the component and tags.
3. `createIssueLink`, type `Blocks`: the new NXP ticket blocks the UI ticket.
4. `getJiraIssue` on the UI ticket (`fields:["issuelinks"]`): it must read "is blocked by NXP-…".
5. Mark the dependent sub-tasks as blocked in the planning workspace, and report the key.

## Do not

- File it before the three checks above, or without the user's yes.
- Put UI implementation detail in it. The platform team needs the contract, not our component tree.
