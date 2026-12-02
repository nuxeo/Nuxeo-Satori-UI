# Recipes: what to do for each request

Each recipe is the tool calls to make, in order. Every write is validated as it is made; after the
last, run `npm run validate` and `npm run build` and report what they print.

## Before anything: read the server

`describe_document_type`, `list_page_providers`, `describe_page_provider`, `list_workflows`,
`list_vocabularies` and `list_operations` read the development server's model. If they refuse for
missing credentials, ask the person to run `./node_modules/.bin/satori connect` in a terminal
(in the Claude app, its terminal pane), then to reconnect the server (`/mcp` in Claude). Never ask
for the password, and never read `.claude/settings.local.json`.

## An app definition, when the package has none

A record page, a queue, a home or a menu belongs to an app, and a package with no
`bundle/agentic-ui-config/app.json` has none. Ask the person the app's name and the groups it is
for (people outside them do not see it), then one `apply_package_changes` call:

1. write `bundle/agentic-ui-config/app.json`:
   `{ "version": 2, "id": "<id>", "label": "<Name>", "packageVersion": "<the package.xml version>", "platform": ">=0.2.0 <1.0.0", "address": "<id>", "groups": ["<group>"] }`;
2. write `bundle/agentic-ui-config/labels/en.json`: `{ "version": 2, "labels": {} }`;
3. run the generator `app-registry`.

The id is the app's own: never one of an example's. Say that the groups must exist on the server,
with people in them, for anyone to see the app; a person creates them.

## A stand-in model, for a demo or a prototype

When the person asks for records of a type the server does not have (`describe_document_type`
refuses), say so, and ask whether this is a demo or a prototype on a development server. Only on
their yes:

1. `./node_modules/.bin/satori model pull --out config-packages/<name>/content-model.json`, the
   server `NUXEO_URL`'s, which they approve when Claude asks: the package then holds the server's
   model and its own. If it is refused, stop and ask: never write `content-model.json` yourself;
2. `apply_generator` `app-model` once per type: `type`, `properties` (each `name`, `name:type` or
   `name=Value|Value`; types are string, long, double, boolean, date, document, checklist and
   complex), `pageProvider` with `where`, `sort` and `aggregates` for the queues and the home.

Never write a type the server already has, and say that a real model comes from Nuxeo Studio and
replaces the stand-in whole. `properties` is one string, comma-separated, not a list.

**What a stand-in type has, with no Studio:** say so plainly, and never send the person to Studio
for any of these.

- **A lifecycle: Nuxeo's `default`.** A new record is in `project`; `approve` takes it to
  `approved`, and `obsolete` and `backToProject` are the others. The record page's own Change
  state offers whichever the record may follow now: nothing to write for it.
- **Attachments: `attachments`,** `true` when the type is first written, gives it Nuxeo's `files`
  schema, `files:files`, which the document page's Attachments panel adds to.
- **Its searches: `pageProvider`,** with `where`, `sort` and `aggregates`, writes a page provider
  over the type, which a queue, a home's figure or a related list then names. A queue on a stand-in
  model names one of these: the package's checks refuse a page provider it does not define, since
  no server has the stand-in's types until the package is installed.
- **A change later: `force`.** `app-model` with the same `type` and `pageProvider` and `force`
  writes that page provider again, such as another `where`; with `properties`, the type's schema.
  Rename a queue's text in `labels/en.json`, and keep its id.

## A record page

`apply_generator` `app-layout` with `type`, and `schemas` and `columns` if the person names them.
It writes one card per schema from the model, with the widget each property's type takes. To
change cards, fields, banners or related lists after that, write the layout file whole with
`write_package_file`, following `layout-v2.schema.json` and the examples.

## An Edit or a Create form

`apply_generator` `app-form` with `type`, `mode` (`edit` or `create`), and `required` for the
fields a person must fill.

## A queue

