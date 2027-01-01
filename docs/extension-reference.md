# Extension reference — Layer 1

**Status:** current · **Introduced:** Phase 2 (Beta) · **Audience:** customers, partners and their agents

Everything a manifest can address, by ID. An extension point nobody can discover is not an
extension point, so this file is the contract: if an ID is not listed here, do not depend on it.

Related: [`docs/beta-plan.md`](beta-plan.md) ·
[`AGENTS/11-beta-program.md`](../AGENTS/11-beta-program.md)

---

## 1. Read this first

### IDs are a public contract

Every ID below follows `<owner>.<surface>.<name>` — `app.bulkActions.delete`, `app.rules.canWrite`,
`app.navbar.browse`. Use your own owner prefix for anything you contribute (`acme.navbar.contracts`).
Once published, **renaming one of our IDs is a breaking change** and will only happen in a major
version.

### Hiding an action is not a security control

Layer 1 decides what the UI _offers_. It does not decide what the server _allows_. Nuxeo evaluates
the real permission server-side on every operation, so:

- hiding `app.bulkActions.delete` does not stop a user who has `Remove` from deleting via the REST API;
- showing it does not grant anything — the operation still fails with 403 without the permission;
- an **unregistered rule ID evaluates to `true`**, deliberately, so a typo or a manifest written
  against a newer release cannot silently strip working actions out of the UI. The exception is
  the three user rules in section 4, which fail **closed** — an unknown
  `app.rules.hasAdministrationAccess` must not hand every user the Administration
  entry while the shell is still starting up.

Use Nuxeo ACLs for authorisation. Use the manifest for what the interface presents.

### A manifest cannot rebind an action that was registered in code

Hiding is yours to decide; **rebinding is not**. When a manifest entry reuses the ID of a
descriptor that was **registered in code**, it patches that descriptor — `label`, `icon`, `order`,
`rule` and the rest all apply — but an `action` it supplies is **ignored**:

```json
{ "id": "app.toolbar.addToFavorites", "action": "app.toolbar.delete" }
```

That entry changes nothing. Were it honoured, the user would see a star reading "Add to Favorites"
and delete the document, and the server would authorise it, because it really is that user asking.
The rule in the section above — that the server still checks permissions — is what makes hiding
safe, and it is exactly what does **not** make this safe: the user has `Remove`, so the deletion
succeeds. Presentation and behaviour have to stay attached to each other.

To introduce behaviour, add a descriptor under an ID **the manifest alone declares**, where the
label and the action are both yours:

```json
{ "id": "acme.toolbar.archive", "label": "Archive", "action": "acme.actions.archive" }
```

"Registered in code" means ours **or your own**. The check is on how the descriptor reached the
registry, not on the shape of its ID, so a descriptor your Layer 2 library registered is protected
exactly as one of ours is — `acme.toolbar.archive` registered from your library keeps its `action`
against a manifest entry that patches it, for the same reason `app.toolbar.addToFavorites` does.
That is deliberate: your reviewed, versioned code is the thing a JSON fragment should not be able
to re-point either. An ID that only ever appears in the manifest has nothing registered behind it,
so there its `action` is simply yours to set.

Replacing what an already-registered ID _does_ is a Layer 2 operation: register a handler from
your own library (section 14), where the change is in reviewed, versioned code rather than in a
JSON fragment. Register it under the **`action` the descriptor names**, falling back to its `id`
only where the descriptor sets no `action` — which is what every packaged descriptor does, so for
one of ours the ID is the key. `ExtensionActionRegistry.execute` resolves
`descriptor.action ?? descriptor.id`, so registering under the `id` of a descriptor that _does_
name an `action` leaves the original handler running and changes nothing.

### Where the manifest lives, and how it survives upgrade

Layer 0 and Layer 1 are contributed, not edited. A customer ships their own
Marketplace package that contributes `bootstrap` and `manifest` fragments to the
`org.nuxeo.agentic.ui.config` extension point, and the server serves them after our defaults at
`/nuxeo/agentic-ui-config/bootstrap.json` and `manifest.json`. Ordering needs two declarations:
the package's `package.xml` depends on `nuxeo-agentic-ui`, which orders installation, and its
component `<require>`s `org.nuxeo.agentic.ui.config.defaults`, which orders contributions so our
defaults are always registered first. Everything at that path is served without authentication —
put nothing secret in a fragment.