`apply_generator` `app-queue` with `id`, `pageProvider`, `columns`, `label`, `sort`, `pageSize`
and, for a list a person filters, `facets`. On a stand-in model, `pageProvider` is one `app-model`
wrote; write the page provider first ("A stand-in model"), never a name nothing defines.

**Facets are the option `facets`:** one string, the aggregates separated by commas, each by its
id or by the property it groups by. `"facets": "claim:status,claim:priority"` names
`claim_status_agg` and `claim_priority_agg`, as `app-model` names a stand-in model's,
`<prefix>_<name>_agg`. It writes each facet, `{ "aggregate": "<id>", "labelKey": "<key>" }`, and
its text in `labels/en.json`, the property's name made readable; change the text there.

- **A stand-in model's page provider,** the package's own, is read: an aggregate it does not
  define is refused, and the refusal names those it does.
- **On the server's page provider,** give the ids `describe_page_provider` lists. Nothing checks
  them before the queue is drawn, and a property is refused.
- **On a queue that exists,** `force` with `facets` replaces its facets; `force` without `facets`
  keeps them.

Never say a queue has facets until its file has them: after the write, read the queue file and
find its `"facets"`.

## A home and a menu

`apply_package_changes`: write `home.json` and `navigation.json` whole, following their schemas
and an example's, with their texts in `labels/en.json`, then `app-registry`.

## A button

`apply_generator` `app-action` with `operation`: an Automation operation the deployment's
allow-list names. A person writes the allow-list, never you: `deployment/build-allow-list.json` in
the package, `{ "operations": ["Document.SetProperty"] }`, and the server's own. The write tools,
`npm run validate`, `npm run build` and CI each read that file; without it, or with the operation
not on it, the button is refused. Say so, and leave it to the person.

- **`parameters`:** the operation's, one JSON object written as a string: each name to a literal,
  or, on a record or a row, to `{ "field": "<prefix>:<name>" }`, the record's value.
  `describe_operation` lists an operation's parameters.
- **`on`:** `record`, the record page's toolbar; `row`, a queue's row menu; or `"record,row"`.
- **`queue`:** the id of the queue whose rows offer it. **A row action shows on no queue without
  it:** the generator adds the action to that queue's `rowActions`. One call per queue.
- `type`, the records it shows on; `confirm`, a question asked first; `success`, a message after;
  `label` and `icon`.

An Approve button on claims, on the record page and on each row of the Claims to review queue:

```json
{
  "package": "config-packages/acme-config",
  "generator": "app-action",
  "options": {
    "id": "acme-claims.approve",
    "label": "Approve",
    "operation": "Document.SetProperty",
    "parameters": "{\"xpath\": \"claim:status\", \"value\": \"Approved\"}",
    "on": "record,row",
    "type": "Claim",
    "queue": "claims-to-review",
    "confirm": "Approve this claim?",
    "success": "Claim approved"
  }
}
```

Then read the queue file: its `rowActions` names the action. Never say a row offers a button until
it does.

**What this build does not draw.** Each passes every check, with a warning in the write's
`warnings` and in `npm run validate`'s output: never report it as a button on the page.

- **A lifecycle button,** `transition`: the app leaves out every action with one. The record page's
  own Change state already offers the record's transitions, `approve` for a stand-in type. For a
  button of the app's own, run the operation `Document.FollowLifecycleTransition` with
  `parameters` `{"value": "approve"}`, once the allow-list names it.
- **`bulk`:** no action of `actions.json` runs on a queue's selection, so a queue's `bulkActions`
  never shows it.

## Branding, and what the app shows

[branding.md](branding.md).

## Every time: check, build, version

1. `npm run validate`, then `npm run build`: report the zip's name and its sha256.
2. Before a change is installed over an earlier one: `./node_modules/.bin/satori version config-packages/<name> patch`.
   Nuxeo keeps a package it already has at the same version.
3. Say what is the person's: committing and pushing, installing the zip on the development
   server, which restarts it, and releasing.