Scaffold that package rather than writing it by hand. In a clone of this repository it needs only
Node 20 — no `npm ci`, no registry token:
`node tools/satori-generators/src/config-package/create.mjs acme-config --owner=acme` writes both
declarations, starter fragments with JSON schemas for your editor, and a `build.mjs` that refuses
what the server would reject — JSON that does not parse, a repeated key, a fragment over 1 MiB or
nested more than 1000 deep, a missing asset — and writes the installable zip:
`node config-packages/acme-config/build.mjs`. Nesting is the one of those limits the server does
not set itself: `ConfigSnapshot` parses with a plain Jackson `ObjectMapper`, so the depth it
accepts is jackson-core's `StreamReadConstraints` default, and a fragment past it is dropped at
`error invalid-json` while the package installs and Nuxeo starts normally (NXSAT-730). Inside that
band the build has a limit of its own, and now says so when it meets one: the duplicate-key walk
and the packaging step both recurse through the body, so a body nested close to 1000 can exhaust
the stack of the Node running the build — on Windows with Node 20 from about depth 993, where it is
packaging that gives out first and used to end the build with a raw `RangeError` trace. The refusal
names the file and the depth and says the server would have accepted that depth, so it cannot be
read as the limit above; Node 22 and newer carry the whole band on every platform we test. The
`config-package` Nx generator writes the same files, byte for byte, where Nx is installed:
`npx nx g ./tools/satori-generators:config-package acme-config --owner=acme` after a full install
of this repository, or `npx nx g @nuxeo/satori-platform:config-package acme-config --owner=acme`
from the published package. Both refuse a package name they cannot honour before writing
anything, and say what it would clash with: a name Satori itself uses — `defaults`, the name of
our own packaged fragments, and `nuxeo-agentic-ui`, the package yours depends on — or a device
name Windows reserves, such as `con` or `nul`, which cannot be a directory there. A package named
`defaults` would otherwise contribute a fragment on the same key as ours and take its place, which
the server reports as a warning — see "Displacing one of our packaged defaults" below.
[`presales-demo`](https://github.com/nuxeo/Nuxeo-Satori-Config/tree/main/config-packages/presales-demo)
in nuxeo/Nuxeo-Satori-Config is one, with two demo presets. The `bootstrap.json` that used to be copied and edited beside
the bundle is **removed with no migration**: a file left in `nxserver/nuxeo.war/agentic-ui-config`
is not served.

The application fetches both, anonymously and together, before anything renders, and applies
the fragments in the order the server lists them, our defaults first. A key a later fragment sets
wins over an earlier one. Each fragment's `extensions` block is handled in two stages. First its
`$references` resolve against its own `$layers` only, so one package cannot reach another's named
layers. Then the resolved blocks merge in the same order, and that merge is **not** isolated: slot
entries with the same `id` merge across packages, so a later package can patch a descriptor an
earlier one contributed. Nothing is read from the repository: the Nuxeo Note at
`/default-domain/config/agentic-ui` that once held the manifest is no longer read, by
any request, with **no migration** — re-create its content as a manifest fragment in your package.
Nothing about configuration changes when a user signs in or out.

`AppConfigService.diagnostics()` reports where each half came from (`configuration-service` or
`packaged-default`), the package component behind every fragment, and the server's own
diagnostics — a replacement it rejected, a contribution it removed.

#### Displacing one of our packaged defaults

A later fragment on the same key replaces the earlier one, and that is how you override our
defaults deliberately. But replacing or disabling a fragment **we** packaged usually is not
deliberate — the usual way to arrive is to name your package `defaults`, which makes its fragment
`defaults` too — and the result is that you silently lose the documentation and themes defaults we
ship. So the server distinguishes the two:

| What happened                                            | Code                                                     | Level     |
| -------------------------------------------------------- | -------------------------------------------------------- | --------- |
| Your fragment replaces or disables **another package's** | `replaced` · `removed`                                   | `info`    |
| Your fragment replaces or disables **one of ours**       | `replaced-packaged-default` · `removed-packaged-default` | `warning` |

The warning reaches `server.log` at `WARN` and the served `bootstrap.json` / `manifest.json`
`diagnostics`, and it names the fragment, the component that shipped it and the component that
displaced it. It does not block anything: the contribution still takes effect, because replacement
is a supported operation and you may well have meant it.

If you did not mean it, **rename the fragment** — `name` on the `<fragment>` element in your
component XML, which the `config-package` generator sets from the package name. If you did mean
it, nothing needs doing; the warning is the record that our defaults are no longer in force.

The distinction is drawn on the **bundle** that contributed the displaced fragment, not on its
name, so it holds for anything we package rather than only for the fragments called `defaults`.

The Layer 1 configuration is the `extensions` key of a manifest fragment:

```json
{
  "version": 1,
  "extensions": {
    "$name": "acme-customisation",
    "overrides": { "app.navbar.expiredQueue": { "visible": false } },
    "slots": {
      "navbar": [
        {
          "id": "acme.navbar.contracts",
          "label": "Contracts",
          "path": "/browse/contracts",
          "icon": "folder",
          "order": 35
        }
      ]
    }
  }
}
```

Most examples later in this reference start at `overrides` or `slots`: they show the contents of
this `extensions` key, and in a package's `manifest.json` they go inside it. At the top level of a
fragment those keys are ignored without an error. The JSON schema the generator writes flags them in
your editor; the package build does not.

### Presales presets

A demo server can carry several named configurations and switch between them per browser, without
reinstalling anything. A bootstrap fragment declares them:

```json
{
  "presales": {
    "presetSwitching": true,
    "presets": {
      "acme": {
        "label": "Acme Insurance",
        "bootstrap": { "branding": { "applicationTitle": "Acme Insurance" } },
        "manifest": { "labels": { "nav.item.browse": "Claims" } }
      }
    }
  }
}
```

Open the application with `?preset=acme` — before or after the `#` — and that preset's `bootstrap`
and `manifest` are applied after every package's fragments. The choice is remembered in
`localStorage` (`agentic-ui.preset`) until `?preset=` clears it, and a badge in the header names
the preset in force. **Nothing happens unless a package sets `presetSwitching: true`**: on any
other server the parameter and the stored choice are both ignored, and the diagnostics and the browser console say so. A
later fragment's `presetSwitching` wins, so a customer package can switch it off. A preset name
is up to 64 letters, digits, `.`, `_` and `-`, starting with a letter or digit; a preset whose
name breaks that rule is skipped, and an unknown name is reported and forgotten.

Two worked prospects — both fictional — already ship, in
[`presales-demo`](https://github.com/nuxeo/Nuxeo-Satori-Config/tree/main/config-packages/presales-demo)
in nuxeo/Nuxeo-Satori-Config, so this needs no new package to try:

```
https://<server>/nuxeo/agentic-ui/?preset=insurance    # Acme Insurance
https://<server>/nuxeo/agentic-ui/?preset=logistics    # Globex Logistics
https://<server>/nuxeo/agentic-ui/?preset=             # clear it
```

A preset carries a whole `bootstrap` and `manifest` patch, so it reaches everything either layer
can: application title, document title, logo, favicon, the entire theme token map,
`defaultThemeId`, languages, and every Layer 1 capability.

**Presets are package content, and that is what keeps this consistent with
configuration-as-code.** The two halves are separate and only one of them is runtime: a preset's
_content_ is a JSON fragment in a reviewed, versioned, built-from-source Marketplace package,
reaching the server by the same install path as every other fragment, while the _selection_ is per
browser, held in `localStorage`, invisible to everyone else, and backed by no server-side state.
Switching chooses among them for one browser; it grants nothing and changes nothing on the server.

**Adding a new prospect still costs a rebuild today.** Because presets are package content, a
prospect you met this morning means editing `bootstrap.json`, raising the version, rebuilding,
reinstalling and restarting — two to four minutes. The development override directory removes
that: with `nuxeo.agentic.ui.config.dev=true` a new preset is one file copy and a reload. See
[The fast loop while you are tuning a value](#the-fast-loop-while-you-are-tuning-a-value), below.

### The fast loop while you are tuning a value

A package is the way a change reaches a customer: reviewed, versioned, built from source,
installed. It is also two to four minutes per iteration and a restart that drops every open
session, which is the wrong price for finding out whether a title fits in the header.

A development server can read a directory on its own disk on every request instead
(NXSAT-312). Switch it on in `nuxeo.conf`:

```
nuxeo.agentic.ui.config.dev=true
# optional; defaults to ${nuxeo.data.dir}/agentic-ui-config-dev
# nuxeo.agentic.ui.config.dev.dir=/var/lib/nuxeo/agentic-ui-config-dev
```

Restart once, for that line only. From then on the loop is **edit the file, reload the tab** —
no rebuild, no version bump, no reinstall, no restart. Measured on a local Docker Nuxeo: 0.1 s
against 8.5 s for the restart alone on that same container, and the plan's figure for a real
demo server is 60–120 s.

The directory has the same shape as `bundle/agentic-ui-config/`, so you copy a file across rather
than learn a second layout:

| File                                     | What it contributes                                             |
| ---------------------------------------- | --------------------------------------------------------------- |
| `bootstrap.json`                         | a bootstrap fragment named `dev`, applied after every package's |
| `bootstrap.<name>.json`                  | a bootstrap fragment named `<name>`                             |
| `manifest.json` / `manifest.<name>.json` | the same, in the manifest layer                                 |
| `layouts/<Type>/<mode>.layout.json`      | a per-type layout                                               |
| `assets/<file>`                          | an image a fragment names                                       |

`bootstrap.json` is named `dev`, which no package uses, so it is appended and wins on the keys it
sets. Name the file after a packaged fragment instead — `bootstrap.defaults.json` — and it
**replaces** that fragment in place, losing every key it does not restate. Both are useful; pick
deliberately. Any other file name is reported in the response's `diagnostics` rather than passed
over, so a mistyped `bootsrap.json` tells you what happened.

An override is an ordinary contribution and nothing about the contract is relaxed for it: it is
validated the same way, a malformed one is rejected and reported and the packaged fragment stays
in force, replacements keep their position, each fragment carries the file it came from in its
provenance, and a contributed image is served with the same `default-src 'none'; sandbox` policy
and the same name allow-list. That is deliberate — an override that skipped validation would be
worse than the restart it saves.

#### Getting the file onto the server

Docker, which is what a local Nuxeo usually is:

```bash
# Once, before the first copy. The server reports the directory as absent rather than creating
# it, and `docker cp` of a single file into a parent that does not exist fails.
docker exec nuxeo mkdir -p /var/lib/nuxeo/agentic-ui-config-dev

docker cp bundle/agentic-ui-config/bootstrap.json \
  nuxeo:/var/lib/nuxeo/agentic-ui-config-dev/bootstrap.json
```

To watch and copy on every save, with `fswatch` (macOS) or `inotifywait` (Linux):

```bash
fswatch -o bundle/agentic-ui-config | while read -r _; do
  docker cp bundle/agentic-ui-config/. nuxeo:/var/lib/nuxeo/agentic-ui-config-dev/
done
```

**`nuxeo sync` does not help in Docker mode, and this is worth knowing before you try.** The
Nuxeo CLI watcher is real and does exactly this job, but `generator-nuxeo`'s configure step skips
the destination prompt when the deployment is Docker and hardcodes
`/opt/nuxeo/server/nxserver/nuxeo.war/ui/`, which is Web UI's directory, not ours
(`generators/synchronize/configure-delegate.js`, verified against `generator-nuxeo@4.0.7`). In
**local** deployment mode `dest` is prompted and free, so on a non-containerised server
`nuxeo sync` can target the override directory and works.

#### Before you put it on anything shared

- **It is off unless that property is set.** With the property unset the directory is not read,
  not stat-ed and not reached, whatever is in it — asserted on the response bytes by
  `AgenticUiConfigDevOverrideTest`, and by the `checkDevConfigOverrideIsNotProductionReachable`
  guardrail on anything this repository ships — and, for the configuration packages in
  nuxeo/Nuxeo-Satori-Config, by that repository's
  [deployability check](https://github.com/nuxeo/Nuxeo-Satori-Config/blob/main/scripts/check-deployable.mjs).
- **Never set it in production.** It makes configuration editable by anyone who can write to the
  server's filesystem, which is exactly the privilege separation a regulated customer is relying
  on. It belongs on a development box or a demo box, nowhere else.
- **A value you keep is not finished until it is in the package.** The override directory is for
  deciding; `bundle/agentic-ui-config/` plus a version bump is how the decision ships.

### Feature toggles

A manifest fragment's top-level `featureToggles` turns a packaged feature on or off by name. A value
that is not `true` or `false` is ignored, and a later fragment's value wins.

```json
{ "version": 1, "featureToggles": { "permissions.externalUsers": false } }
```

| Toggle                      | Default | What it controls                                                                                                                                                                                                                                 |
| --------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `permissions.externalUsers` | `true`  | The "Permissions Assigned to External Users" card on a document's Permissions tab, with sharing by email. Web UI's `org.nuxeo.web.ui.permissions.externalUsers`. Turning it off hides the card; shares already made stay in force on the server. |

---

## 2. Slots

A slot is a named, ordered list of descriptors. Seventeen exist for Beta, of which eleven
carry packaged entries.

| Slot                   | What it addresses                                                    | Status in Beta                                     |
| ---------------------- | -------------------------------------------------------------------- | -------------------------------------------------- |
| `navbar`               | Primary platform navigation entries                                  | **Populated** — packaged entries in section 3      |
| `bulk-actions`         | Actions over a multi-document selection                              | **Populated** — packaged entries in section 5      |
| `collection-actions`   | The collection page's header actions                                 | **Populated** — 9 packaged actions, section 5a     |
| `collection-card-menu` | The menu on each collection card                                     | **Populated** — 4 packaged actions, section 5a     |
| `sidebar`              | Drawer content behind a navbar entry                                 | Resolves; **no packaged entries** — see section 6  |
| `adminPages`           | The pages of Administration: its column, select and subtitles        | **Populated** — 6 packaged pages, section 3a       |
| `routes`               | Application routes                                                   | Resolves; **no packaged entries** — see section 11 |
| `toolbar`              | Document-detail toolbar and overflow menu                            | **Populated** — 16 packaged actions, section 8     |
| `contextMenu`          | The browse "More actions" menu                                       | **Populated** — 4 packaged actions, section 10     |
| `rowActions`           | The menu on each row of browse's list                                | **Populated** — 5 packaged actions, section 10a    |
| `headerActions`        | Browse's and the Trash's header actions on the checked or active row | **Populated** — 26 packaged actions, section 10b   |
| `tabs`                 | Document-detail tab children                                         | **Populated** — 6 packaged tabs, section 9         |
| `documentList`         | Document list columns                                                | **Populated** — 12 packaged columns, section 7     |
| `documentView`         | The View tab body on document detail                                 | Resolves; **no packaged entries** — see section 9a |
| `documentMetadata`     | A type's layout in the document-detail Properties                    | Resolves; **no packaged entries** — see section 9c |
| `documentEdit`         | The form of the document-detail Edit dialog                          | Resolves; **no packaged entries** — see section 9c |
| `documentCreate`       | The form filling in a new document of a given type                   | Resolves; **no packaged entries** — see section 9c |

Read the three states precisely, because they are different promises:

- **Populated** — packaged descriptors exist, the surface renders from them, and
  your `overrides` and `slots` entries change what a user sees.
- **Resolves** — the host asks the registry for this slot, so a descriptor you
  contribute does take effect, but nothing of ours is registered there.
- **Nothing resolves it** — the id is reserved and the registry accepts entries,
  but no code reads them. Contributing to one of these does nothing today.

`rules` was listed as a slot in an earlier version of this document. It is not
one: rules are registered in `ExtensionRuleRegistry` and are referenced by
descriptors, not contributed as descriptors. A manifest writing `slots.rules` was
silently inert, and the constant has been removed rather than left implying
otherwise. See section 4 for how rules are actually addressed.

Deferred to GA and deliberately absent: `content-metadata-presets`, `badges`,
`userProfileSections`, `search` filters, `create`.

### Slots are additive

Slot IDs are plain strings. There is no enum, union or `switch` on slot identity in the registry, so
a new slot needs no change to the existing ones and no new release of the registry —
`libs/shared/extensions/src/lib/extension-slot-registry.service.spec.ts` proves it by registering a
slot the library has never heard of and showing the existing ones unchanged.

### Fields every descriptor honours

| Field      | Meaning                                                                                                                                                                             |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`       | Required. The address. An entry without one is dropped and reported — see §2a.                                                                                                      |
| `order`    | Ascending. Absent sorts as `Number.MAX_SAFE_INTEGER` — after any ordinary number, tied with that value, before `Infinity`. `null` sorts as `0`. Packaged entries are spaced by ten. |
| `disabled` | `true` removes the entry. ACA's semantics: any truthy value does, the string `"false"` too.                                                                                         |
| `rule`     | A rule ID, or a nested rule reference — see section 4.                                                                                                                              |

Action descriptors (`bulk-actions`, and the other action slots when they are
populated) honour these as well:

| Field         | Meaning                                                                                           |
| ------------- | ------------------------------------------------------------------------------------------------- |
| `label`       | Required. Menu text, and the accessible name of an icon-only control.                             |
| `icon`        | Icon name understood by the host's icon set.                                                      |
| `tooltip`     | Hover text. Falls back to `label`.                                                                |
| `enabledRule` | A rule ID. When it denies, the control renders **disabled** rather than gone.                     |
| `action`      | Registered handler ID. Defaults to the descriptor `id`.                                           |
| `group`       | `headerActions` only. The group, which decides where dividers fall. `null` is no group. See §10b. |
| `pressedRule` | `headerActions` only. A rule ID; set, the entry is a toggle, pressed while it passes. See §10b.   |

#### `icon` names removed in Satori 1.0.0

`icon` is a name in Satori's icon sprite: the action bar, the action menu and the selection top
bar render it as `<mat-icon [svgIcon]="action.icon">`. Satori 1.0.0 (DS-1505) removed the
deprecated names below. A manifest that still uses one gets **a blank icon and no error** — no
warning is logged and nothing in §2a reports it. Satori's `migrate-deprecated-satori-icons`
migrator cannot help here either: it rewrites names written in templates, and a manifest value
reaches the template only at run time. Rename them in the manifest:

| Removed         | Use instead    |
| --------------- | -------------- |
| `AI`            | `ai`           |
| `UI`            | `ui`           |
| `Acs`           | `acs`          |
| `Comprehend`    | `comprehend`   |
| `DocuSign`      | `docusign`     |
| `Lambda`        | `lambda`       |
| `Mariadb`       | `mariadb`      |
| `MS_Teams`      | `ms_teams`     |
| `Nuxeo`         | `nuxeo`        |
| `OnBase`        | `onbase`       |
| `OpenAI`        | `openai`       |
| `Outlook`       | `outlook`      |
| `PostgreSQL`    | `postgresql`   |
| `Perceptive`    | `perceptive`   |
| `Rekognition`   | `rekognition`  |
| `Rest`          | `rest`         |
| `Salesforce`    | `salesforce`   |
| `SFTP`          | `sftp`         |
| `Stack`         | `slack`        |
| `SQL_database`  | `sql_database` |
| `Textract`      | `textract`     |
| `Trello`        | `trello`       |
| `regenerate_ai` | `autorenew`    |
| `record_audio`  | `audio`        |

Source: the `migrate-deprecated-satori-icons` README in `@hylandsoftware/satori-migrations@1.0.0`.
None of these names is used by the descriptors this product registers.

### Per-ID overrides

`extensions.overrides` is keyed by **descriptor ID, never by slot**, so a slot invented after Beta
ships is hideable, reorderable, relabellable and gateable with no schema change.

| Key           | Effect                                                                                |
| ------------- | ------------------------------------------------------------------------------------- |
| `visible`     | `false` removes the entry.                                                            |
| `order`       | Replaces the packaged order.                                                          |
| `label`       | Replaces the packaged text with a **literal**, in every language. See the note below. |
| `rule`        | Replaces the packaged rule. **`null` clears it**, ungating the entry.                 |
| `group`       | Replaces an action's group (`headerActions`, §10b). **`null`** puts it in no group.   |
| `pressedRule` | Makes an action a toggle (`headerActions`, §10b). **`null`** makes it a plain button. |

#### Relabelling: two mechanisms, and which one you want

Packaged entries carry both a `label` (the English literal) and a `labelKey` (a translation key).
The renderer prefers the key when it resolves. That gives you two ways to change the text, and
they are not interchangeable.

| You want                    | Set                                         | Result                                                                    |
| --------------------------- | ------------------------------------------- | ------------------------------------------------------------------------- |
| One wording, every language | `overrides["app.navbar.collections"].label` | Your literal, verbatim, in all locales. Translation is bypassed entirely. |
| Replace a translation key   | `labels["nav.item.collections"]` (Layer 0)  | Your text wherever that key resolves, the same in every language.         |

The manifest's `labels` map is not keyed by language: `AppTranslateLoader` layers the same map
over every language's catalogue. Per-language wording is not configurable today.

**Setting `label` disables the key for that entry**, deliberately and by design: a manifest
literal is an instruction to show exactly that string, so it must win. If you set both, `label`
wins and your `labels` entry does nothing — that is defined behaviour, not a bug, but it is the
most likely way to confuse yourself.

Your `label` is **never** treated as a translation key. It is rendered as written, so a literal
containing dots — `"v2.0 Archive"` — is safe.

Find an entry's `labelKey` in `PACKAGED_NAV_ITEMS`; they follow `nav.item.<slug>`.

```json
{
  "overrides": {
    "app.navbar.trash": { "visible": false },
    "app.navbar.collections": { "label": "Repository", "order": 5 },
    "app.navbar.administration": { "rule": "app.rules.isAdministrator" }
  }
}
```

---

## 2a. What is refused, and how you hear about it

The manifest is read **tolerantly**: something malformed costs you that slot, that entry, that
override or that one key, never the application. What it must not cost you is the explanation.
Every refusal below names what was refused, the reason and the contribution it came from, in two
places:

- **a signal on `AppExtensionsService`** — `refusedSlotEntries()` for a slot or slot entry,
  `refusedOverrides()` for a per-ID override, `refusedSections()` for a whole `slots` or
  `overrides` map, alongside `missingLayers()` and `invalidRoutes()`. The template application
  renders all five; a fork should too.
- **the browser console**, prefixed `[agentic-ui-extensions]`, **once per load**. This is where
  support looks, because the product application has no diagnostics page.

Three signals rather than one because the three are addressed differently, and a field left empty
on one of them would be worse than a list of its own. A slot refusal names the slot it belongs to.
An override belongs to no slot — `overrides` is keyed by descriptor ID precisely so a slot added
after Beta needs no schema change (§2). A map lost whole has neither a slot nor an ID, because
what went wrong is the key itself.

### In `slots`

| What you wrote                                                     | What happens                             | Reported as                                                                      |
| ------------------------------------------------------------------ | ---------------------------------------- | -------------------------------------------------------------------------------- |
| `"documentView": { … }` instead of `[ … ]`                         | the **whole slot** is dropped            | `a slot must be a list of entries, not an object`                                |
| a slot named `__proto__`                                           | the **whole slot** is dropped            | `a slot may not be named "__proto__"`                                            |
| an entry that is not an object                                     | that entry is dropped                    | `entry 2 must be an object, not a string`                                        |
| an entry with no `id`, or a non-string one                         | that entry is dropped                    | `entry 2 has no string "id"`                                                     |
| an entry whose `id` is blank or whitespace                         | that entry is dropped                    | `entry 2 has a blank "id"`                                                       |
| the same `id` twice **in one slot of one layer**                   | the two merge into one                   | `entry 2 repeats the id "…"`                                                     |
| a `group` that is not a non-blank string or `null`                 | that **key** is dropped; the entry stays | `entry 2 "group" must be a non-blank string, or null for no group, not a number` |
| a `pressedRule` that is not a rule ID, a `{ "type": … }` or `null` | that **key** is dropped; the entry stays | `entry 2 "pressedRule" must be a rule id or an object with a rule "type", …`     |

### In `overrides`

| What you wrote                                            | What happens                                        | Reported as                                                                                                 |
| --------------------------------------------------------- | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `"app.navbar.trash": true` instead of `{ … }`             | that override goes                                  | `an override must be an object, not a boolean`                                                              |
| `"app.navbar.trash": [ … ]`, or `"x"`, `3`, `null`        | that override goes                                  | `an override must be an object, not a list`                                                                 |
| an override keyed `__proto__`                             | that override goes                                  | `an override may not be keyed "__proto__"`                                                                  |
| `"group": 3`, `"group": ""`, `"group": [ … ]`             | that **key** goes; the rest of the override applies | `"group" must be a non-blank string, or null for no group, not a number`                                    |
| `"pressedRule": 42`, `""`, `true`, `{ "parameters": [] }` | that **key** goes; the rest of the override applies | `"pressedRule" must be a rule id or an object with a rule "type", or null for a plain button, not a number` |

Each message ends by saying what is left: `; the rest of the override applies`, or, when every key
in the override was refused, `; nothing else is left in the override, so it changes nothing`.

`group` and `pressedRule` are the only override keys whose **values** are checked, because a bad
one does not merely do nothing: a numeric `group` is compared with its neighbours' and draws a
divider nobody asked for. Only the shape is checked when the manifest is read. Whether a
`pressedRule` names a rule this build has is known only once rules register, so an unknown one is
reported when the entry renders instead — see §10b.

The one most worth knowing is the first. `{ "overrides": { "app.navbar.trash": true } }` looks
like it should hide the entry; it is not an override at all, and before this was reported it cost
you nothing but silence. What you want is `{ "app.navbar.trash": { "visible": false } }` — the
keys are in §2.

### A whole `slots` or `overrides` map of the wrong shape

Both keys are objects — `slots` keyed by slot ID, `overrides` keyed by descriptor ID. When either
is something else, **every entry under it in that contribution is gone**, and that is reported on
`refusedSections()`:

| What you wrote                                     | What happens                             | Reported as                                                        |
| -------------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------ |
| `"overrides": [ { "id": "…", "visible": false } ]` | **every override** in that layer is gone | `"overrides" must be an object keyed by descriptor id, not a list` |
| `"slots": "x"`, or `3`, `true`, `null`             | **every slot** in that layer is gone     | `"slots" must be an object keyed by slot id, not a string`         |

The first is the one worth knowing, and it is an easy mistake to make: a `slots` **entry** is a
list, so writing the `overrides` **map** as a list looks consistent. It is not — the map is keyed
by ID, and the ID is the key:

```json
{ "overrides": { "app.navbar.trash": { "visible": false } } }
```

The other keys of that contribution still apply, and so do your other contributions. Only the one
key is lost. An **absent** key is not a refusal, and nor is an empty one: `"overrides": {}` is a
contribution that overrides nothing, which is a perfectly good thing for a generated manifest to
write.

The contribution is named by its `$name` when it declares one, by the `$layers` entry it sits in
when that is where it was written, and by its position in contribution order otherwise
(`contribution 2`). Writing `$name` on your layer is what makes the message say which file to
open, which is most of why `$name` exists.

### What is still silent, and why

Some things have no effect and say nothing. They are listed here rather than left to be
discovered.

**Two leave an override in place that never does anything**, and are deliberate, on the §1
tolerance rule:

- **an unknown key inside an override** — `{ "visibl": false }` is kept and ignored.
- **an override for an ID nothing registers** — `"app.navbr.trash"` is kept and never matches.

Overrides are read before any descriptor registers, and you may legitimately override an ID a
library registers later, or a key a newer release adds — so a warning would fire on manifests that
are correct for the build they were written against. Check an ID against the tables in §3 onward.

**Four are about layer _names_ and _bodies_** rather than about configuration. No two of them are
the same, and the difference is how much you lose:

| What you wrote                           | What happens                                                             |
| ---------------------------------------- | ------------------------------------------------------------------------ |
| `"$references": { … }`, or a bare string | reads as an **empty** list — no layer referenced, none ignored           |
| `"$references": ["brand", 42, "acme"]`   | only the `42` is lost; `brand` and `acme` still apply. **Not** emptied   |
| `"$layers": "x"`                         | **every** named layer is gone, so every name you reference is unresolved |
| `"$layers": { "brand": "x" }`            | only `brand` is skipped; your other layers resolve and apply as written  |

`$ignoreReferenceList` reads exactly as `$references` does, in both of the first two rows.

The two `$references` rows say nothing, because a name that was never read is a name nothing can go
looking for.

The two `$layers` rows are about **a name that will not resolve**, and they surface on
`missingLayers()` (§12) — but only for a name this contribution's own `$references` actually
resolves. So `"$layers": "x"` reports every name you reference and do not ignore, and one bad body
reports just that one. Three lookups never happen, so three stay silent:

- **a name you reference _and_ also list in `$ignoreReferenceList`.** Ignored names are dropped
  before the lookup.
- **a name reached only by a _nested_ `$references`**, inside a layer you referenced. References
  resolve one level deep (§12), so the inner list is metadata and is skipped.
- **a body nothing references at all.** There is no lookup to fail.

**None of that means ignoring a layer silences it.** Resolving a layer _name_ and reading a
layer's _configuration_ are different passes, and only the first depends on references. Every
object-shaped `$layers` body is **read** whether or not it is referenced or ignored — so a
malformed `slots` or `overrides` _inside_ one is reported exactly as the tables above describe,
sourced `$layers.<name> of <parent>`. You hear about a typo in a layer you are not currently
using, which is deliberate: §12 says the same, and the message names the layer rather than
implying it took effect.

These are about layer **resolution** rather than configuration, which is why `refusedSections()`
covers only `slots` and `overrides`.

### A repeated `id` across layers is **not** reported, and that is deliberate

Reusing an `id` is the override mechanism, not a mistake:

- a `$references` layer patching an entry an earlier layer declared (§12);
- a `slots` entry reusing a **packaged** `id`, which patches the packaged descriptor — minus its
  `action`, per §1;
- your own extension library re-registering an `id` through `provideSatoriExtensions` (§14).

A diagnostic on any of those would fire on every correctly layered manifest, so none of them says
anything. **The one case that is reported is two entries with the same `id` inside a single slot of
a single layer** — there is no override to express there, because you would have edited the row, so
it is a copy-paste duplicate.

**At most one of your two rows reaches the slot, and which fields it carries is not specified** —
not in this document, not in the diagnostic, and nowhere you can rely on. It varies with where your
layers sit, which of them set the same slot, which side of the merge the duplicates land on,
whether an earlier layer already declared that `id`, and whether the field holds a string or a
structure. A later `"<slot>.$replace"` can leave **no** row at all. A manifest must not depend on
any of it.

One thing is guaranteed, and it is the one that matters: on an `id` whose descriptor was
**registered in code** — ours, or your own Layer 2 library's — that registered `action` is never
rebindable, whatever you write, because that is a check in the registry rather than a property of
the merge (§1).

The remedy is the same whatever happens, which is why the diagnostic gives only the remedy: **give
each entry its own `id`.** If you meant to change an entry you already declared, edit that entry; to
override one of ours, use `overrides` (§2) or declare an `id` of your own.

> **Eight** review findings across PRs #534 and #537 went into that paragraph, each refuting a
> different attempt to state the outcome as a rule — including "the later entry wins", a carve-out
> for `action`, four different conditions on the layer stack, a guarantee for rows that set every
> field, and finally "exactly one row survives". The outcome is a property of ACA's merge semantics
> meeting the registry's across a whole stack, not of the duplicate, and `extension-merge.ts` is a
> pinned reproduction of that merge. Measured stacks are in `app-extensions.service.spec.ts`;
> nothing short enough for this document has survived contact with the next stack anyone tried.

Entries dropped for an unreachable `path` are reported the same way, on
`invalidRoutes()` — see §11.

---

## 3. `navbar` — the packaged navigation

Registered by `PACKAGED_NAV_ITEMS` in `libs/shared/extensions/src/lib/nav-items.ts`.

| ID                              | Label                    | Path                   | Order | Rule                                 | Notes                 |
| ------------------------------- | ------------------------ | ---------------------- | ----- | ------------------------------------ | --------------------- |
| `app.navbar.knowledgeDiscovery` | Knowledge Discovery      | `/knowledge-discovery` | 10    | —                                    | Disabled              |
| `app.navbar.dashboard`          | Dashboard                | `/dashboard`           | 20    | —                                    | —                     |
| `app.navbar.browse`             | Browse                   | `/browse`              | 30    | `core.not(app.rules.isExternalUser)` | —                     |
| `app.navbar.assets`             | Assets                   | `/documents`           | 40    | —                                    | —                     |
| `app.navbar.collections`        | Collections              | `/collections`         | 50    | `core.not(app.rules.isExternalUser)` | —                     |
| `app.navbar.personalSpace`      | Personal Space           | `/personal-space`      | 60    | —                                    | —                     |
| `app.navbar.recentlyViewed`     | Recently viewed          | `/recently-viewed`     | 70    | —                                    | —                     |
| `app.navbar.favorites`          | Favorites                | `/favorites`           | 80    | `core.not(app.rules.isExternalUser)` | —                     |
| `app.navbar.clipboard`          | Clipboard                | `/clipboard`           | 90    | —                                    | —                     |
| `app.navbar.configurableView`   | User’s Configurable View | `/configurable-view`   | 100   | —                                    | Prototype placeholder |
| `app.navbar.tasks`              | Tasks                    | `/tasks`               | 110   | —                                    | —                     |
| `app.navbar.expiredQueue`       | Expired Queues           | `/expired-queue`       | 120   | —                                    | —                     |
| `app.navbar.administration`     | Administration           | `/administration`      | 130   | `app.rules.hasAdministrationAccess`  | —                     |
| `app.navbar.trash`              | Trash                    | `/trash`               | 140   | `core.not(app.rules.isExternalUser)` | —                     |

The optional search queue registers `app.navbar.search` in the navbar extension slot and resolves it
independently through `APP_SEARCH_QUEUE_ITEM`. Manifest labels, paths, visibility and rules apply to
the queue; a hidden or unresolved descriptor does not open a fallback drawer. `APP_NAV_ITEMS` excludes
this stable ID from the rendered sidebar. Global search is opened from the header.

A share recipient, a `transient/` user, gets Browse, Favorites, Collections and Trash hidden by
default through `app.rules.isExternalUser`. This is presentation only: the server still refuses those
paths. A manifest that wants one of them shown to recipients too clears its rule:

```json
{ "overrides": { "app.navbar.favorites": { "rule": null } } }
```

`app.navbar.browse` is the one browse entry, at `/browse`.

**Hiding an entry hides the navigation, not the route.** `{"visible": false}` and a
denying `rule` both remove the entry from the sidebar; neither removes the route,
and a user with the URL still reaches the page. The page keeps its title when
hidden, because the title falls back to the packaged label — a hidden entry
should not turn the page heading into the product name. Removing access is a
Nuxeo ACL or a route guard, not a manifest edit.

`app.navbar.settings` exists as the settings drawer entry and is rendered by the shell rather than
resolved from the slot; it is listed for ID reservation, not as an extension point.

Adding an entry:

```json
{
  "slots": {
    "navbar": [
      {
        "id": "acme.navbar.contracts",
        "label": "Contracts",
        "path": "/browse/default-domain/contracts",
        "icon": "folder",
        "order": 35,
        "hasDrawer": true
      }
    ]
  }
}
```

`hasDrawer: true` opens the secondary drawer. Its content comes from the `sidebar` slot — see
section 6. Without a registered sidebar component the drawer shows a placeholder, which is a
supported state but not a useful one.

---

## 3a. `adminPages` — the pages of Administration

Registered by `PACKAGED_ADMIN_PAGES` in `libs/shared/extensions/src/lib/admin-pages.ts` and read
through `APP_ADMIN_PAGES`. One list drives the Administration column, the "Administration page"
select on narrow screens, and the subtitle in each page's header.

| ID                        | Label          | Path                             | Order | Rule                                |
| ------------------------- | -------------- | -------------------------------- | ----- | ----------------------------------- |
| `app.admin.analytics`     | Analytics      | `/administration/analytics`      | 10    | `app.rules.isAdministrator`         |
| `app.admin.usersGroups`   | Users & Groups | `/administration/users-groups`   | 20    | `app.rules.hasAdministrationAccess` |
| `app.admin.vocabularies`  | Vocabularies   | `/administration/vocabularies`   | 30    | `app.rules.hasAdministrationAccess` |
| `app.admin.audit`         | Audit          | `/administration/audit`          | 40    | `app.rules.hasAdministrationAccess` |
| `app.admin.cloudServices` | Cloud Services | `/administration/cloud-services` | 50    | `app.rules.isAdministrator`         |
| `app.admin.nxqlSearch`    | NXQL Search    | `/administration/nxql-search`    | 60    | `app.rules.isAdministrator`         |

A power user sees Users & Groups, Vocabularies and Audit. Both rules fail closed.

A Layer 2 library can replace a packaged page by registering a descriptor with the same ID in
`provideSatoriExtensions({ slots: { adminPages: [...] } })`. The packaged pages are added only
for the IDs nothing has registered yet, so the replacement is the one listed, and the one the
header names. A replacement replaces the whole descriptor, so give it every packaged field you
want to keep, the ones in the table above and the two that are not:

- without the packaged `rule`, a page meant for full administrators is listed for power users too;
- without its `order`, it moves to the end of the list, so a replacement of the first page is no
  longer where `/administration` lands;
- without `labelKey` (`drawer.administration-<page>`), its name is your `label` in every language;
- without `descriptionKey` (`admin.pages.<page>.description`), the header shows no subtitle.

A replacement with a path of its own needs its own route; the packaged route still opens, under
the packaged page's name. To hide, reorder or relabel a packaged page without replacing it, use
the manifest's `overrides`.

Each descriptor has `label`, optional `labelKey`, optional `descriptionKey` (the subtitle) and
`path`. A path must be one or more segments under `/administration/`, such as
`/administration/retention`, each made of ASCII letters, digits and `- . _ ~`. Anything else is
dropped: a path outside Administration, `/administration` itself, a trailing or doubled slash, a
query, a fragment, matrix parameters (`;a=1`), parentheses, spaces, accented letters, `+`, `%`
escapes, and `.` or `..` segments. The page that is current is the one whose path is the longest
prefix of the URL, so a user's detail page keeps Users & Groups current.

**Hiding a page hides the entry, not the route.** Analytics, Cloud Services and NXQL Search keep
`fullAdministratorGuard` on their routes, and Nuxeo checks every call.

Adding a page of your own takes two entries: a route (section 11) serving your Layer 2
component, and the descriptor that lists it. The route's path is relative; the descriptor's is
absolute. Nothing checks that the two match: a descriptor without its route is still
listed, opens "not found", and, when it is the first page listed, is where `/administration`
lands.

**What a page of your own does not get.** A manifest route is added beside the packaged
Administration routes, not inside them, so:

- **No route guard.** The descriptor's `rule` only decides who sees the entry in the column and
  the select. Anyone signed in who opens `/#/administration/<name>` gets your component, and a
  manifest route cannot carry a guard of its own. Your component must check access itself, and
  every Nuxeo call it makes is still checked by the server, which is the actual control.
- **No page frame.** The packaged pages sit in a frame with a `24px 32px` gutter. Yours renders
  in the shell's page area directly, so give it that padding yourself. The Administration header,
  the column and the current entry still appear, because those follow the URL.

```json
{
  "slots": {
    "routes": [
      {
        "id": "acme.routes.retention",
        "path": "administration/retention",
        "componentId": "acme.components.retention"
      }
    ],
    "adminPages": [
      {
        "id": "acme.admin.retention",
        "label": "Retention",
        "path": "/administration/retention",
        "order": 45,
        "rule": "app.rules.hasAdministrationAccess"
      }
    ]
  }
}
```

---

## 3b. Administration > Analytics > Search — hidden filters and filter names

The Search tab's "Most used filters" chart counts the search fields users filled in, as Nuxeo logs them
(`<schema>:<field>`, such as `advanced_content:ecm_parentId`). Some of those are the search's own state rather
than a filter a user chose, so they are left out before the first five are shown. Both the list of hidden
filters and the names shown are Layer 0: a manifest fragment changes them, with no rebuild.

**Hidden filters.** The manifest's `presets["analytics.search"].hiddenFilters`: a list of patterns, each
matched against the whole field id, case-sensitive, where `*` stands for any characters.

| Packaged pattern | Hides                                                                |
| ---------------- | -------------------------------------------------------------------- |
| `saved:*`        | every field of the `saved` schema: the page number, the stored query |
| `*:ecm_trashed`  | the trashed flag the search forms send, in any schema                |

Your list **replaces** ours, so repeat the packaged patterns you want to keep; `[]` hides nothing. A
value that is not a list leaves ours in force, and an entry that is not text, is blank or is longer than
200 characters is ignored. A later fragment's `analytics.search` replaces an earlier one's as a whole.
The chart is drawn from the 15 most used filters, so a list that hides more than ten of them leaves fewer
than five to show.

```json
{
  "version": 1,
  "presets": {
    "analytics.search": { "hiddenFilters": ["saved:*", "*:ecm_trashed", "*:dc_nature_agg"] }
  }
}
```

**Filter names.** A field is shown by the translation key `admin.analytics.search.filter.<field>`, with
the schema prefix and a trailing `_agg` dropped: `defaults:dc_creator_agg` reads
`admin.analytics.search.filter.dc_creator` ("Author"). A field with no entry is shown as its id. Give one
a name, or rename ours, with the manifest's `labels` (section 2, "Relabelling"), the same in every
language:

```json
{ "version": 1, "labels": { "admin.analytics.search.filter.acme_priority": "Priority" } }
```

Two filters shown with the same name get their id in brackets. Searches logged with no type name
are labelled by `admin.analytics.search.other-searches` ("Other searches").

**Hiding a filter here is not a security control.** The page is for administrators, and the same counts
are in the audit index the server lets them read.

---

## 4. `rules` — the registered predicates

Referenced as a bare string (`"app.rules.canWrite"`) or as an object with parameters
(`{ "type": "core.every", "parameters": [...] }`). `parameters` must be a JSON array; anything
else — `"parameters": "File"` with the brackets forgotten — is read as an empty list rather than
breaking the slot it sits in.

### Document rules

Registered by `DOCUMENT_RULE_EVALUATORS`. These wrap the existing pure predicates in
`libs/shared/nuxeo-client/src/lib/utils/document-permissions.ts` — the permission logic is unchanged.

| ID                               | True when                                                                            |
| -------------------------------- | ------------------------------------------------------------------------------------ |
| `app.rules.canWrite`             | The user has `Write` or `WriteProperties` on the focused document                    |
| `app.rules.canRemove`            | The user has `Remove`                                                                |
| `app.rules.canAddChildren`       | The user has `AddChildren`                                                           |
| `app.rules.canManagePermissions` | The user has `WriteSecurity` or `Everything`                                         |
| `app.rules.canPublish`           | Web UI's `isPublishable`: see below                                                  |
| `app.rules.hasDocument`          | A document is in focus                                                               |
| `app.rules.isType`               | The focused document's type is one of the `parameters`                               |
| `app.rules.hasFacet`             | The focused document carries at least one facet in `parameters`                      |
| `app.rules.hasMimeType`          | The main file MIME type matches any exact type or family (`image/*`) in `parameters` |
| `app.rules.hasFile`              | The focused document holds a main file (`file:content`)                              |
| `app.rules.isTrashed`            | The focused document is in the trash                                                 |
| `app.rules.isNotTrashed`         | A document is in focus and is not in the trash                                       |

`app.rules.canPublish` is Nuxeo Web UI's `isPublishable`: the focused document is not a proxy, a
record or in the trash, carries the `Publishable` facet, and the user has `WriteVersion`. It is
true on a version — Web UI publishes a version as it is — and needs no version to exist, because
publishing a live document creates one.

`app.rules.isType` and `app.rules.hasFacet` take the type or facet names as `parameters`, matched
exactly — Nuxeo names are case-sensitive. With no string parameters — or `parameters` that is not
an array — both answer `false`, so a misconfigured entry is hidden rather than shown everywhere.
Nuxeo Web UI offers the same two tests through `nuxeo-filter`'s `type` and `facet`. Show the
Publishing tab only on Case and Claim documents:

```json
{
  "overrides": {
    "app.tabs.publishing": {
      "rule": { "type": "app.rules.isType", "parameters": ["Case", "Claim"] }
    }
  }
}
```

and negate with `core.not`, or combine with `core.every` — `hasFacet("Versionable")` alongside
`isType("Claim")` is an ordinary composite.

**Scope, stated plainly.** "The focused document" means the document open on
`/#/doc/:uid`. That page is the only surface that publishes one, and it clears it
when you navigate away, so all ten answer `false` everywhere else — with one
exception: browse's row menu (section 10a) resolves its own slot with each row's
document in focus, for that slot only. In particular the two
type rules gate document-detail **tabs and toolbar actions**; they cannot vary browse list
columns by type, because a list has no single focused document. An earlier
version of this document described the first five as functional with no caveat
while nothing populated the context at all, so they answered `false` everywhere.
That is fixed; the remaining limit is which surfaces have a focused document.

### Selection rules

| ID                               | True when                               |
| -------------------------------- | --------------------------------------- |
| `app.rules.hasSelection`         | At least one document is selected       |
| `app.rules.hasSingleSelection`   | Exactly one document is selected        |
| `app.rules.hasMultipleSelection` | More than one document is selected      |
| `app.rules.canWriteSelection`    | Every selected document is writable     |
| `app.rules.canRemoveSelection`   | Every selected document is removable    |
| `app.rules.isTrashedSelection`   | Every selected document is in the trash |

The first three read the selection **count**, which the shell publishes, so they
are live and `app.bulkActions.compare` uses one of them today.

**Caveat:** the last three read the selection's **documents**, which only the Trash page's
header publishes (section 10b, NXSAT-883: the trash search returns the documents it lists). Everywhere
else `SelectionService` tracks IDs, labels and previews — not documents — so there is nothing to
test and all three answer `false`. In the Trash the documents come from a search that asks for no
permissions, so `canWriteSelection` and `canRemoveSelection` still answer `false` there. Reference
`isTrashedSelection` only together with `app.rules.isTrashed`, as the packaged entries do:
`core.some(isTrashed, isTrashedSelection)` is "the targets are in the trash", one or several.

### User rules

These three **fail closed**: if one is referenced before it is registered, it
denies rather than permits.

| ID                                  | True when                                                                                                            |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `app.rules.isAdministrator`         | The user is in `administrators`                                                                                      |
| `app.rules.isPowerUser`             | The user is in `powerusers`                                                                                          |
| `app.rules.hasAdministrationAccess` | Either of the above                                                                                                  |
| `app.rules.isExternalUser`          | The user is an external share recipient (`transient/`), who can open none of Browse, Favorites, Collections or Trash |

`rule: null` in an override still clears the gate, so a customer who genuinely
wants an entry ungated has a Layer 1 route to it. Fail-closed is about the
unknown-ID case, not about making the gate un-overridable.

### Surface-state rules

Registered by `SURFACE_RULE_EVALUATORS`. Where the document rules above read the
document, these read what the open surface has published about its own state —
whether the document is already a favourite, whether an operation is in flight.
They exist so that a **toggle** is two addressable descriptors rather than one
descriptor whose label the component rewrites: `app.toolbar.addToFavorites` and
`app.toolbar.removeFromFavorites` are separate ids gated by opposite rules, so a
manifest can relabel, reorder or hide either half and the label it sets is the
label that renders.

| ID                        | True when                                          |
| ------------------------- | -------------------------------------------------- |
| `app.rules.isFavorite`    | The focused document is in the user's favourites   |
| `app.rules.isLocked`      | The focused document is locked                     |
| `app.rules.isSubscribed`  | The user has notifications on the focused document |
| `app.rules.isInClipboard` | The focused document is in the clipboard           |
| `app.rules.hasVersion`    | The focused document has at least one version      |
| `app.rules.isAiEnabled`   | The AI feature flag is on                          |
| `app.rules.isNote`        | The focused document's type is `Note`              |
| `app.rules.isNotBusy`     | None of the named operations is in flight          |

Only the positive form of each is registered. The negative half is an ordinary
composite a manifest can write for itself:
`{ "type": "core.not", "parameters": ["app.rules.isFavorite"] }`.

`app.rules.isNote` is the exception in this table: it reads the focused document, not
something the surface published, and answers exactly as
`{ "type": "app.rules.isType", "parameters": ["Note"] }`. It used to read a `note` flag
that document detail derived from that same document, so its answer is unchanged on every
surface. It stays registered by `SURFACE_RULE_EVALUATORS`.

`app.rules.isNotBusy` takes the operation names as parameters, because an
operation name is data rather than contract:
`{ "type": "app.rules.isNotBusy", "parameters": ["trash"] }`. With no parameters
it is vacuously true. The packaged toolbar uses it as an `enabledRule`, so a
control greys out while its own request is in flight instead of disappearing.

**Same caveat as the document rules.** These describe the surface, not the
server. Nuxeo evaluates the real permission on every operation regardless.

### Composites and constants

| ID           | Semantics                                       |
| ------------ | ----------------------------------------------- |
| `core.every` | All nested rules pass. Empty list is `true`.    |
| `core.some`  | Any nested rule passes. Empty list is `false`.  |
| `core.not`   | True when **every** nested rule is false (NOR). |
| `core.true`  | Always `true`.                                  |
| `core.false` | Always `false`.                                 |

```json
{
  "overrides": {
    "app.navbar.trash": {
      "rule": {
        "type": "core.every",
        "parameters": ["app.rules.isAdministrator", "app.rules.hasDocument"]
      }
    }
  }
}
```

A self-referential or mutually recursive composite is broken rather than allowed to overflow the
stack; the cycle evaluates to `true`.

---

## 5. `bulk-actions` — the packaged actions over a selection

Registered by `PACKAGED_BULK_ACTIONS` in
`libs/shared/extensions/src/lib/packaged-actions.ts`, rendered by the selection
topbar that appears when at least one document is selected.

| ID                                | Label               | Icon            | Order | Enabled when                     |
| --------------------------------- | ------------------- | --------------- | ----- | -------------------------------- |
| `app.bulkActions.downloadZip`     | Download All as Zip | `download`      | 10    | always                           |
| `app.bulkActions.addToCollection` | Add to Collection   | `library_add`   | 20    | always                           |
| `app.bulkActions.compare`         | Compare             | `compare`       | 30    | `app.rules.hasMultipleSelection` |
| `app.bulkActions.addToClipboard`  | Add to Clipboard    | `content_paste` | 40    | always                           |
| `app.bulkActions.publish`         | Publish Document    | `publish`       | 50    | always                           |
| `app.bulkActions.delete`          | Delete selected     | `delete`        | 60    | always                           |

None of them carries a `rule`, deliberately: all six are offered whatever the
user may do with the selection, exactly as they were before they became
descriptors. **Nuxeo decides whether the operation succeeds**, server-side, on
every one of them. Adding `app.rules.canRemoveSelection` to Delete would hide it
from everyone, because that rule is still inert — see section 4.

`app.bulkActions.publish` opens the Publish dialog for the first selected document, through
`nxs.components.publishDialog` (section 6) — the dialog `app.toolbar.publish` opens too. To change
the dialog for both, register your own component under that ID; to change what the action does,
register a handler for the action ID.

Adding your own:

```json
{
  "slots": {
    "bulk-actions": [
      { "id": "acme.bulkActions.archive", "label": "Archive", "icon": "inventory_2", "order": 15 }
    ]
  }
}
```

The descriptor decides where and when; a registered handler decides what. A
descriptor with no handler renders and is inert rather than throwing, so a
manifest can be written before the Layer 2 library that backs it ships.

```ts
import { ExtensionActionRegistry } from '@nuxeo/satori-platform/extensions';

inject(ExtensionActionRegistry).register({
  'acme.bulkActions.archive': inject(AcmeArchiveActionService),
});
```

Handlers are objects with an `execute(context)` method — the usual
service shape. Re-registering one of our IDs replaces
the behaviour without forking, and it stays replaced: the packaged surfaces
register their own handlers in a lower-precedence tier, so yours answers whether
it was registered before or after the page that ships the ID, and navigating away
from that page does not withdraw it.

`register()` returns a registration. A handler that closes over a component must
withdraw it — `registration.unregister()` — when that component is destroyed, or
the registry keeps the destroyed component reachable. Withdrawal is per
registration and never by ID alone, because an ID is shared: yours and ours can
both be registered under `app.toolbar.delete` at once.

Section 14 has the full rules, including why your handler outranks ours whatever the
registration order. Prefer it over this paragraph if the two ever disagree.

---

## 5a. `collection-actions` and `collection-card-menu` — the Collections pages

Registered by `PACKAGED_COLLECTION_ACTIONS` and `PACKAGED_COLLECTION_CARD_ACTIONS` in
`libs/shared/extensions/src/lib/packaged-actions.ts`. The first is the action bar in the header of a
collection page; the second is the 3-dot menu on each card of the Collections landing, resolved per
collection with that collection as `document`.

| ID                                   | Label                           | Icon          | Order | Placed          |
| ------------------------------------ | ------------------------------- | ------------- | ----- | --------------- |
| `app.collectionActions.edit`         | Edit collection                 | `pencil`      | 10    | row             |
| `app.collectionActions.notify`       | Notify me about this collection | `bell`        | 20    | row             |
| `app.collectionActions.details`      | Show details                    | `thumbnails`  | 30    | row             |
| `app.collectionActions.permissions`  | Permissions                     | `users`       | 40    | behind More     |
| `app.collectionActions.history`      | History                         | `restore`     | 50    | behind More     |
| `app.collectionActions.lock`         | Lock                            | `lock`        | 60    | behind More     |
| `app.collectionActions.export`       | Export                          | `file_export` | 70    | behind More     |
| `app.collectionActions.delete`       | Delete collection               | `trash`       | 80    | behind More     |
| `app.collectionActions.openLocation` | Open original location          | none          | 90    | one file ticked |
| `app.collectionCardMenu.open`        | Open                            | `view`        | 10    | card menu       |
| `app.collectionCardMenu.permissions` | Permissions                     | `users`       | 20    | card menu       |
| `app.collectionCardMenu.history`     | History                         | `restore`     | 30    | card menu       |
| `app.collectionCardMenu.delete`      | Delete collection               | `trash`       | 40    | card menu       |

None carries a `rule`: whether the person may edit or delete a collection, and whether it can be
locked, are read from the collection's own permissions by the page after the slot resolves, so an
entry the person may not use is not offered. **Nuxeo decides whether the operation succeeds.**
Notify me, Lock and Show details swap their text and icon with the collection's state, so a
relabelling in a manifest reaches the default state only. A descriptor a manifest adds is offered
and runs the handler registered for its id through `ExtensionActionRegistry`.

---

## 6. `sidebar` — drawer components

Two mechanisms share this name, and the distinction matters.

- The IDs in the table below are **component-registry** IDs, not slot
  descriptors. The drawer resolves them by convention: a nav entry
  `app.navbar.<name>` is served by a registered component `app.sidebar.<name>`.
  That is what a manifest-added nav entry picks up with no further wiring.
- The `sidebar` **slot** is consulted first, and has **no packaged entries**.
  Contribute a descriptor there — `{ "id": "acme.navbar.contracts", "componentId":
"app.sidebar.searchFilters" }` — when you want a nav entry served by a component
  whose ID does not follow the convention.

An earlier version of this document listed the slot as "Implemented" and pointed
at the table below, conflating the two.

Components are referenced by ID and must already be compiled in. Contributing a new one is Layer 2.

| Component ID                           | Renders                                                                                                                                                  |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app.sidebar.assets`                   | Asset facet filters                                                                                                                                      |
| `app.sidebar.searchFilters`            | Search filter panel                                                                                                                                      |
| `app.sidebar.trashFilters`             | Trash filter panel                                                                                                                                       |
| `app.page.contracts`                   | A full-page surface, for the `routes` slot                                                                                                               |
| `nxs.components.permissionsPanel`      | Local and inherited permissions in the document-detail, browse and collection Permissions tabs                                                           |
| `nxs.components.adminUsersGroupsPage`  | The users and groups administration screen at `/administration/users-groups`: search, recently created, and create, edit and delete for users and groups |
| `nxs.components.adminUserDetailsPage`  | One user at `/administration/users-groups/user/:userId`: profile, groups, and direct and group permissions                                               |
| `nxs.components.adminGroupDetailsPage` | One group at `/administration/users-groups/group/:groupId`: members, nested groups, and permissions                                                      |
| `nxs.components.publishDialog`         | The Publish dialog that `app.toolbar.publish` and `app.bulkActions.publish` both open                                                                    |
| `nxs.components.taskDetail`            | The task panel of the Tasks page at `/tasks/:taskId`: a task's actions, abandon, delegate, reassign, workflow graph                                      |
| `nxs.components.trashList`             | The trash at `/trash`: trashed documents as a table, grid or list, with restore (and Undo) and permanent delete for one document or a selection          |
| `nxs.components.storyboard`            | The strip of frames under a video that seeks it, wherever the document viewer shows a video — the document page's View tab and the asset screens         |
| `nxs.components.assetGrid`             | The cards of the asset search screen's grid view at `/documents`: thumbnail, name, type pill and the selection checkbox                                  |
| `nxs.components.profileFlyout`         | The account profile flyout opened from the avatar at the end of the header: identity, email, time zone, Dark theme switch and the profile menu           |
| `nxs.components.assetFacetsDrawer`     | The faceted filter panel inside the assets drawer: full-text box, a collapsible group per facet with its counts, and reset / save-as / search            |

**The three administration components render no page heading and no outer padding** (since
NXSAT-942). Inside Administration the frame gives them both: the 24px 32px gutter, the
"Administration" header and the page name for screen readers. A user's or group's name is an `h2`.
A route of your own that mounts one outside Administration must add the padding and a heading
itself.

`app.page.contracts` is the first component registered for the **`routes`** slot rather than for a
drawer, and it exists because that slot went live with **no component in the product able to serve
it** — live and unusable, which is the "registered surface with no consumer" failure this programme
has been caught by before. Route to it, and give it a nav entry, entirely from a manifest:

```json
{
  "extensions": {
    "slots": {
      "routes": [{ "id": "app.page.contracts", "path": "contracts" }],
      "navbar": [
        { "id": "acme.navbar.contracts", "label": "Contracts", "path": "/contracts", "order": 15 }
      ]
    }
  }
}
```

Several nav entries may point at one page; `inputs` on the route descriptor is how you vary what it
shows. The component itself must be compiled in — **that** part is Layer 2, once. Everything after
it, including moving the page, renaming it and rule-gating it, is Layer 1 and needs no build.

The packaged nav entries with bespoke drawer markup (browse tree, tasks, clipboard, favorites,
collections, recently viewed, expired queue, personal space, settings, administration) are rendered
directly by the shell and are not addressable as sidebar components in Beta.

By convention a nav item `app.navbar.<name>` is served by `app.sidebar.<name>`. A manifest-added nav
item whose ID follows the convention picks up a registered component with no further wiring.

---

## 6a. `nxs.primitives.*` — Satori if available, Material otherwise

Thirteen component-registry IDs for the primitives. Eleven have a Satori twin; `banner` and
`chipSet` have no Satori wrapper yet, so they stay Material-only. Each resolves to a Material
implementation from `@nuxeo/satori-platform/components`, and all but those two to a Satori-backed
one when `@nuxeo/satori-platform/components-satori` is provided after it. That second entry point is the only
one in the package that imports `@hylandsoftware/satori-ui`, an **optional** peer: without GitHub
Packages access, leave it out and every ID still resolves, on Material.

| Component ID                 | Inputs (all text arrives translated)                                                                                         | Material implementation       | Satori-backed by                                         |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------- | -------------------------------------------------------- |
| `nxs.primitives.avatar`      | `initials`, `color`, `size`, `label`                                                                                         | `NxsAvatarComponent`          | `sat-avatar`                                             |
| `nxs.primitives.breadcrumbs` | `items`, `label`                                                                                                             | `NxsBreadcrumbsComponent`     | `sat-breadcrumbs`                                        |
| `nxs.primitives.tag`         | `label`, `color`                                                                                                             | `NxsTagComponent`             | `sat-category-tag`                                       |
| `nxs.primitives.statusTag`   | `label`, `status`, `hideIcon`                                                                                                | `NxsStatusTagComponent`       | `sat-status-tag`                                         |
| `nxs.primitives.richTooltip` | `heading`, `content`, `triggerLabel`, `icon`                                                                                 | `NxsRichTooltipComponent`     | `sat-rich-tooltip`                                       |
| `nxs.primitives.errorState`  | `status`, `heading`, `headingLevel`, `retryable`, `retryHandler`                                                             | `NxsErrorStateComponent`      | `sat-401-error-state` … `sat-500-error-state`            |
| `nxs.primitives.tabs`        | `tabs`, `label`, `selectedIndex`, `body`, `selectHandler`, `activation`                                                      | `NxsTabsComponent`            | `sat-navigation-tabs`                                    |
| `nxs.primitives.actionBar`   | `actions`, `label`, `moreLabel`, `actionHandler`, `targetName`                                                               | `NxsDocumentToolbarComponent` | Satori's action-bar button, `button[satActionBarButton]` |
| `nxs.primitives.card`        | `heading`, `subheading`, `selected`, `selectionLabel`, `selectionHandler`, `openHandler`, `media`, `headerAction`, `actions` | `NxsCardComponent`            | `sat-interactive-card`                                   |
| `nxs.primitives.emptyState`  | `heading`, `headingLevel`, `message`, `icon`, `actions`                                                                      | `NxsEmptyStateComponent`      | `sat-empty-state`                                        |
| `nxs.primitives.upload`      | `label`, `buttonLabel`, `multiple`, `accept`, `disabled`, `filesHandler`                                                     | `NxsDropzoneComponent`        | `sat-upload-field`                                       |
| `nxs.primitives.banner`      | `message`, `tone`, `announce`, `actions`                                                                                     | `NxsBannerComponent`          | — (Material only for now)                                |
| `nxs.primitives.chipSet`     | `items`, `label`, `removeHandler`                                                                                            | `NxsChipSetComponent`         | — (Material only for now)                                |

Both implementations of an ID declare the same inputs (`Nxs…Inputs` in `/components`; a spec in
`/components-satori` compares them), so whoever renders an ID passes the same `componentInputs`
whichever is registered. Registration layers like every other contribution — in provider order,
later wins per ID — so the order is the mechanism:

```ts
providers: [
  provideNxsComponents(), // Material, from @nuxeo/satori-platform/components
  provideNxsSatoriComponents(), // optional: Satori, from @nuxeo/satori-platform/components-satori
  provideSatoriExtensions({ components: { 'nxs.primitives.tag': AcmeTag } }), // yours wins
];
```

A host that shows `nxs-tag-editor` also lists `provideNxsTagWrites()` once in the same providers.
It registers no ID; it keeps the editor's tag changes for as long as the application runs, so
closing the panel that holds the editor mid-change neither cancels nor drops one, and the next
editor for that document shows what Nuxeo stored.

`provideNxsSatoriComponents()` also needs what any Satori host provides: `provideSatori()` for the
theme and icons, and Satori's `sat.*` catalogue in ngx-translate (upstream's
`provideAndConfigureSatoriUITranslations`, or seeded into your own loader). Without the catalogue
the breadcrumbs' landmark and the tooltip's close hint render as raw keys. An override of yours
implements the matching `Nxs…Inputs` interface.

**Callbacks and templates are inputs.** A `lib-extension-outlet` sets inputs and does nothing else:
it projects no content and binds no outputs. So the IDs that need either take it as an input —
`retryHandler` on the error state; `body`, the template every tab's body renders from, and
`selectHandler` on the tabs; `actionHandler` on the action bar; on the card, `openHandler`,
`selectionHandler` and the `media`, `headerAction` and `actions` templates; on the empty state, the
`actions` template; on the upload, `filesHandler`, since its Material implementation reports files
through an output a host using the element can still bind — both are called, so a host never has to
pick. A host using the element instead of the ID may project the empty state's actions
as content, which both implementations also accept. `selectHandler` is called whenever the
selection changes, whoever changed it, but not for the first; `actionHandler` never for a disabled
entry. The Material implementations take the same inputs and keep their outputs
(`selectedIndexChange`, `selected`) for a template that renders them directly.

**What a click on a card does.** Both implementations open the item from the heading and from a
click anywhere on the card that is not on another control, and neither opens it from the checkbox or
from a button you pass in `headerAction` or `actions`. The one difference: on Satori a click on the
few pixels of padding _around_ those controls opens the item, where on Material it does nothing. A
replacement you register decides this for itself.

**Where packaged screens render them.** The screens place no `sat-avatar`, `sat-category-tag` or
`sat-breadcrumbs` of their own: each of those uses is resolved through its ID, so an override of the
ID reaches it. The uses resolved by ID are these:

| Component ID                 | Rendered on                                                                                                                                                                                         |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `nxs.primitives.avatar`      | browse (the history tab's users, the info panel's creator and contributor, activity), document detail (activity), the collection page (the history tab's users), the dashboard, `nxs-document-list` |
| `nxs.primitives.tag`         | browse (a trashed child's type), search (a list row's type), document detail (the AI primary category, a publication's version), trash, `nxs-document-list`                                         |
| `nxs.primitives.breadcrumbs` | browse, document detail, the collection page, the tasks page                                                                                                                                        |
| `nxs.primitives.statusTag`   | browse, document detail, the collection page                                                                                                                                                        |
| `nxs.primitives.card`        | browse's, search's and the trash's card views, one per document; the card shows the type as its subheading                                                                                          |
| `nxs.primitives.tabs`        | document detail's tab strip (sections 8 and 9), Administration > Analytics' tab strip                                                                                                               |
| `nxs.primitives.actionBar`   | document detail's header action row (sections 8 and 9)                                                                                                                                              |

Search shows no avatar, breadcrumb trail or status tag.

Banners and chip sets resolve through their own IDs too. Document detail's trashed-document and
version banners, search's AI error banner and create-import's two location hints render through
`nxs.primitives.banner`; create-import's subject, nature and coverage chips and the search filters'
chips render through `nxs.primitives.chipSet`. The banners pass their message and buttons as
`componentInputs`, and the chip sets pass `removeHandler`, since the outlet binds no outputs. Each
keeps its built-in element as the fallback, and each sits in a wrapper that carries the layout, so
the layout holds whichever component the ID resolves to. Document detail's workflow, task-action
and AI error banners are still `sat-banner`, as are the other `sat-*` uses noted below.

Breadcrumb page layout belongs to the screen, not the registered implementation. Browse,
document detail, collections and tasks wrap both the outlet and its fallback in the same layout
container, preserving spacing and compact header typography when the registration changes.
The built-in Material breadcrumb inherits that compact typography in headers; its own component
still owns separators, folding and RTL mirroring. The packaged Satori registration retains the
screens' compact text separators, scoped through the wrapper rather than the outlet's internals.
Custom implementations own their internal separators and may deliberately supply their own typography.

**Not reached by an override yet.** Four library components on document detail draw the built-in
`nxs-avatar` or `nxs-tag` themselves rather than resolving the ID, so an override does not replace
them there: `nxs-comments` (each author's avatar), `nxs-document-history` (each entry's avatar and
lifecycle tag), `nxs-properties-panel` (the creator and contributor avatars, and its state, tag,
coverage and collection tags) and `nxs-tag-editor` (each tag). Nor does an override of the tabs or
the action bar reach any other tab group or action row: browse's and the collection page's tabs are
Material tab groups and their header actions their own markup, the search and trash toolbars are
their own markup, and the metadata editor writes `nxs-tabs` into its template. Nothing in a packaged screen renders
`nxs.primitives.errorState`, `nxs.primitives.richTooltip`, `nxs.primitives.emptyState` or
`nxs.primitives.upload` by ID yet, so an override of those four reaches only a host of yours that
renders them. Browse's create-import dialog writes `<nxs-dropzone>` into its own template, as the
document list and the document history do with the empty state. The empty state in
particular is registered but not yet resolved anywhere we ship: `nxs-document-list` and
`nxs-document-history` write `<nxs-empty-state>` into their own templates, so replacing the ID does
not change what they show. Registering it makes it addressable from a manifest in **your** hosts
today; routing our own screens through it is separate work. Where a host resolves an ID through a
`lib-extension-outlet` with a `componentId`, and in the library's Storybook, the IDs render as
described above.

### `nxs-` components registered for a slot

`provideNxsComponents()` registers each of these under an ID ready for the slot named, and nothing
places them: a manifest entry in that slot does, with `componentId` set to the ID (for `routes`, a
`path`). `npx nx g ./tools/satori-generators:satori-component` adds a row here with the component.

<!-- satori:register:nxs-components — `satori-component` appends a row to the table below -->

| Component ID | Element | For the slot |
| ------------ | ------- | ------------ |

**Empty, and correctly so — not emptied.** Nothing has been generated for `sidebar`, `tabs`,
`documentView` or `routes` yet. Every `nxs.` ID the product registers is either a
`nxs.primitives.*` placed by a screen that resolves it (section 6a) or one of the ten
`nxs.components.*` panels and pages in section 6 — each of which is rendered by a packaged screen
through a `lib-extension-outlet`, not merely registered.

The `reference-drift` gate checks this table in both directions on every run: a row naming an ID
that nothing outside specs registers to a component fails it, and an `nxs.<slot>.<name>`
registration with no row here fails it too. Until 2026-11-02 neither could happen — the gate's row
pattern could not match an ID containing dots, so no row in this table was ever read, and an empty
table was indistinguishable from a correct one.

What it checks is narrower than the sentence above it: it looks for a registry entry of the form
`'<id>': SomeComponent` in non-spec TypeScript under `apps/` and `libs/`. A component registered
by some other mechanism would not be found, and nothing here judges whether a row's _prose_ is
accurate — only its ID, its element's selector and its slot name.

---

## 7. `documentList` — the packaged columns

Thirteen columns, registered by the application and resolved by browse. So `overrides` and
`slots` entries here take effect on the rendered list.

**Ten of the thirteen ship `hiddenByDefault`.** That is not the same as `disabled`:
a hidden column is still offered in the column picker, so a user can switch it on,
whereas a `disabled` column is dropped from the resolved list and disappears from the
picker too. Collapsing the two would make "hide by default" indistinguishable from
"remove", and a manifest could then only ever delete a column, never pre-fold one.

| ID                                 | Label            | Field             | Order | Sortable | Hidden by default |
| ---------------------------------- | ---------------- | ----------------- | ----- | -------- | ----------------- |
| `app.documentList.title`           | Name             | `title`           | 10    | yes      | no                |
| `app.documentList.type`            | Type             | `type`            | 20    | yes      | yes               |
| `app.documentList.modified`        | Modified         | `modified`        | 30    | yes      | no                |
| `app.documentList.size`            | Size             | `size`            | 35    | no       | no                |
| `app.documentList.lastContributor` | Last Contributor | `lastContributor` | 40    | yes      | yes               |
| `app.documentList.state`           | State            | `state`           | 50    | yes      | yes               |
| `app.documentList.version`         | Version          | `version`         | 60    | no       | yes               |
| `app.documentList.created`         | Created          | `created`         | 70    | yes      | yes               |
| `app.documentList.author`          | Author           | `author`          | 80    | yes      | yes               |
| `app.documentList.nature`          | Nature           | `nature`          | 90    | no       | yes               |
| `app.documentList.coverage`        | Coverage         | `coverage`        | 100   | no       | yes               |
| `app.documentList.subjects`        | Subjects         | `subjects`        | 110   | no       | yes               |
| `app.documentList.flags`           | Flags            | `flags`           | 120   | no       | yes               |

Move a column and rename it, without a rebuild:

```json
{
  "extensions": {
    "overrides": {
      "app.documentList.lastContributor": { "label": "Updated by", "order": 5 },
      "app.documentList.modified": { "visible": false }
    }
  }
}
```

**`overrides` honours exactly four keys: `order`, `label`, `rule`, `visible`.** Anything
else in an override is silently dropped — see `applyOverride` in
`extension-slot-registry.service.ts`. This example previously used
`"hiddenByDefault": false` in an `overrides` block, which does nothing at all: the
column stayed hidden and the manifest looked correct. Corrected 2026-08-25 after it
was run against a live instance.

To change `hiddenByDefault`, `disabled`, `sortable` or `field`, contribute the
descriptor through `slots` instead. Re-stating an id in `slots.documentList` merges
over the packaged descriptor:

```json
{
  "extensions": {
    "slots": {
      "documentList": [
        { "id": "app.documentList.author", "hiddenByDefault": false },
        { "id": "app.documentList.state", "disabled": true }
      ]
    }
  }
}
```

Verified behaviour of those two, in the user's own column picker:

- `disabled` removes the column from the picker entirely, so a stored user preference
  cannot resurrect it.
- `hiddenByDefault` only sets the starting state; the column is still offered,
  unchecked, and a user may switch it on. The preference lives in
  `localStorage.browse_column_settings` as a flat array of `field` keys, and `[]`
  means the user switched everything off.

`order` is spaced by ten so an entry can be inserted between two packaged columns
without restating the list.

## 8. `toolbar` — the packaged document-detail actions

Registered by `PACKAGED_DOCUMENT_TOOLBAR_ACTIONS` in
`libs/shared/extensions/src/lib/packaged-actions.ts`, rendered by the header of
`/#/doc/:uid` through whatever is registered as `nxs.primitives.actionBar` (section 6a): Material's
icon buttons from `provideNxsComponents()`, Satori's action-bar buttons in our app, or a component
of yours. All three receive the same entries. Seventeen descriptors, which is more controls than a customer ever
sees at once: the toggles are mutually exclusive pairs, and every entry is gated.

`overflow: true` puts an entry behind the **More actions** menu; the rest are
icon buttons in the header row. `overflow` is a descriptor field like any other,
so `slots.toolbar` can move a packaged action between the two.

| ID                                | Label                 | Icon                   | Order | Overflow | Shown when                             |
| --------------------------------- | --------------------- | ---------------------- | ----- | -------- | -------------------------------------- |
| `app.toolbar.edit`                | Edit                  | `edit`                 | 10    | no       | not trashed, writable¹ and not a Note  |
| `app.toolbar.editProperties`      | Edit properties       | `edit`                 | 10    | no       | not trashed, writable¹ and a Note      |
| `app.toolbar.addToCollection`     | Add to collection     | `library_add`          | 20    | no       | not trashed                            |
| `app.toolbar.delete`              | Delete                | `delete`               | 30    | no       | not trashed and `app.rules.canRemove`  |
| `app.toolbar.lock`                | Lock                  | `lock_open`            | 40    | no       | not trashed, writable and not locked ¹ |
| `app.toolbar.unlock`              | Unlock                | `lock`                 | 40    | no       | not trashed and locked ¹ ²             |
| `app.toolbar.addToFavorites`      | Add to Favorites      | `star_border`          | 50    | yes      | not trashed and not a favourite        |
| `app.toolbar.removeFromFavorites` | Remove from Favorites | `star`                 | 50    | yes      | not trashed and a favourite            |
| `app.toolbar.share`               | Share                 | `share`                | 60    | yes      | not trashed                            |
| `app.toolbar.publish`             | Publish document      | `publish`              | 70    | yes      | not trashed and `app.rules.canPublish` |
| `app.toolbar.subscribe`           | Notify Me             | `notifications`        | 80    | yes      | not trashed and not subscribed         |
| `app.toolbar.unsubscribe`         | Unsubscribe           | `notifications_active` | 80    | yes      | not trashed and subscribed             |
| `app.toolbar.addToClipboard`      | Add to Clipboard      | `content_paste`        | 90    | yes      | not trashed and not in the clipboard   |
| `app.toolbar.removeFromClipboard` | Remove from Clipboard | `content_paste_off`    | 90    | yes      | not trashed and in the clipboard       |
| `app.toolbar.export`              | Export                | `download`             | 100   | yes      | always                                 |
| `app.toolbar.startProcess`        | Start Process         | `play_circle`          | 110   | yes      | not trashed                            |

¹ For Edit and Edit properties, writable also means **not `Immutable`** — the rule is
`app.rules.canWrite` and `core.not` over `app.rules.hasFacet` with `["Immutable"]`. Nuxeo
marks versions and publications `Immutable`. A version's `permissions` enricher still lists
`Write` while the server refuses to modify it, so `app.rules.canWrite` alone would offer
Edit on a version; Web UI hides Edit on every `Immutable` document.

For Lock and Unlock, neither is offered on a version, an immutable document or the repository root —
`core.not` over `app.rules.hasFacet` `["Immutable"]` and over `app.rules.isType` `["Root"]`, as
Nuxeo Web UI does. Versions carry the `Immutable` facet. The icon shows the document's state,
also as Web UI does: the open padlock while unlocked, the closed one while locked.

² Unlock is shown to anyone who can read a locked document, so every reader can see who holds
the lock — its tooltip reads "Locked by {owner} on {date}" unless a manifest sets `tooltip`. It is
**enabled** only for
`app.rules.canWrite`: Nuxeo's default lock policy takes Write on a locked document away from
everyone but its owner and administrators, so they are the users offered it enabled. With the
policy disabled other Write holders are offered it too, and the server refuses them with a 409.
The server decides either way — this rule only decides what the interface offers.
Moved to the overflow menu with `"overflow": true`, Unlock keeps its tooltip on hover, but a
reader's disabled entry there cannot take keyboard focus — Material menus skip disabled items —
so the owner and date are then reachable by pointer only. Keep it inline where that matters.

`app.toolbar.export` is the one entry with no `rule`, deliberately: it was
outside the trashed-document guard in the markup this replaced, and exporting a
trashed document still works.

`app.toolbar.publish` opens whatever `nxs.components.publishDialog` resolves to (section 6), so a
component registered under that ID replaces the Publish dialog here and for `app.bulkActions.publish`
alike.

The document-specific header controls that are **not** in this table —
attachments, Knowledge Enrichment, the trashed-document restore banner, the
version banner and its Restore button — remain markup. They are conditional on
document shape rather than on user intent, and
extracting them would have changed behaviour rather than made it addressable.

Adding your own works exactly as for `bulk-actions`: a descriptor decides where
and when, a handler registered against the ID decides what, and a descriptor with
no handler renders inert rather than throwing.

```json
{
  "slots": {
    "toolbar": [
      { "id": "acme.toolbar.archive", "label": "Archive", "icon": "inventory_2", "order": 35 }
    ]
  },
  "overrides": {
    "app.toolbar.startProcess": { "visible": false },
    "app.toolbar.share": { "order": 15 }
  }
}
```

Moving `app.toolbar.share` to order 15 reorders it **within the overflow menu**;
`overflow` is what decides which of the two groups it is in.

---

## 9. `tabs` — the packaged document-detail tabs

Registered by `PACKAGED_DOCUMENT_TABS` in
`libs/shared/extensions/src/lib/packaged-tabs.ts`, and drawn by whatever is registered as
`nxs.primitives.tabs` (section 6a) — Material's tab group from `provideNxsComponents()`, Satori's
navigation tabs in our app, or a component of yours — which is handed the tabs and the one template
their bodies render from.

| ID                     | Label       | Icon           | Order | Shown when              |
| ---------------------- | ----------- | -------------- | ----- | ----------------------- |
| `app.tabs.view`        | View        | —              | 10    | always                  |
| `app.tabs.annotations` | Annotations | —              | 20    | always                  |
| `app.tabs.permissions` | Permissions | —              | 30    | always                  |
| `app.tabs.history`     | History     | —              | 40    | always                  |
| `app.tabs.publishing`  | Publishing  | —              | 50    | always                  |
| `app.tabs.aiInsights`  | AI Insights | `auto_awesome` | 60    | `app.rules.isAiEnabled` |

Hiding, reordering and relabelling these is a manifest edit. **Their bodies are
not addressable**, and that asymmetry is deliberate and worth stating: the six
packaged bodies are still markup in the host template, matched by ID. Extracting
a thousand-plus lines of tab body into separately registered components would
have been a rewrite, and the point of this slot is to make the tab strip
addressable without one. There are two exceptions. The body of `app.tabs.view` can be
replaced per document by a `documentView` entry — section 9a. And the local and inherited
half of `app.tabs.permissions` renders the component registered as
`nxs.components.permissionsPanel`, as does the Permissions tab of `/browse`, so re-registering
that ID from your library (section 14) replaces the panel in both; the external-user section
under it stays packaged. The component receives `documentId`, and
`permissionsChanged`, a callback to invoke after any write that may have changed the ACL, so the
host reads the external-user section again. A replacement that does not declare it leaves that
section as it was until the tab reloads. The viewer's Permissions screen also passes
`busyChanged`, called with `true` while a write is in flight and `false` once it is done, and waits
for it before Back closes the screen; a replacement that does not declare it closes at once, as
before. A collection's Permissions tab also passes `offer: 'type'`:
offer only the type's `userVisiblePermissions`, as Web UI does. An input your component does not
declare is not set.

A tab you contribute names a registered component instead, through `componentId`,
and is rendered by the same `ExtensionOutletComponent` the sidebar uses. The
component must already be compiled in — contributing one is Layer 2.

```json
{
  "slots": {
    "tabs": [
      {
        "id": "acme.tabs.claims",
        "label": "Claims",
        "icon": "assignment",
        "order": 15,
        "componentId": "acme.components.claimsPanel"
      }
    ]
  }
}
```

`componentId` defaults to the descriptor `id`, so registering the component under
the tab's own ID is enough. A contributed tab with no registered component
renders an empty body rather than throwing, so the manifest can precede the
library.

---

### Select NEV for the packaged View tab (NXSAT-698)

The built-in viewer remains the default. To prefer NEV 2026 without rebuilding, configure
`integrations.arender.viewerOrigin` in the Layer 0 bootstrap and contribute this Layer 1
manifest fragment:

```json
{
  "extensions": {
    "slots": {
      "tabs": [
        {
          "id": "app.tabs.view",
          "preferARender": {
            "type": "app.rules.hasMimeType",
            "parameters": ["application/pdf", "message/rfc822", "image/vnd.adobe.photoshop"]
          }
        }
      ]
    }
  }
}
```

Use `"preferARender": { "type": "core.true" }` for all documents, or
`"preferARender": { "type": "core.false" }` to disable it. These object forms also override
an earlier layer's MIME rule. A bare string does not replace an existing object-valued rule
during layer merging; use the object form when changing an earlier selection.
Contribute the field through `slots.tabs` using the packaged ID, **not** `overrides`, whose
accepted fields are limited to visibility, order, label and rule. Omitting the field keeps the
built-in viewer. An unknown or invalid rule does not opt in. This is deliberately stricter than
ordinary visibility rules: a typo must not enable a separately licensed viewer. The same applies
to invalid nested rules, including under `core.not` and in short-circuited composite branches.
The console reports the setting and reason with the `[agentic-ui-extensions]` prefix, deduplicated
for the same refusal during the page session. A malformed top-level field is ignored.
Nested `core.every`, `core.some` and `core.not` can combine MIME, type and facet rules.
Later manifest layers may change the selection.

`app.rules.hasMimeType` reads only `file:content['mime-type']`. Matching ignores case,
surrounding whitespace and semicolon parameters. It accepts exact types and family patterns
such as `image/*`; arbitrary globs and `*/*` are not supported. Missing content, missing MIME,
empty parameters and non-string parameters do not match. There is no `picture:views` fallback:
a JPEG rendition must not determine whether an original PSD uses NEV. Note MIME metadata is
not used by this rule.

NEV renders only when the existing URL service supplies a usable URL. Unconfigured NEV,
missing addon, denied Read permission, rejected URL or missing blob leaves the existing built-in
content (or its existing no-preview state) in place. Its image/video controls and main-file
actions return on fallback. Notes retain their editor; Annotations retains its existing behavior.
A ready NEV URL renders without waiting for the fallback blob download. Document loading still
blocks the View; if the URL becomes unavailable, the built-in viewer resumes its normal loading state.
A successfully loaded custom `documentView` component still takes precedence. This preference
is part of the packaged viewer, not a registered NEV component or a new `documentView` entry.
A valid frame URL whose remote viewer later fails is not detectable by this null-URL fallback.

## 9a. `documentView` — a different View per document type

Resolves, with no packaged entries. The host asks this slot for the body of the
View tab each time the focused document changes, so a Claim can open on a claim
summary while a File keeps the packaged viewer and a Note keeps the note editor.
Nothing of ours is registered here: with no entries, the View tab is exactly what
it was before the slot existed.

| Field         | Meaning                                                                       |
| ------------- | ----------------------------------------------------------------------------- |
| `componentId` | Registered component rendering the tab body. Defaults to the descriptor `id`. |
| `rule`        | When it denies for the focused document, the entry is skipped.                |
| `inputs`      | Static values set on the component's declared inputs. Unknown keys ignored.   |

**Which entry wins.** Entries whose rule passes are taken in ascending `order`, and the
first whose component is registered renders. Nothing matching, or nothing registered,
renders the packaged view. A registered component whose lazy loader fails also falls
back to the packaged view rather than leaving the tab blank, so a broken chunk costs the
customer their custom view, not the document. The load is retried when the document is
refetched or another document using the same entry opens — at most twice, so a chunk that
is permanently missing is requested three times in all. The packaged view stays on screen
while a retry is in flight.

**A component that throws while it is drawn** falls back the same way, and one warning is
written to the console naming the component the entry asked for — its `componentId`, which is
the descriptor `id` unless you set it to something else. That covers the mistakes a manifest can
make: a component with a required input the entry's `inputs` does not supply, an input name
spelled wrong, or a view that cannot read a particular document. Until this was contained, such
an entry left the View tab **empty**, with no fallback and nothing said — the throw escaped the
change detection that draws the tab body, so whatever Angular was drawing at that moment was
abandoned (NXSAT-746, which also reported the surrounding tab group disappearing; on the build
the fix landed on, the tab strip survives and only the body is lost).

What is covered, precisely. The host draws your component itself — once when it first puts it on
the page, and again each time it hands it a new document — and those are the passes where a throw
is caught. So a view that cannot be drawn at all falls back, and so does one that draws some
documents and throws on another; the next document is drawn afresh, so a failure on one does not
cost you the view for the rest of the session.

The limit, because Angular has no error boundary: a component that draws successfully and throws
**later**, on a change detection the host did not trigger — when its own asynchronous state
settles, or on a signal it writes to itself — throws on a pass nobody is guarding, and that still
takes the surrounding view with it. A custom view is ordinary Angular code and has to handle its
own failures. What is guaranteed is narrower than "it cannot break the page": it is that the
drawing the host asks for cannot.

One known wrinkle if your view **measures layout or moves focus** in `ngAfterViewInit`. When a
view is drawn as a _recovery_ — the attempt after a failed load or a failed draw of the same slot
— the host may still be hiding the slot at that moment, because it stops hiding it only once the
draw has succeeded. In the View tab that means `display: none`, so a one-shot
`getBoundingClientRect()` reads zero and `focus()` does nothing; the element becomes visible
immediately afterwards, but the hook does not run again. A view that measures in
`afterNextRender`, or watches with a `ResizeObserver`, is unaffected. Tracked as NXSAT-758.

The same containment applies to every slot that names a component, not just this one: the host
shows whatever it falls back to when the slot is empty.

**The document is the host's.** The component receives the focused document on its
`document` input. A manifest `inputs.document` is overwritten, so configuration cannot
make the tab show a different document from the one the toolbar and properties panel act
on. Declare `document` as an `input()` to receive it; a component that does not declare
it is still rendered, and the value is not set.

The natural rule is a type check, with the packaged `app.rules.isType` (section 4). Any
registered rule works, including one your library registers:

```json
{
  "slots": {
    "documentView": [
      {
        "id": "acme.documentView.claim",
        "componentId": "acme.components.claimView",
        "rule": { "type": "app.rules.isType", "parameters": ["Claim"] },
        "order": 10,
        "inputs": { "heading": "Claim summary" }
      }
    ]
  }
}
```

For Notes alone, the packaged `app.rules.isNote` reads the same way:

```json
{
  "slots": {
    "documentView": [
      {
        "id": "acme.documentView.notes",
        "componentId": "acme.components.noteView",
        "rule": "app.rules.isNote"
      }
    ]
  }
}
```

What this slot does **not** do:

- **Only the View tab.** The other tabs, the toolbar and the properties panel are
  unchanged by any `documentView` entry. Which properties the panel shows per type is a
  layout file, section 9b, or a `documentMetadata` entry, section 9c — not this slot.
- **The packaged views are not entries.** Which one renders is decided per document type
  by a single table inside document detail: a Note gets the note editor, and every other
  type — File, Picture, Video, Audio, your own — gets the document viewer, which picks its
  presentation from the content (mime type, picture views, transcoded videos), not the
  type. That packaged view is also the fallback when your entry's component fails to load,
  so a broken Note view falls back to the note editor. A manifest cannot hide or reorder
  the packaged views — only outrank them with an entry of your own. Registering them as
  entries would publish new ids and is a separate decision.
- **Like every slot, it is not a security control.** Whatever your component reads is
  still gated by Nuxeo server-side.

---

## 9b. Per-type layouts — which properties a document type shows

Not a slot and not an ID: a **layout file** per document type and mode, shipped in your
configuration package, as Nuxeo Web UI keeps a layout per type and mode. This build renders three
modes:

- **`metadata`** — the Properties panel on document detail, beneath the packaged rows (title, tags,
  description and the Dublin Core vocabularies) and above Attachments. Read-only.
- **`edit`** — the form of the Edit dialog on document detail, beneath the Dublin Core fields the
  form always has (title, description, nature, subjects, coverage, expires). Saving sends only the
  properties the user changed.
- **`create`** — the same form for a new document of the type, in the Create tab of the Create /
  Import dialog once a type is chosen — opened from Browse and from the dashboard's Add Content.
  It opens empty, and Create sends only the fields the user filled in, as an edit sends only what
  changed: every field left untouched — an unticked checkbox included — takes the type's server
  default (`@emptyWithDefault`) when the document is created. A complex field is sent whole once
  any of its sub-fields is filled in, so its untouched sub-fields go empty — `false` for a
  checkbox — rather than to their server defaults. The dialog keeps what is not a property field:
  the location, the main file of a File, Picture, Audio or Video, and a Note's format. A type that
  extends File, Picture, Audio or Video, or carries the `file` schema itself or through a facet it
  or an ancestor declares, gets the same main-file field, and Import offers it for files — unless
  it is folderish (`Folderish`, its own or an ancestor's) and extends none of the four: Workspace
  and Section carry `file` for their own use, and get no main-file field. The dialog reads the
  type's ancestry and facets from Nuxeo's content model (`/config/types`), and what each facet
  contributes from `/config/facets`. The import wizard's properties step is not this form.

To replace the whole Properties section or form with a component of your own rather than a list
of fields, use the `documentMetadata`, `documentEdit` and `documentCreate` slots, section 9c.

**With no file, the layout is generated from the type's own schemas,** and, for `metadata` and
`edit`, from those a dynamic facet adds to the document (next paragraph); a document being created
has no facets yet, so `create` reads the type's alone. One section per schema,
fields by name, each value shown by its schema type. Schemas the panel and viewers already
present are left out — `common`, `dublincore`, `uid`, `file`, `files`, `note`, `facetedTag`,
`relatedtext`, `picture`, `image_metadata`, `iptc`, `video`, `audio`, and the `collectionMember`,
`notification` and `thumbnail` schemas Nuxeo's own facets add to a document as it is collected,
subscribed to and given content — so a stock File or Note shows nothing new, a Claim shows its
`claim` schema, and a schema you add to File appears on File. A type never falls back to its
parent type's file, in any mode. Generated `edit` and `create` layouts leave out `blob` fields:
files are added through the attachment and main-file actions, not typed into a form. They also
leave out four stock schemas nobody types into — `collection` (a collection's members, which Add
to collection writes) and `domain`, `webcontainer` and `publishing` (configuration the JSF UI kept
on domains and workspaces) — so a stock Collection, Domain or Workspace form shows the Dublin Core
fields alone, as Web UI's does. A layout file may still name their fields.

**A schema a dynamic facet adds to one document gets a section on that document.** A facet added
after creation (`Document.AddFacet`, or an integration such as HxAI's `Hxai`) brings schemas the
type does not declare, so a File given `ExternalEntity` shows an `externalEntity` section and a
File without it does not. Those sections come after the type's own, in schema-name order, so a
facet never moves the sections every document of the type shows. Each such schema is read once
per session; one that cannot be read is left out, with the reason in the console, and the rest of
the layout still renders.

**A file replaces the generated layout whole.** Only the fields it lists are shown, in its order;
nothing generated is merged in. The type must match exactly.

```json
{
  "version": 1,
  "display": "sections",
  "sections": [
    {
      "id": "summary",
      "label": "Claim summary",
      "fields": [
        "claim:number",
        { "field": "claim:status", "label": "Status" },
        "claim:serviceDate"
      ]
    },
    {
      "id": "amounts",
      "labelKey": "acme.layout.amounts",
      "fields": ["claim:billedAmount", "claim:allowedAmount"]
    }
  ]
}
```

| Key                   | Meaning                                                                                                                                                                                                   |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`             | Required, `1`. Any other value and the file is refused.                                                                                                                                                   |
| `display`             | `"sections"` (default), or `"tabs"` for one tab per section.                                                                                                                                              |
| `sections`            | Required list, may be empty — an empty layout shows nothing.                                                                                                                                              |
| `sections[].id`       | Required, unique; 1 to 64 letters, digits, `.`, `_` or `-`, starting with a letter or digit.                                                                                                              |
| `sections[].label`    | Heading, as a literal. Wins over `labelKey`. A section with neither has no heading (a tab is named from `id`).                                                                                            |
| `sections[].labelKey` | Heading, as a translation key.                                                                                                                                                                            |
| `sections[].fields`   | Required list of `"<prefix>:<field>"`, or `{ "field", "label"?, "labelKey"?, "required"? }`. Top-level fields only, each once per section. May be empty, but a section with no field to show is left out. |
| `fields[].required`   | `true` makes the field required in an `edit` or `create` form, on top of the schema's own constraints. Ignored in `metadata`.                                                                             |

A field neither the type nor the document's facets have, an entry that is not `<prefix>:<field>`, or a field listed twice in
one section is skipped and the rest of the file applies; a file that is refused shows the generated layout instead. Both are logged in
the browser console under `[agentic-ui-layouts]`, and the page never breaks. A schema with no prefix
is addressed by its name, as Nuxeo does: `file:content`. Unknown keys are ignored without a message,
so that a file written for a later version still loads.

**A section left with no field is not shown** — whether it listed none or every field it listed
was skipped. There is no heading with nothing under it, and in `"tabs"` display no tab with
nothing in it, the same way the generated layout leaves out a schema with no fields. A file whose
every section ends up empty therefore shows nothing at all, as an empty `sections` list does.
The skipped fields are still named in the console, so a typo is still reported even where the
section holding it has gone.

A file may name a field of a facet's schema, such as `externalEntity:origin` in a File layout. It
shows on a document that carries the facet; on one that does not, it is skipped and logged as for
any field the document lacks, so expect that message for every such document — and a section
holding only such fields is left out on those documents, rather than showing a dangling heading.
If the facet's schema could not be read, the message says so instead of calling the field absent.

How each value is shown is decided by its schema type — there is no widget name to set:

| Field type                     | Shown as                                                                                                                                                                                                  |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `string`                       | text                                                                                                                                                                                                      |
| `string` bound to a vocabulary | the entry's label, read for the entries the document holds only, so a vocabulary of any size costs a read per value; `Parent/Child` for an `l10n…` vocabulary, in English as the panel's own Subjects row |
| `string[]` and other lists     | one chip per item (vocabulary items labelled)                                                                                                                                                             |
| `date`                         | a long date: a stored day in UTC, so it is the same day everywhere; any other instant, such as `dc:created`, on the reader's own day                                                                      |
| `long`, `double`               | a number in the user's locale                                                                                                                                                                             |
| `boolean`                      | Yes or No, translated                                                                                                                                                                                     |
| `blob`                         | the file name                                                                                                                                                                                             |
| `complex`, `complex[]`         | its sub-fields, one group per item                                                                                                                                                                        |

**A `date` value is shown by what it holds.** A stored day — `2024-03-06`, or an instant at exactly
midnight UTC written with `Z` or `+00:00` and a fraction of zeros or none, which is what Nuxeo
stores for a day-only write — is formatted in UTC, the zone it is anchored in, so 6 March is 6 March
to every reader. Any other instant is a moment, not a day, and is formatted in the reader's own
zone: a `dc:created` of `2026-11-23T20:00:00Z` is 23 November in New York and 24 November in
Kolkata. One kind of value is misread, and nothing in it can say so: an instant that falls at exactly
midnight UTC, such as a `dc:created` stamped at `00:00:00.000Z`, is taken for a stored day, so west
of UTC it shows a day later than the reader's own. Until 2026-11-23 every `date` value was formatted
in UTC, which put an instant on the reader's wrong day wherever their day and UTC's differed.

In an `edit` or `create` form, the schema type picks the control:

| Field type                         | Control                                                                                     |
| ---------------------------------- | ------------------------------------------------------------------------------------------- |
| `string`                           | a text field                                                                                |
| `string` bound to a vocabulary     | a searchable select; an `l10n…` vocabulary is grouped under its parent entries              |
| `string[]` bound to a vocabulary   | the same select, choosing several, each choice a removable chip                             |
| `string[]` and other scalar lists  | a chip input: type a value, press Enter                                                     |
| `date`                             | a date field with a picker. A typed date is read in the locale's order, which the hint says |
| `long`, `integer`                  | a number field accepting whole numbers                                                      |
| `double`                           | a number field                                                                              |
| `boolean`                          | a checkbox                                                                                  |
| `complex`                          | a labelled group of its sub-fields, each with its own control                               |
| `complex[]`                        | one group per item, with Add and Remove                                                     |
| `blob`, or `complex` nested deeper | shown, not editable                                                                         |

**A `date` field edits a calendar day, and opens on the day the view shows.** A day picked or typed
is sent as that day at UTC midnight — 6 March 2024 is always `2024-03-06T00:00:00.000Z`, whatever
zone the user is in — which is the same anchoring Nuxeo itself applies to a day-only write, so one
picked day is one stored value. A value is opened by the rule the view formats it by (above): a
stored day on the day it names in UTC, so the form opens on the day that was saved everywhere, and
any other instant on the reader's own day. The form and the view therefore name the same day for
every value, including the one the view misreads: an instant at exactly midnight UTC opens, as it
is shown, on its UTC day. Until 2026-11-23 the form opened every value on its UTC day, so at +05:30
`2026-11-23T20:00:00Z` was shown as 24 November and opened in the form as 23 November.

Three consequences worth designing around:

- A `date` property that carries a meaningful time of day is **not** a calendar day, and the form
  does not treat it as one beyond its day: it opens on the reader's day, and is written back
  unchanged — time of day included — as long as that day is not altered. Alter the day and the
  time is replaced by UTC midnight, so the value is a stored day from then on.
- A value written by another client at midnight in a local zone (Nuxeo Web UI does this) is not at
  midnight UTC, so it is shown and opened as an instant: on the day that was picked by a reader in
  the writer's zone, and, when that zone is ahead of UTC, on the previous day by a reader in UTC or
  west of it. Nothing records the zone it was written in, so it cannot be recovered.
- **`dc:expired` is read two ways, and they can name different days.** The Edit dialog's Expires
  field follows the rule above, as does the row of a `metadata` layout that lists `dc:expired`.
  Every other reader of `dc:expired` opens or formats it on its UTC
  day, whatever it holds:
  - the Properties panel's packaged Expires row (`properties-panel.component.html`);
  - the edit dialogs of a collection and of Browse (`calendarDayOf` in `shared/ui/…/calendar-day.ts`
    and `browse/…/calendar-day.ts`);
  - the navigation drawer's Expired queue label (`drawerExpiredLabel`, `apps/nuxeo-ui`);
  - the version comparison (`formatCompareDate`, `nuxeo-client`).

  The Expired queue's NXQL compares the stored instant with the current time, so it names no day.
  For a stored day every reader agrees: `2024-03-06T00:00:00.000Z` is 6 March on all of them, in
  every zone. For a `dc:expired` that is not one, they disagree. 6 March picked in Web UI at +05:30
  is stored as its local midnight, `2024-03-05T18:30:00.000Z`. To a reader at +05:30, the Edit
  dialog opens it as 6 March, while the Expires row, both edit dialogs, the Expired queue and the
  comparison show 5 March. Every day picked in this application is written as a stored day, so the
  difference is confined to values another client wrote and to values this application anchored
  locally before NXSAT-727. Closing it means one rule for every reader: a single
  `isStoredCalendarDay` exported from `@nuxeo/satori-platform/components` for all of them to use.
  That is a published-API decision, deferred rather than rejected, and until it is taken these
  readers stay as they are.

**Validation before saving.** Save checks the schema's constraints in the browser first: a
required field (`NotNullConstraint`, or `"required": true` in the file), a `PatternConstraint`
(the whole value must match), a `LengthConstraint` and a `NumericIntervalConstraint`, inclusive or
not. Each error is written under its field and tied to it for screen readers; a summary at the top
counts the fields to correct, and focus moves to the first, opening its tab when the layout uses
tabs. Nothing is sent until every field passes. Constraints the form does not check in the browser
— `EnumConstraint`, `DateIntervalConstraint`, membership of a vocabulary — are still enforced by
Nuxeo: when the server refuses a value, its message is shown under the field it names, and the
dialog stays open with the user's input.

**Labels.** A field's `label` is shown verbatim; else its `labelKey` if it translates; else the
key `layout.field.<prefix>:<field>`; else a readable form of the field name (`billedAmount` →
"Billed amount"). Generated section headings look up `layout.schema.<schema>` first. So a manifest
`labels` entry renames a generated label with no layout file at all:

```json
{ "labels": { "layout.field.claim:memberId": "Member ID", "layout.schema.claim": "Claim details" } }
```

**Shipping one.** Put the file in your configuration package's bundle and contribute it from the
component that `<require>`s `org.nuxeo.agentic.ui.config.defaults`:

```xml
<extension target="org.nuxeo.agentic.ui.config" point="configuration">
  <layout type="Claim" mode="metadata" src="agentic-ui-config/layouts/Claim/metadata.layout.json" />
  <layout type="Claim" mode="edit" src="agentic-ui-config/layouts/Claim/edit.layout.json" />
  <layout type="Claim" mode="create" src="agentic-ui-config/layouts/Claim/create.layout.json" />
</extension>
```

A later package's file for the same type and mode replaces yours whole; `enabled="false"` removes
the one in force. While developing, `npm run config:dev -- --layout Claim/edit=claim-edit.layout.json`
serves it to `nx serve` the same way. Each mode reads its own file: an `edit` file does not change
the Properties panel, and a type with only a `metadata` file gets a generated `edit` form.

What a layout file does **not** do:

- **Not `view`.** The View tab body is the `documentView` slot, section 9a. A file for a mode
  other than `metadata`, `edit` and `create` is served but not rendered.
- **Not the packaged rows above it.** Title, tags, description and the Dublin Core vocabularies are
  still the panel's own; a `dc:` field you list appears in your layout as well. In an `edit` or
  `create` form the Dublin Core fields are the form's own, so a `dc:` field you list is shown once,
  in their place — and its `"required": true` and its schema constraints apply there, so a file
  can make Nature required.
- **Not new controls.** The schema type picks the control; a file cannot name a widget, and a
  `blob` field it lists is shown, not edited.
- **Folderish types.** Document detail redirects them to Browse, so their Properties panel is never
  shown.
- **Like every configuration, it is not a security control.** A field left out of a layout is still
  returned by the REST API to anyone who may read the document.

**The create form against Web UI `lts-2025`** (`nuxeo-document-create` and the stock
`nuxeo-<type>-create-layout` elements), compared for NXSAT-630. The same: the fields a stock type
offers — Title (required), Description, Nature, Subjects, Coverage and Expires, plus the main file
of a File, Picture, Audio or Video and a Note's format; Create checks the fields first and focuses the first one to correct; a `validation_report` puts
Nuxeo's message on its field. The differences:

- **A type without a create layout.** Web UI needs a hand-written `nuxeo-<type>-create-layout`
  element per type. Here the form is generated from the type's own schemas, one section per schema
  below the Dublin Core fields, or replaced whole by `<Type>/create.layout.json`.
- **Order.** Web UI puts the main file, or a Note's format, third, between Description and Nature.
  Here they follow the form, because the form is one block whose fields a layout file controls.
- **What is checked before Create.** Web UI's stock layouts check that Title is filled. Here every
  required field and every `PatternConstraint`, `LengthConstraint` and `NumericIntervalConstraint`
  is checked, with an error summary that counts the fields to correct.
- **Nuxeo 2025's own refusal.** This server answers a constraint violation with HTTP 422 and an
  `exception` naming the property, which Web UI reports as a generic failure; here its message goes
  on the field it names, as for a `validation_report`.
- **Server defaults.** Web UI's form opens on the type's `@emptyWithDefault` values and saves what
  it shows, a cleared default included. Here the form opens empty and sends only what the user
  filled in, so an untouched field takes its server default without showing it, and a default
  cannot be cleared at creation, only by editing afterwards. Showing the defaults would need the
  create to honour a cleared one, which needs `DocumentImportService` to send explicit nulls — its
  published create methods drop empty values on purpose.
- **Dates.** A picked day is written at UTC midnight, where Web UI writes local midnight — see
  "A `date` field edits a calendar day" above.

---

## 9c. `documentMetadata`, `documentEdit`, `documentCreate` — a component in place of a layout

Each resolves, with no packaged entries. A layout file (section 9b) chooses fields; an entry in
one of these slots puts a component of your own where the layout would render, for the documents
or types its rule admits — when a list of fields cannot say what the type needs, such as a claim
form whose fields depend on each other.

| Slot               | Replaces                                                                                                                                                                 | The component receives                         |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------- |
| `documentMetadata` | the type's layout in the Properties panel. The packaged rows above it stay                                                                                               | `document`                                     |
| `documentEdit`     | the whole form in the Edit dialog, Dublin Core fields included. The dialog's title and buttons stay                                                                      | `document`, `showErrors`, `onChange`           |
| `documentCreate`   | the whole form for a new document of the type in the Create / Import dialog, Dublin Core fields included. The dialog's location, main file, Note format and buttons stay | `type`, `parentPath`, `showErrors`, `onChange` |

The descriptor fields are those of `documentView` (section 9a): `componentId` (defaulting to the
`id`), `rule` and static `inputs`. **Which entry wins** is decided the same way: entries whose rule
passes, in ascending `order`; the first whose component is registered renders; nothing matching,
or nothing registered, renders the layout. A component that is registered but fails to load also
gives way to the layout, so a broken chunk costs the customer their custom form, not the ability
to edit.

**A create's rule reads the type being created.** For `documentCreate` the rule context's
`document` is the new document as far as it is known — its `type`, a `path` inside the target
folder, no `uid`, no properties and no facets — so `app.rules.isType` answers for what is being
created rather than for the folder it goes in.

**The host's values win.** `document`, `type` and `parentPath` are set by the host after your
manifest `inputs`, so configuration cannot point the form at another document or type.

**A form component reports, the host saves.** An `edit` or `create` component does not call Nuxeo.
It calls its `onChange` input with a `DocumentLayoutChange` — `{ properties, valid }` — whenever
its values change, and the host's Save sends `properties` once the last report said `valid: true`;
until a report arrives, the form counts as not valid. For an edit, report only the properties the
user changed; Save closes without a request when there are none. `showErrors` turns `true` when the
user presses Save, which is the moment to show every field's error, and messages the server
returns are shown by the host, above the form. Both types are exported from
`@nuxeo/satori-platform/extensions`:

```ts
import { Component, input } from '@angular/core';
import type { DocumentLayoutChange } from '@nuxeo/satori-platform/extensions';
import type { NuxeoDocument } from '@nuxeo/satori-platform/nuxeo-client';

@Component({ selector: 'acme-claim-form', templateUrl: './claim-form.html' })
export class ClaimFormComponent {
  readonly document = input<NuxeoDocument | null>(null);
  readonly showErrors = input(false);
  readonly onChange = input<((change: DocumentLayoutChange) => void) | null>(null);
}
```

```json
{
  "slots": {
    "documentEdit": [
      {
        "id": "acme.documentEdit.claim",
        "componentId": "acme.components.claimForm",
        "rule": { "type": "app.rules.isType", "parameters": ["Claim"] }
      }
    ]
  }
}
```

**Why one slot per mode, not one `documentLayout` slot.** Nuxeo Web UI resolves a layout per type
_and_ mode, and a single slot whose entries carry a `mode` field was considered. It was rejected
because the modes do not share a contract: the metadata component is read-only and receives a
document, the edit form receives a document and must report changes, and the create form receives
a type and a folder because there is no document yet — its rule must be judged against the type
being created, which a slot shared with document-scoped modes would get wrong. One slot per mode
also keeps each entry's effect to a single surface, as every other slot does, and leaves
`documentView` (section 9a) as it shipped.

What these slots do **not** do:

- **Not the dialog around the form.** The Edit dialog's title, Save and Cancel are the host's; the
  dialog still opens only where `app.toolbar.edit`'s rule allows it: not in the trash, not
  `Immutable`, not a Note, and Write or WriteProperties on the document (`app.rules.canWrite`).
- **Not a security control.** A field your component does not show is still writable through the
  REST API by anyone with Write, and Nuxeo's own constraints still apply to what you send.

---

## 10. `contextMenu` — the browse "More actions" menu

Registered by `PACKAGED_BROWSE_CONTEXT_MENU` in
`libs/shared/extensions/src/lib/packaged-actions.ts`, rendered by the browse
header. The actions apply to the folder or document currently open.

| ID                            | Label       | Icon                | Order | Shown when     |
| ----------------------------- | ----------- | ------------------- | ----- | -------------- |
| `app.contextMenu.share`       | Share       | `share`             | 10    | always         |
| `app.contextMenu.subscribe`   | Notify Me   | `notifications`     | 20    | not subscribed |
| `app.contextMenu.unsubscribe` | Unsubscribe | `notifications_off` | 20    | subscribed     |
| `app.contextMenu.export`      | Export      | `ios_share`         | 30    | always         |

This menu acts on the folder open. The menu on each row of the list, acting on that row's document,
is a separate slot, `rowActions` — section 10a.

---

## 10a. `rowActions` — the menu on each row of browse's list

Registered by `PACKAGED_ROW_ACTIONS` in `libs/shared/extensions/src/lib/packaged-actions.ts`,
rendered as the "Actions for …" menu at the end of each row of browse's document list.

Each row resolves the slot with **that row's document in focus**, so `rule`, `enabledRule` and the
document rules of section 4 read the row's own permissions and properties, not the folder's. A
row whose entries are all hidden has no menu button.

| ID                        | Label    | Icon                        | Order | Shown when                                |
| ------------------------- | -------- | --------------------------- | ----- | ----------------------------------------- |
| `app.rowActions.download` | Download | `download`                  | 10    | not trashed, holds a file                 |
| `app.rowActions.rename`   | Rename   | `drive_file_rename_outline` | 20    | not trashed, `canWrite`, not `Immutable`¹ |
| `app.rowActions.copyTo`   | Copy to… | `file_copy`                 | 30    | not trashed                               |
| `app.rowActions.moveTo`   | Move to… | `drive_file_move`           | 40    | not trashed, `canRemove`                  |
| `app.rowActions.delete`   | Delete   | `delete`                    | 50    | not trashed, `canRemove`                  |

¹ As Edit in section 8: Nuxeo marks versions and publications `Immutable`, and their
`permissions` enricher still lists `Write` while the server refuses to change them, so a
publication listed in a section offers no Rename.

What each does: **Download** saves the document's main file under its own name. **Rename** opens
`nxs-rename-dialog`, which changes `dc:title` — as Nuxeo Web UI's title edit does, the name in the
path stays. **Copy to…** and **Move to…** open `nxs-folder-picker-dialog` and run `Document.Copy` or
`Document.Move` into the folder chosen; a folder cannot be chosen as its own destination, nor, when
moving, the folder the document is already in. **Delete** asks, then moves the document to the
trash, as the header's Delete does; a collection goes through the collection's own delete.

A collection listed in browse also keeps its **Edit** entry, first in its menu. That entry is not a
slot descriptor, and a manifest cannot hide it.

Add your own entry the same way as to any action slot, with a handler that reads the row from the
context it receives:

```json
{
  "slots": {
    "rowActions": [
      { "id": "acme.rowActions.audit", "label": "Audit trail", "icon": "fact_check", "order": 25 }
    ]
  }
}
```

```ts
inject(ExtensionActionRegistry).register({
  'acme.rowActions.audit': { execute: (context) => openAudit(context.document) },
});
```

As everywhere in this document, hiding an entry is not a permission: Nuxeo checks the copy, the
move, the rename and the delete on the request itself.

---

## 10b. `headerActions` — Browse's and the Trash's header actions on their targets

Registered by `PACKAGED_HEADER_ACTIONS` in `libs/shared/extensions/src/lib/packaged-actions.ts`,
rendered by Browse's header (NXSAT-882) and the Trash's (NXSAT-883) through the action bar
(`nxs.primitives.actionBar`, section 6a) after a divider (UX guide v0.3, Layout, "App header"). The actions apply to the **targets**: the
checked rows, or, when none is checked, the **active row** — the row last clicked or focused. With
no target the header shows the folder's own Edit and Delete (each gated by the user's permission on
the folder), Download all and More actions menu (section 10) instead.

Browse resolves the slot with `selectionCount` set to the number of targets and, for one target,
`document` set to it, read in full (its favourite, subscription and lock state). With several targets
`document` is `null`, so every entry gated by a document rule is hidden then. While Browse is on
screen the shell's selection bar (section 5) is not shown, so no action is offered twice; Search and
Assets keep that bar.

Inline, as 40 x 40 icon buttons:

| ID                                  | Label             | Icon         | Order | Shown when                       |
| ----------------------------------- | ----------------- | ------------ | ----- | -------------------------------- |
| `app.headerActions.restore`         | Restore           | `restore`    | 5     | any target, all trashed⁴         |
| `app.headerActions.copyLink`        | Copy link         | `url`        | 10    | one target, not trashed          |
| `app.headerActions.addToCollection` | Add to collection | `bookmark`   | 20    | any target, not trashed¹         |
| `app.headerActions.preview`         | Preview           | `view`       | 30    | one target, not trashed, a file² |
| `app.headerActions.showDetails`     | Show details      | `thumbnails` | 40    | one target, not trashed          |

In the More actions menu (`overflow: true`), with a divider between groups:

| ID                                    | Label              | Icon              | Order | Group      | Shown when                                          |
| ------------------------------------- | ------------------ | ----------------- | ----- | ---------- | --------------------------------------------------- |
| `app.headerActions.download`          | Download           | `download`        | 110   | `download` | one target, not trashed, holds a file               |
| `app.headerActions.downloadZip`       | Download zip       | `download`        | 110   | `download` | several targets, not trashed                        |
| `app.headerActions.startProcess`      | Start Process      | `processes`       | 210   | `work`     | one target, not trashed, not a folder or collection |
| `app.headerActions.favorite`          | Favourite          | `star`            | 220   | `work`     | one target, not trashed³                            |
| `app.headerActions.edit`              | Edit               | `pencil`          | 230   | `work`     | one target, not trashed, `canWrite`, mutable        |
| `app.headerActions.rename`            | Rename             | `note_edit`       | 240   | `work`     | as Edit                                             |
| `app.headerActions.lock`              | Lock               | `unlocked`        | 250   | `work`     | as the document page's Lock³                        |
| `app.headerActions.unlock`            | Unlock             | `lock`            | 250   | `work`     | locked; enabled with `canWrite`³                    |
| `app.headerActions.addToClipboard`    | Add to Clipboard   | `content_paste`   | 310   | `organise` | any target, not trashed                             |
| `app.headerActions.move`              | Move               | `folder_shortcut` | 320   | `organise` | any target, not trashed; one needs `canRemove`      |
| `app.headerActions.copy`              | Copy               | `copy`            | 330   | `organise` | any target, not trashed                             |
| `app.headerActions.delete`            | Delete             | `trash`           | 340   | `organise` | as Move                                             |
| `app.headerActions.deletePermanently` | Delete permanently | `trash_x`         | 345   | `organise` | any target, all trashed⁴                            |
| `app.headerActions.compare`           | Compare            | `compare`         | 350   | `organise` | several targets, not trashed                        |
| `app.headerActions.information`       | Information        | `info`            | 410   | `manage`   | one target, not trashed                             |
| `app.headerActions.manageVersions`    | Manage Versions    | `restore`         | 420   | `manage`   | one target, not trashed, `Versionable`, a file      |
| `app.headerActions.permissions`       | Permissions        | `users`           | 430   | `manage`   | one target, not trashed, not a collection           |
| `app.headerActions.history`           | History            | `restore`         | 435   | `manage`   | one target, not trashed, not a collection           |
| `app.headerActions.share`             | Share              | `share`           | 440   | `manage`   | one target, not trashed                             |
| `app.headerActions.publish`           | Publish            | `publish`         | 450   | `manage`   | one target, not trashed, `canPublish`               |
| `app.headerActions.export`            | Export             | `file_export`     | 460   | `manage`   | one target, not trashed                             |
| `app.headerActions.subscribe`         | Notify Me          | `bell`            | 470   | `manage`   | one target, not trashed³                            |

¹ Follows Nuxeo's own rule (`CollectionManager.isCollectable`): a document with the
`NotCollectionMember` facet — a Domain, a root, a collection, Favorites — cannot be a member, so it
is left out of what is added, and when every target is one the entry is disabled with the tooltip
"Can't be added to a collection". Folders and workspaces carry no such facet and are added. ² Until the full-screen viewer (NXSAT-871) exists, Preview opens
the document page, whose View tab is today's viewer. ³ Disabled until the target's state has been
read and while a change to it is in flight: `enabledRule: app.rules.isNotBusy('target')`. Favourite
and Notify Me are single toggles whose `pressed` state Browse sets, rather than two descriptors; a
`pressedRule` replaces that state (see Toggles below).
⁴ "Trashed" and "not trashed" read the targets: `core.some(app.rules.isTrashed,
app.rules.isTrashedSelection)` and its `core.not`. With no document in focus and no selection
documents, as in Browse with several targets, "not trashed" is true.

**In the Trash** (NXSAT-883, decided with the product owner on 10 Dec 2026) the page resolves the same slot with the targets' documents published
as `selection` too, so the rules can tell that several targets are all trashed. What shows there,
packaged: Restore, first in the row, and Delete permanently under More actions. Every other entry
is gated on targets that are not trashed and drops out:

| Entry                                                                                                                            | In the Trash | Why                                                                                                                                |
| -------------------------------------------------------------------------------------------------------------------------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| Copy link                                                                                                                        | hidden       | UX guide, Behaviours: "In Trash the first action is Restore"; the prototype hides it                                               |
| Add to Clipboard                                                                                                                 | hidden       | UX guide, Components, "Menu": "hidden in the Clipboard and the Trash"                                                              |
| Add to collection                                                                                                                | hidden       | decided: Nuxeo adds a trashed document (HTTP 200), but a collection's member list leaves trashed documents out, so it would vanish |
| Show details, Information                                                                                                        | hidden       | decided: the Trash page has no details panel. The prototype shows Show details; the product owner chose to hide it                 |
| Move, Copy                                                                                                                       | hidden       | Restore is the way out of the trash                                                                                                |
| Delete                                                                                                                           | hidden       | the target is in the trash already; Delete permanently is the Trash's delete                                                       |
| Download zip, Compare, Export                                                                                                    | hidden       | as Download, which was already "not trashed"                                                                                       |
| Preview, Download, Start Process, Favourite, Edit, Rename, Lock, Unlock, Manage Versions, Permissions, Share, Publish, Notify Me | hidden       | already `app.rules.isNotTrashed` (NXSAT-882)                                                                                       |

**The target's name in the labels** (NXSAT-879). With an active row and nothing checked, both pages
pass the row's name (its title, else its path, else its UID, as the list names it —
`nxsDocumentName`) as the bar's `targetName`, and each inline button's accessible name ends with
it: `Copy link “Product imagery”`, `Restore “Report 2.pdf”`. With any row checked — one or several —
`targetName` is blank and the names are plain. This follows the prototype, which appends the active
row's name to the `aria-label` of the buttons in the header row and nowhere else. So the name is in
the inline buttons' accessible names only: the visible text, the tooltips, the More actions button
and the menu items stay plain. The bar words it, not the page, through one translation key,
`satori-components.document-toolbar.target-label` (`{{ label }} “{{ name }}”`), with
`nxsToolbarActionTargetLabel`; what an entry's tooltip adds follows it (an inline Unlock would read
`Unlock “Q3”. Locked by Jane`). An action bar registered in place of ours receives `targetName`
only if it declares the input — the outlet ignores one it does not — and `nxsActionBarView` builds
the names for it.

What this does **not** cover: in the packaged header the inline buttons are Copy link, Add to
collection, Preview, Show details and, in the Trash, Restore. Move, Copy, Delete, Delete
permanently, Rename and Lock are `overflow: true`, so they are More actions menu entries and are not
named after the target — the actions where an ambiguous target costs most. Whether the menu entries
should name it too is an **open design question**, left as the prototype has it until it is
decided.

Restore runs `Document.Untrash` and shows the UX guide's snackbar — `Restored “name” to its original
location.` or `N items restored to their original locations.` — with Undo, which runs `Document.Trash`
on the same documents; it has no Dismiss button and closes after 8 seconds, without pausing on hover
or focus, as the prototype's. Delete permanently, its label in the error colour in More actions
(UX guide, Components, "Expired Records"), asks first in a 480px dialog whose error-filled button
stays disabled until "I understand this cannot be undone." is ticked, then sends `DELETE` and shows
the same snackbar with no Undo — `Permanently deleted “name”.` or `Permanently deleted N items.` Both run through the trash list's
`NxsTrashListControl`, so they behave as its row actions do: a document that fails stays listed and
selected, with an error. The Trash shows neither the shell's selection bar nor the list's own.
A replacement for `nxs.components.trashList` must call the `controlHandler` it is given, or the two
packaged handlers have nothing to run.

A manifest customises the Trash's header as it does Browse's — the same slot, the same rules. An
entry only the Trash shows names the trashed rule:

```json
{
  "slots": {
    "headerActions": [
      {
        "id": "acme.headerActions.archiveTrashed",
        "label": "Archive",
        "icon": "archive",
        "order": 346,
        "overflow": true,
        "rule": {
          "type": "core.some",
          "parameters": ["app.rules.isTrashed", "app.rules.isTrashedSelection"]
        }
      }
    ]
  }
}
```

Four entries run the selection bar's handlers through `action`, because those already act on the
targets: Add to collection, Download zip, Add to Clipboard and Compare
(`app.bulkActions.addToCollection`, `.downloadZip`, `.addToClipboard`, `.compare`). A handler you
register for one of those `app.bulkActions.*` IDs therefore changes both bars.

Browse has no Start Process, document Permissions, History or versions panel of its own, so those
four open the document page with `?open=startProcess`, `?open=permissions`, `?open=history` or
`?open=versions`; the page opens that dialog, tab or panel and drops the parameter. A folder's
Permissions and History open Browse's own Permissions and History tabs (History is the folder's own
events, from the same `@audit` adapter as a document's). Show details and Information open the same details panel, on the target.

Copy link copies where a click on the target opens it: a folder's Browse address, a collection's,
and for a file the viewer can show, its folder's Browse address with `?preview=<uid>`
(`BROWSE_PREVIEW_PARAM`). Browse takes the parameter off the address and opens the full-screen
viewer on that file among the folder's files, reading it on its own when it is not on the page
listed. A file the viewer has nothing to show for, a version and a trashed file keep their document
page, `/doc/<uid>`, which still opens as before. The viewer's own Copy link, Share's address and a
collection's Copy link use the same address.

**In the full-screen viewer (NXSAT-872).** The viewer's More actions menu is this slot resolved for
the file on screen: `document` is the file, read in full, `selectionCount` is 1, and the flags are
the ones Browse publishes for its target (`favorite`, `subscribed`, `locked`, `busy.target`).
`busy.target` is true while the file is read (again after an action) and while a favourite, lock or
subscription change is in flight (`DocumentChanges.inFlight`). When a read fails, Favourite, Notify
Me, Lock and Unlock are left out until a read succeeds: a listing carries neither the lock nor the
favourite and subscription state, and a read held from before an action is out of date. The
same rules, labels, `enabledRule`, `pressedRule` and groups apply, so a manifest change applies to
both. Every entry the slot resolves goes in the menu, whatever its `overflow`, less Download,
Download zip, Copy link and Preview (the viewer has its own), Show details (the viewer's Properties
toggle is the same thing), and any entry whose `action` is an `app.bulkActions.*` handler — those
act on the page's selection, not on the file on screen.

**Permissions** and **History** open the file's screen over the viewer, not the document page. Permissions is a
full-window layer with Back and the screen's name, the file's name under them, Add permission in
the bar, and the same card as a collection's Permissions screen (`NXS_PERMISSIONS_PANEL_ID`, so a
customer's panel replaces it here too, then the external-users card). Back and Escape close it and
return focus to More actions; the viewer is as it was underneath, on the same file, page and zoom
(design repo, behaviours.md: "From the preview screen, Back returns to the preview"). Escape in the
panel's own editor stays with the editor. When a permission or share changed, the viewer reads the
file again. History is the same layer with `nxs-document-history` in its screen layout (the five
filters over the file's events), and no primary action. Start Process and Manage Versions still open
the document page, which closes the viewer. The viewer runs its own Permissions and History even
while a page's packaged handlers are registered (Browse's open the document page): only a customer handler, `ExtensionActionRegistry.register`, replaces
either there, as `ExtensionActionRegistry.hasOverride(id)` tells. Add permission shows only for a file the
user may manage the permissions of (`WriteSecurity` or `Everything`) that is not a version.

Three entries are the viewer's own, and never run their handler:

- **Add to collection** (`app.bulkActions.addToCollection`) keeps the header's place, group and
  rule, and opens the app's collection picker for the file on screen. The viewer lives in
  `shared/ui` and cannot import the picker, so it resolves it from the component registry under
  `VIEWER_ADD_TO_COLLECTION_DIALOG_ID` (`app.components.addToCollectionDialog`) and passes it
  `ViewerAddToCollectionData` (`{ documents: [{ id, title }] }`); the dialog closes with `true` when
  it changed a collection, and the viewer then reads the file again. The shipped app registers its
  own picker there. With nothing registered the entry is left out. A file with the
  `NotCollectionMember` facet gets the `app.message.not-collectable` note instead of the picker.

- **Information** keeps the header's place, group and rule, and opens the viewer's Properties
  panel (it leaves it open when it is open; it is a command, not a toggle). Browse's handler would
  open Browse's details panel, behind the viewer.
- **Add to Clipboard** (`app.bulkActions.addToClipboard`) is offered where the header puts it and
  hidden where the header's rule hides it (a trashed file). The viewer adds the file on screen
  itself, through `addClipboardDocs` — the selection bar's own implementation — and names it in its
  note, as NXSAT-868 words it: “Added “<name>” to the clipboard.” or, when it reached the clipboard
  some other way between the menu opening and the click, ““<name>” is already on the clipboard.”
  (`shared-ui.viewer-host.added-to-clipboard`, `.already-on-clipboard`, the title passed as the
  `name` parameter). A file on the clipboard otherwise gets Remove from Clipboard, below. The selection bar keeps its own count messages.

  **Undo (NXSAT-908).** When the file was added, the note offers an **Undo** button, named for
  what it undoes: “Undo adding “<name>” to the clipboard” (`shared-ui.viewer-host.undo`, its
  visible text, and `.undo-add-to-clipboard`, its accessible name). Undo takes off exactly that
  file, through `removeClipboardDoc(uid)` beside `addClipboardDocs`, which fires
  `clipboard-changed` so an open Clipboard drawer follows, and says “Removed “<name>” from the
  clipboard.” (`.removed-from-clipboard`), or ““<name>” could not be removed from the clipboard.”
  (`.not-removed-from-clipboard`) when storage refuses the write. A file found on the clipboard
  already gets no Undo: it would take away what the user had put there before. Nor does an add storage
  refused. A note with an action stays up 8 seconds, the UX guide's Undo snackbar, rather than 3.2, and any note stays while it
  has the pointer or focus. Undo puts focus back on the viewer. Browse's selection-bar messages
  have no Undo; that is out of NXSAT-908's scope.

  **Remove from Clipboard (NXSAT-908).** While the file on screen is on the clipboard, the entry
  is **Remove from Clipboard** instead (`viewer.removeFromClipboard`, `content_paste_off`,
  `action.toolbar-remove-from-clipboard`), as the document page's toolbar swaps
  `app.toolbar.addToClipboard` and `app.toolbar.removeFromClipboard`. It keeps Add to Clipboard's
  place, group, rule and `enabledRule`, so it is hidden and disabled where Add would be, and it is
  the viewer's own: it takes off the file through `removeClipboardDoc` and says “Removed “<name>”
  from the clipboard.” or that it could not. The menu follows the clipboard as it changes, here
  (`clipboard-changed`) or in another tab (`storage`). Hiding Add to Clipboard in a manifest hides
  Remove too, since Remove stands in its place; there is no separate ID to override.

A customer handler registered for either ID therefore changes Browse's header (and, for Add to
Clipboard, the selection bar), not the viewer. Every other entry runs through
`ExtensionActionRegistry` with that context. **An entry is offered only while something can run
it:** a handler registered for it (`ExtensionActionRegistry.has()` is a signal read, so the menu
follows registration), or the viewer's own handler for that ID. The viewer has its own for every
packaged header action (`ViewerDocumentActions`), run on the file on screen from any page, so a
page that registers no `app.headerActions.*` handlers still gets them in the viewer. While Browse is
mounted, its registered handlers run instead.

**Changed in this release (PR #860): what Browse's header handlers act on.** With one document in
focus (`context.document`), Move, Copy, Delete and Export act on **that document**, and Favourite,
Lock and Notify Me flip the state its context's `flags` carry (`favorite`, `locked`, `subscribed`).
Before, Move, Copy, Delete and Export always acted on Browse's targets (the ticked rows, else the
active row), and the toggles read the target's state. With no document in focus they still act on
the targets. Browse's header context has the document exactly when it has one target, so the
header behaves as before. What changes is an entry **another slot** points at one of these IDs (a
`rowActions` entry with `action: 'app.headerActions.delete'`): it now acts on its row, with the
row's own favourite, lock and subscription state, where it used to act on the header's targets.
Browse's context menu has no focused document, so an entry there still acts on the targets. A handler should
report what it did through `DocumentChanges` (`updated`, `moved` or `removed`), so the viewer reads
the file again (a new name, lock or favourite shows at once) or, after a move or a trash, drops it
and shows the next file, the previous at the end, or closes on the last. The file that takes a removed file's place starts at
page 1, 100% and upright; when a file before the one on screen is removed, the file on screen keeps
its page, zoom and rotations (the viewer tells files apart by uid, `nxs-viewer`'s `fileKey`, not
by position). A navigation to another page closes the viewer, so
Start Process, Manage Versions and a document's Permissions land on the document page.

**Groups and dividers (NXSAT-880).** The action bar draws a divider between two neighbouring
entries of a section — the row, or the More actions menu — whose groups differ. There is no divider
field: a divider is a change of group. **A group never moves an entry**: `order` decides where it
sits, and its group only decides which of its neighbours a divider separates it from. Give an entry
another group without another order and it stays where it was, now in a group of its own between
two entries of its old one — so set `order` too when you mean to move it. Which neighbours it has
also depends on the targets: several entries show only for one target or only for several, so check
a change against both. An entry's group is, in order of precedence:

1. its own `group` — from a `slots` entry, or `overrides[id].group`. A string is the group, read
   with leading and trailing spaces dropped, so `" records"` and `"records"` are one group. **`null`
   is no group**, and an added entry after it that names none is in no group either;
2. for a packaged ID, its packaged group, in the table above (`PACKAGED_HEADER_ACTION_GROUPS`);
3. for any other entry, the group of the entry before it in its section, so an action you add at
   order 325 sits in the `organise` group rather than breaking it. First in its section, it has none.

A divider is drawn only between two entries that **both** have a group, never at the start or end
of a section, and hiding an entry keeps the divider between the groups that remain. An entry in no
group is therefore neutral on both sides: placed where two groups meet, it removes their divider.
That is the rule, not an accident — it is how `"group": null` on Download, first in the menu,
takes away the divider after it — but it means an entry you add with `"group": null` between Delete and
Information leaves nothing between the organise and manage groups. To keep a divider there, name a
group for the entry instead: one of its neighbours', or its own. An override's `"group": null` does
**not** restore the packaged group — leave `group` out for that.

**Toggles.** `pressedRule` is a registered rule, written as `enabledRule` and `rule` are, because a
manifest is JSON and cannot hold the state itself. Set, the entry is a toggle, pressed while the rule
passes against the targets: inline it is announced as `aria-pressed` and drawn pressed; in the menu it
is a checkbox item with a check mark. The bar never flips it — your handler changes what the rule
reads (a document's state, a surface flag), and the next resolution shows it.

| `pressedRule` | Result                                                                                        |
| ------------- | --------------------------------------------------------------------------------------------- |
| absent        | Browse's own state for Show details, Favourite and Notify Me; a plain button for every other. |
| a rule        | A toggle, pressed exactly while the rule passes. Outranks Browse's own state.                 |
| `null`        | A plain button, even for Show details, Favourite and Notify Me.                               |

Unlike `rule` and `enabledRule`, which fail **open**, `pressedRule` fails **closed** when it is
evaluated: a rule ID this build does not have, or a rule object the evaluator cannot run, reads as
**not pressed**, and is reported once on the console as
`[agentic-ui-extensions] <id>.pressedRule: unknown rule "…"; shown not pressed`. A typo in a
visibility rule must not strip a working action from the UI; a typo in a pressed state has nothing
to strip, and announcing "on" to a screen reader would be a lie.

A value of the wrong **shape** — a number, a list, an object without a `type` — never gets that far.
The manifest read refuses that key and reports it (section 2a), so the entry reads as though it set
no `pressedRule` at all: the first row of the table above, Browse's own state for Show details,
Favourite and Notify Me, which may well be on. To be sure an entry is never drawn pressed, set
`null`.

The surface rules of section 4 are the ones a toggle usually wants — `app.rules.isFavorite`,
`app.rules.isSubscribed`, `app.rules.isLocked` — and Browse publishes all three for one target. As
everywhere, a pressed state is what the interface shows, not a permission.

A string `pressedRule` laid over an object one from an earlier layer does **not** replace it: the
merge spreads the string into the object (section 12), the object's `type` and `parameters` survive,
and the toggle goes on following the earlier rule — with nothing reported, because each layer's
value was well formed when it was read. `rule` and `enabledRule` behave the same way. Write
`"pressedRule.$replace": "app.rules.isFavorite"` to replace an earlier object rule with an ID.

An example: move Delete to the head of the manage group (`group` **and** `order` — the group alone
would leave it where it was); take Download and Download zip out of every group, which removes the
divider after whichever of the two is shown; and add a Pin toggle in a group of its own, pressed
while the target is a favourite:

```json
{
  "$name": "acme-header",
  "overrides": {
    "app.headerActions.delete": { "group": "manage", "order": 405 },
    "app.headerActions.download": { "group": null },
    "app.headerActions.downloadZip": { "group": null }
  },
  "slots": {
    "headerActions": [
      {
        "id": "acme.headerActions.pin",
        "label": "Pin",
        "icon": "pin",
        "order": 35,
        "group": "pin",
        "pressedRule": "app.rules.isFavorite",
        "rule": "app.rules.hasSingleSelection"
      }
    ]
  }
}
```

What it does to the More actions menu, for a file that is not trashed and that the user can write:

| Targets | Packaged menu, `\|` a divider                                                  | With the example                                                                        |
| ------- | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| one     | Download \| Start Process … Lock \| Add to Clipboard … Delete \| Information … | Download, Start Process … Lock \| Add to Clipboard, Move, Copy \| Delete, Information … |
| several | Download zip \| Add to Clipboard, Move, Copy, Delete, Compare                  | Download zip, Add to Clipboard, Move, Copy, Compare \| Delete                           |

Had a manifest set nothing but `{ "app.headerActions.delete": { "group": "manage" } }`, Delete would
stay at 340: with one target the divider would move from after Delete to after Copy, but with
several, Compare (organise, 350) still follows Delete, giving dividers after Download zip, Copy
**and** Delete. And `"group": null` on Download alone
leaves Download zip, which several targets show instead, with its divider.

A manifest written before these fields existed omits both and renders exactly as before. An entry
you add with no `group` still joins the group of the entry before it:

```json
{
  "slots": {
    "headerActions": [
      {
        "id": "acme.headerActions.archive",
        "label": "Archive",
        "icon": "archive",
        "order": 325,
        "overflow": true,
        "rule": "app.rules.hasSelection"
      }
    ]
  }
}
```

```ts
// In an injection context (a constructor, or a provider's factory): `inject()` cannot run later,
// inside `execute`, so the service is taken first.
const selection = inject(SelectionService);
inject(ExtensionActionRegistry).register({
  'acme.headerActions.archive': {
    execute: () => archive(selection.targets()),
  },
});
```

Not offered, by decision: Upload New Version, which needs an upload dialog not yet designed; Review AI
suggestions, Edit Offline, Edit Aspects, Manage Rules, Security Marks and Manage Holds. As everywhere,
hiding an entry is not a permission: Nuxeo checks each operation on the request itself.

---

## 11. `routes` — manifest-contributed routes

Resolves, with no packaged entries: the application's own routes are still
imported directly by `app.routes.ts`, so none of them is addressable by ID. What
this slot does is let a manifest add a route that did not exist at build time,
serving a component registered under Layer 2.

| Field         | Meaning                                                                    |
| ------------- | -------------------------------------------------------------------------- |
| `path`        | Required. Relative router path — see the validation note below this table. |
| `componentId` | Registered component ID. Defaults to the descriptor `id`.                  |
| `inputs`      | Static values bound to the component's inputs via route data.              |

A `path` must be a non-empty string, must not begin with `/`, and must not contain
whitespace, `?` or `#`. An entry failing any of those is dropped and reported on
`AppExtensionsService.invalidRoutes()`, alongside the reason — the rest of the batch
still registers. Angular's own router validation runs only in a development build, so
without this an invalid path threw on a dev server and became a permanently unmatchable
route in production.

```json
{
  "slots": {
    "routes": [
      {
        "id": "acme.routes.reports",
        "path": "reports",
        "componentId": "acme.components.reports",
        "inputs": { "reportSet": "claims" }
      }
    ]
  }
}
```

Contributed routes are appended to the shell's children, so they inherit the
navigation and the authentication guard, and they are re-applied whenever the
manifest changes. A `navbar` entry with `"path": "/reports"` then reaches it.

**A route is not an authorisation boundary.** Adding one exposes a component;
whatever it calls is still gated by Nuxeo server-side, and removing a route does
not protect anything the API would otherwise return.

---

## 12. `$references` — layering your JSON over ours

The merge is our own copy of `mergeObjects`, pinned case by case to its output, apart
from the `null` and `__proto__` items below, where the original threw or rewrote a prototype.

- Layers apply in the order `$references` lists them. **Later wins.**
- `$`-prefixed keys are **metadata and do not merge** — `$references` from a referenced layer never
  leaks into the result. They are dropped at the top level and inside any object two layers both
  set; inside a value only one layer sets, they are kept as written.
- Arrays of objects merge **by `id`**, so a layer patches one entry without restating the list.
  Entries with an `id` come first, in the earlier layer's order except that integer-like ids such as
  `"2"` go ahead of the rest, ascending; then the earlier layer's entries without an `id`; then the
  later layer's new entries.
- `"<key>.$replace"` replaces instead of merging. Below the top level — `"rule.$replace"` inside an
  override — it takes effect only where an earlier layer set the same parent, and is otherwise kept
  as a literal key.
- A later scalar does **not** replace an earlier object: a number or boolean is ignored and a
  string is spread into it. A later non-array is appended to an earlier array. Use `.$replace`.
- `null` meeting an object, in either order, takes the later layer's value. ACA's merge threw
  there, which broke every slot; `"rule": null` is how a later layer ungates an entry.
- A `__proto__` key never replaces an object's prototype. The merge skips it wherever it iterates
  an object, and a slot or override id named `__proto__` is dropped when the layer is read; inside a
  value taken whole it stays an ordinary data property.
- `$ignoreReferenceList` drops a layer even when it is referenced.
- A layer that cannot be resolved is reported on `AppExtensionsService.missingLayers()`, not silently
  dropped, and the rest of the stack still applies.
- A malformed slot, slot entry or override **inside** a layer is reported on
  `AppExtensionsService.refusedSlotEntries()` or `refusedOverrides()` and in the console —
  including in a layer you listed in `$ignoreReferenceList`, which is read even though it does not
  apply, so the message names the layer rather than implying it took effect. Patching an entry or
  an override by `id` from a later layer is the point of layering and is never reported. §2a has
  the whole list.
- A layer whose **whole `slots` or `overrides` key** is not an object loses every entry under that
  key, and is reported on `refusedSections()` and in the console, per layer. The layer's other
  keys still apply, and so do the other layers in the stack. A `$layers` body that is not an
  object is skipped instead, and referencing it shows up on `missingLayers()` above.

```json
{
  "extensions": {
    "$references": ["baseline", "acme"],
    "$layers": {
      "baseline": { "overrides": { "app.navbar.trash": { "visible": false } } },
      "acme": { "overrides": { "app.navbar.collections": { "label": "Repository" } } }
    }
  }
}
```

References resolve one level deep. A referenced layer's own `$references` is metadata and is skipped,
so nesting is ignored rather than half-honoured.

---

## 13. What Beta does not yet address

Stated so nobody plans around a capability that is not there.

The first two are a **deliberate Beta boundary**, not an oversight: Layer 1 is additive for
Beta. You can add surfaces and you can hide, reorder or relabel packaged ones. You cannot
replace a shipped route or change what a packaged tab renders, beyond outranking the View tab
body per document through `documentView`. Making either addressable is a
rewrite rather than a refactor, so it is deferred to GA. If you need to replace a shipped page,
that is Layer 2 — see section 14.

- **Tab and toolbar bodies.** The six packaged tab bodies and the document-specific header
  controls listed in section 8 are still markup. The tab strip and the toolbar are addressable;
  what a packaged tab renders is not, except the View tab, which a `documentView` entry can
  replace per document (section 9a).

- **The packaged routes.** `app.routes.ts` imports each feature library's `Routes` array
  directly, so no packaged route carries an ID and none can be moved, guarded or removed from a
  manifest. Section 11 covers what the slot does do — add routes that did not exist at build
  time.

  `toolbar`, `tabs`, `contextMenu`, `bulk-actions` and `documentList` were once in this list and
  are **not** any more: all five are Populated per the table in section 2. This bullet named
  document-list columns for weeks after the consumer landed, which is the kind of stale exclusion
  that gets a working capability left out of a demo. The table in section 2 is the authoritative
  statement of slot state and is gated by `npm run beta:reference`; this prose is not.

- **The two selection permission rules**, for the reason given in section 4.
- **An in-app editor** for configuration. Configuration is the fragments in a configuration
  package (section 1), so a change is a new version of that package, built and installed. On a
  demo server, a preset (section 1) switches between configurations per browser.

- **The Permissions tabs refuse some edits rather than guess.** All three — document detail,
  `/browse` and a collection — use `nxs.components.permissionsPanel`. A collection's tab offers
  the server's list for the type alone — `Read`, `ReadCanCollect`, `ReadWrite` and `Everything` on
  a stock server — as Web UI does. The other two offer the server's list
  for the document type, then `Write`, `ReadVersion`, `WriteVersion`, `AddChildren`,
  `RemoveChildren`, `Remove`, `Version`, `WriteSecurity`, `Unlock`, `SetRetention` and
  `UnsetRetention`, then any other permission the server reports. Nuxeo reports only the
  permissions the user holds, so that last group is every permission the server defines only for a
  user holding `Everything`; a manager with `WriteSecurity` alone is not offered a custom permission
  they do not hold. It writes one
  entry per change, so an entry nobody touched is never written. What it still refuses, before
  writing anything and naming each entry and why: an entry that changed on the server after the
  page loaded, editing a deny (Nuxeo's write operations only grant), an entry with no identifier,
  an entry naming no user or group, a time frame that ends before it starts, and a permission the
  server does not define. Its labels for permissions outside that standard set
  are the Nuxeo identifiers, not translated names.

---

## 14. Registering from your own library (Layer 2)

```ts
import {
  AppExtensionsService,
  ExtensionComponentRegistry,
} from '@nuxeo/satori-platform/extensions';

const extensions = inject(AppExtensionsService);
const components = inject(ExtensionComponentRegistry);

extensions.registerRules({
  'acme.rules.isContract': (context) => context.document?.type === 'AcmeContract',
});

components.register({
  'acme.sidebar.contracts': () => import('./contracts-drawer').then((m) => m.ContractsDrawer),
});

extensions.register('navbar', [
  {
    id: 'acme.navbar.contracts',
    label: 'Contracts',
    path: '/contracts',
    icon: 'folder',
    order: 35,
  },
]);
```

Register from an `APP_INITIALIZER`, not a component constructor. Unregistered rules fail open, so a
late registration means a gated entry is briefly visible.

Re-registering one of our IDs replaces it — that is the supported way to override a packaged rule or
component without forking.

### Replacing what a registered action does

Section 1 explains why a manifest cannot rebind an action that was registered in code — ours or
your own library's. Here is where you can:

```ts
import { ExtensionActionRegistry } from '@nuxeo/satori-platform/extensions';

const actions = inject(ExtensionActionRegistry);

const registration = actions.register({
  'app.toolbar.delete': { execute: (context) => myArchiveFlow(context.document) },
});
```

**The key is the handler ID, which is not always the descriptor ID.** `execute` resolves
`descriptor.action ?? descriptor.id`, so register under whatever the descriptor's `action` says
and fall back to its `id` only when it names none. Every packaged descriptor omits `action`, which
is why `app.toolbar.delete` above is both — but a descriptor that sets one, as a customer's own
usually does, is overridden by registering under **that** value:

```ts
// { id: 'acme.toolbar.archive', label: 'Archive', action: 'acme.actions.archive' }
actions.register({ 'acme.actions.archive': { execute: (context) => myNewFlow(context.document) } });
```

Registering under `acme.toolbar.archive` instead would leave the original handler running and
change nothing.

`register` puts your handler in the **customer tier**, which always answers ahead of ours — timing
does not matter. That guarantee is deliberate: you register from an `APP_INITIALIZER`, while a
packaged surface registers handlers closing over a live component in `ngOnInit`. Ours is therefore
always the _later_ call, so a single last-wins map would have silently outranked every override you
wrote. `registerPackaged` is the tier we use, and it is only consulted when nobody has overridden
the ID.

`register` returns a registration, and `unregister()` on it withdraws **exactly** the handlers that
call added:

```ts
inject(DestroyRef).onDestroy(() => registration.unregister());
```

It is scoped to the call rather than taking a list of IDs because an ID is shared — we register
`app.toolbar.delete` too, and "withdraw the handlers for these IDs" would have deleted yours the
first time the user navigated away from a document. Withdrawing is only necessary if your handler
closes over something with a lifetime, such as a component instance.
