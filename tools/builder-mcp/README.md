# The Builder MCP server

Phase 3 of the [development plan](../../docs/business-apps/development-plan.md): the MCP server of
the Builder kit. An agent building an app definition package uses it to read a Nuxeo server's
content model, page providers, workflows, vocabularies and Automation operations, to write the
package's files, each write committed only when the package pipeline passes the package as it
would be, and to run the pipeline's checks on the package as it is.

It runs beside the developer's tools, against a development server, and never in production
([architecture.md](../../docs/business-apps/architecture.md), section 8): from this repository, as
below, or in a customer's own configuration repository, bundled into `@nuxeo/satori-cli` as
`satori mcp` ([Outside this repository](#outside-this-repository-satori-mcp)).

## Not here yet

The plan gives the server four jobs. Three are here:

- **Here:** reading the server, validating a package, and previewing it in dev mode on the local
  development server. Writing a package goes with validating it: the write tools commit a change
  only when it validates ([Writing a package](#writing-a-package)).
- **Not here:** publishing it to pre-production. It waits for promotion after a person approves,
  which [package-pipeline.md](../../docs/business-apps/package-pipeline.md), section 9, proposes
  and nobody has decided. Until then a package is published by a tag, in CI, as that document
  says, and its version is held to what changed (section 8). A package is signed in CI too, never
  by this server: here by `app-packages.yml`, and in a customer's repository by the workflow
  `satori create` writes, with `satori sign`. What the server does is `release_check`: whether a
  package is ready, and the tag a person pushes ([Releasing a package](#releasing-a-package)).

## The tools

| Tool                     | What it answers                                                                                                                                               | Nuxeo reads                                                                        |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `get_content_model`      | Every document type (parent, facets, schemas), facet (schemas) and schema (prefix, field count)                                                               | `/config/types`, `/config/facets`, `/config/schemas`                               |
| `describe_document_type` | One type's fields, as `<prefix>:<name>` with their types, by schema; the facets that bring a schema; ancestors and subtypes                                   | the same three                                                                     |
| `describe_schema`        | One schema's fields, by name or prefix, and the types and facets that use it                                                                                  | the same three                                                                     |
| `list_page_providers`    | The names of the server's page providers, and which the search index answers                                                                                  | `/management/page-providers`                                                       |
| `describe_page_provider` | One page provider: its pattern or fixed part, how many parameters it takes in order, its predicates, sorts, page sizes, aggregates and quick filters          | `/search/pp/<name>`                                                                |
| `list_workflows`         | The workflow models and their variables' names                                                                                                                | `/workflowModel`                                                                   |
| `describe_workflow`      | One model's variables, and each step's task, buttons, variables and transitions; a task step's task form file and `var:` fields                               | `/workflowModel/<name>`, its graph, the model and step documents, `/config/facets` |
| `list_vocabularies`      | The vocabularies; other directories are counted, not named                                                                                                    | `/directory`                                                                       |
| `get_vocabulary`         | One vocabulary's entries, a page at a time                                                                                                                    | `/directory`, `/directory/<name>`                                                  |
| `list_operations`        | Operations and chains, filtered by category or text, with every category's count                                                                              | `/automation`                                                                      |
| `describe_operation`     | One operation or chain, by id or alias: signature and parameters                                                                                              | `/automation`                                                                      |
| `validate_package`       | Whether a package folder passes the package pipeline, its findings with file and place, and the step that refused it                                          | none                                                                               |
| `release_check`          | Whether a package is ready for a person to release: it builds, keeps `previous`, and its tag is not one git has; and the tag and push commands for the person | none                                                                               |
| `preview_package`        | A package validated, then served to the local dev server: the address to open, each page, what could not be served and why, and what the dev server answers   | none                                                                               |
| `write_package_file`     | One app definition file written whole, if the package then passes the pipeline; otherwise the findings, and nothing written                                   | none                                                                               |
| `remove_package_file`    | One app definition file taken out, and the component's mention of it with `app-registry`, if the package then passes; otherwise the findings                  | none                                                                               |
| `apply_generator`        | One app generator run on the package, its files written if the package then passes; otherwise the findings, and nothing written                               | none                                                                               |
| `apply_package_changes`  | Several writes, removals and generator runs, in order, checked once at the end: all written, or none                                                          | none                                                                               |

Some things about them are worth knowing before relying on them:

- **A demo kit's own model is read from its package.** The first five take `package`, a package
  folder as the write tools take one. When the package ships a stand-in model, a
  `content-model.json` beside `bundle/` as `app-model` writes, they answer from it, and from the
  page providers its manifest's components define, read as the server would register them,
  with `source: "package"` (`src/package-model.ts`). What the package does not have, such as a
  stock type or the server's `default_search`, the server answers, with `source: "server"` and a
  `packageNote` saying why; so does every read of a package with no stand-in model. A stand-in
  model is what the pipeline takes for one: the `content-model.json` and a component that registers
  a document type of its own; a server's export there with no type behind it is not read.
  `list_page_providers` given such a package lists its own page providers only, never the
  server's. A package answer needs no server and no credential.
- **Prefixes are the ones an app definition writes.** Nuxeo reports `file`, `uid` and `files` with
  an empty prefix and addresses them by name, as `file:content`
  ([AGENTS/11-beta-program.md](../../AGENTS/11-beta-program.md), section 3). So does every tool here.
- **The content model takes three reads.** `/config/types` alone covers only the schemas a type
  reaches, so the schemas come from `/config/schemas` and what a facet brings from
  `/config/facets`.
- **The page provider list needs an administrator.** It comes from Nuxeo's management API.
  `describe_page_provider` reads one definition by name without it.
- **A page provider's parameters are its `?`.** A queue's or a related-records card's
  `parameters` fill them in order. Nuxeo builds the query from the where clause's fixed part when
  the page provider has a where clause, and from its pattern otherwise, so only that one is
  described and counted; a `?` inside quotes is not one. `:name` parameters are listed by name. A
  where clause's predicates are filled from a search document instead, and are listed with the
  property each one filters.
- **An indexed page provider lags.** One the search index answers does not show a write at once
  (AGENTS/11-beta-program.md, section 3), so `list_page_providers` marks them. `indexed` follows
  the search client the management API names: `opensearch` is the index, and `repository`, the
  other client Nuxeo 2025 registers, does not lag. With no client named, it is `null` for the
  search service's class, which could be either.
- **A workflow step is read by its path.** `@children` leaves steps out, as it leaves out every
  document hidden in navigation, so each step's document is read at `<model path>/<step id>`, with
  its `route_node` schema only. A step that cannot be read is reported with the reason, and its
  variables are left unknown.
- **Vocabularies are the directories `/directory` lists with a vocabulary schema.** Which
  directories it lists is Nuxeo's choice; the local one lists its vocabularies only. Any other is
  counted, not named, and its entries are refused.
- **A task form's file and fields** follow
  [app-definition-v2.md](../../docs/business-apps/app-definition-v2.md), section 6:
  `tasks/<workflow>.<step>.layout.json`, and `var:<name>` for each variable of the step and of
  its workflow.
- **An operation the server has is not one a package may name.** That is the deployment
  allow-list's to say (decision 3): on a server, the deployment's contribution to
  `org.nuxeo.agentic.ui.operations`, which a package may never make. `validate_package` refuses
  every operation unless it is given an allow-list, or the package names the one it is built
  against, `deployment/build-allow-list.json`, as CI gives the pipeline.
- **`validate_package` is the pipeline itself.** It runs `scripts/app-package.mjs` as a command,
  as `npm run app-package` and CI do. It and `preview_package` take the folder as `package`, as
  the write tools and the readers name it, or as `directory`, their first name for it. Given the folder alone it passes what the workflow passes,
  `--platform` with `libs/platform`'s version, and the package's build allow-list when it has one,
  and answers `asCi: true`. Another allow-list, a registered file or another platform version are
  the deployment's, change what is checked, and are listed under `departsFromCi`. It gives no
  content model, as CI gives none, and the pipeline holds a package that ships a stand-in model to
  its own `content-model.json`, so a misspelt property of a demo kit is refused here too. A package
  on a customer's model is held to no model: run `npm run app-package` with `--model` or
  `--model-server` for that.
- **It reads inside the repository only.** The pipeline's messages can quote what it read, and
  they go to the agent, so:
  - the folder and the files must be in the repository, and the answer for a path outside is the
    same whether or not it exists;
  - no link is followed, in the path or anywhere in the package: one is refused, and so is a
    hard link, a file with a second name elsewhere;
  - nothing hidden, such as `.git`, `.env` or `.claude`, is read;
  - the allow-list and the registered file are JSON files.

  A package kept elsewhere has to be copied in first, without links. Inside the package, the
  pipeline then refuses, before reading it, a symbolic link anywhere in the package, and a
  component path in the bundle's manifest that leaves `bundle/` or names a folder or a hard link
  ([package-pipeline.md](../../docs/business-apps/package-pipeline.md), section 2). It does not
  refuse a hidden file, or a hard link other than a component, as this tool does for the paths it
  is given.

- **It writes nothing in the package.** The zip goes to a temporary folder, which is removed, and
  nothing is published. The pipeline gets only `PATH`, the temporary folder and the locale from the
  environment, so no credential reaches it. Past three minutes it is stopped, with every process
  it started, and so it is when the server exits or is stopped by a signal it can catch. On
  Windows only the pipeline's own process is stopped, and only on a timeout; a server killed
  outright cannot stop anything. Because it builds a zip, it is not marked read-only, so a client
  may ask before running it.

## Writing a package

The agent writes a package with these four tools, and never with its own file tools: the app
builder skill says so. Each takes the package folder and what to change, and writes it only when
the package pipeline passes the package as it would then be:

- `write_package_file`, `{ package, path, content }`: one file of the app definition, whole;
- `remove_package_file`, `{ package, path }`: one file of the app definition taken out, any
  `write_package_file` writes but `app.json`, then `app-registry`, which takes it out of the
  component's `<app>`, or its `<layout>` for a layout. A file another still names, a queue the menu
  opens say, is refused until that one is written without it, in one `apply_package_changes`;
- `apply_generator`, `{ package, generator, options }`: one of `app-package`, `app-layout`,
  `app-form`, `app-queue`, `app-action`, `app-registry`, `app-model`, `app-connector`, a
  connector of the kit's own beside its bundle, and `app-dependency`, a package it depends on, in
  `package.xml`, with its options named as
  `npx nx g ./tools/satori-generators:<generator>` takes them;
- `apply_package_changes`, `{ package, changes }`: up to 32 of them, in order, each
  `{ "kind": "write", "path", "content" }`, `{ "kind": "remove", "path" }` or
  `{ "kind": "generator", "generator", "options" }`, checked once at the end. It is for steps each
  refused alone: a new demo kit is refused until it has a model and a record page (`app-package`,
  `app-model`, `app-layout`), a hand-written `home.json` until `app-registry` has the component
  name it, and a queue given another id until its old file is gone, the new one written, the menu
  and the home name it, and `app-registry` names the new file: a remove, three writes and
  `app-registry`, in one call.

What each does:

1. **It refuses, before anything runs, what it may not write:**
   - a package that is not one folder directly inside `business-apps/packages/`, or inside the
     folders `BUILDER_PACKAGE_ROOTS` names instead; named with a `.` or `..` part, since the file
     system follows a link before a `..` and the text does not; whose name is not in kebab case,
     as `app-package` names one; that is a link, whose real path is not its root's, or that holds a
     symbolic or hard link anywhere. A package that does not exist, unless the first change is
     `app-package`;
   - a path that leaves the package: absolute, with a `..`, `.` or empty part, a backslash or a
     colon. A hidden file or folder;
   - a file no writer here writes. `write_package_file` writes the app definition's files under
     `bundle/agentic-ui-config/`, at the places the pipeline reads them: `app.json`, `home.json`,
     `navigation.json`, `actions.json`, `queues/<id>.json`, `labels/<language>.json`,
     `tasks/<workflow>.<step>.layout.json` and `layouts/<Type>/<mode>.layout.json`. A generator
     also writes the component (`bundle/OSGI-INF/*.xml`), the manifest, `package/package.xml` and
     `install.xml`, `build.mjs`, `bundle/schemas/*.xsd`, `content-model.json`, `README.md` and
     `.gitignore`. Nothing writes `deployment/`, whose build allow-list is what CI gives the
     pipeline, so an agent could otherwise allow its own operations (decision 3); an asset; code,
     such as `demo/*.mjs`; or `dist/`;
   - a path one of whose folders, or itself, differs from one the package holds only in case:
     where case is ignored it is that one, under a name it was not given;
   - a generator other than those nine; an option its schema does not have, or not of its type,
     its values or its pattern; `package`, `name` or `directory` among the options, which the
     package argument gives; and `modelServer`, since a generator given an address sends
     `NUXEO_USER` and `NUXEO_PASS` there. `app-model` runs only for a demo kit: a package the same
     call makes, or one that ships its own `content-model.json` already, which only `app-model`
     writes. On a customer's package it would add types and page providers that, installed,
     replace the server's, and hold the package to a model the agent wrote. A `model` is a JSON
     file of the package, or one inside the repository or a package root, through no link and no
     hidden folder, as `validate_package` reads an allow-list; that one must be a file, not a FIFO
     that would hold every write waiting, is read by the tool without following a link, and the
     generator is given the copy. A customer's model can be exported into the checkout's `tmp/`,
     which git ignores: `npm run app-package:model -- --server <address> --out tmp/content-model.json`.
2. **It makes the changes to a staging copy:** the package's files, but for its `dist/`, in a
   folder of its own in the system's temporary directory. A file is written there. A generator runs
   in a process of its own, `src/run-generator.ts`, which loads it with `tsx` and gives it Nx's
   tree, whose reads under the package's path go to the staging copy and whose writes stay in
   memory and come back to the server. The tree is rooted in a folder of its own that holds only
   the repository's `.prettierrc` and `.editorconfig`: Nx's `formatFiles` looks for a prettier
   configuration upwards from the tree's root joined with each file, and loads the nearest, so
   rooted at the repository it would load a `prettier.config.mjs` the package held, and run it.
   Each file it would write must be inside the package and one a generator writes, or nothing is
   written. Its process gets from the environment what the pipeline does: no credential.
3. **It validates the staging copy as `validate_package` validates a folder alone, as CI does:**
   steps 1 to 6, with the package's own `deployment/build-allow-list.json` when it has one,
   `libs/platform`'s version, and its own `content-model.json` when it ships a stand-in model, and
   with `--kits` the folder the package is in, so that its names are compared with the other
   kits' there, as CI compares a kit in `business-apps/packages/` with the others: a queue id, an
   app address or a page provider another kit has is refused at write time, not at the release
   candidate (`package-pipeline.md`, section 2). It
   takes no other allow-list, registered file or platform version, so nothing the agent passes can
   register an id: an unregistered widget, rule or operation is refused at write time. Each app
   definition file the changes touch must be a JSON object of `"version": 2`, since the validator
   does not check a layout of version 1, which the pipeline alone would pass whatever it named.
4. **It writes only with no finding and no refusing step.** Otherwise the answer says
   `written: false`, with the findings, the step that refused it and what would have changed, and
   the package is byte for byte as it was. With none, a new package's folder is made, only when
   there is none, and the write takes the package's lock, `dist/builder-mcp-write.lock`, which a
   write by another process, such as a second server on the same checkout, takes too. The lock is
   made whole or not at all: the process's id is written to a file of its own, then linked to the
   lock's name, which a link takes only when it is free. A lock a running process holds refuses
   the write; one whose holder is gone is moved aside and taken over, unless what was moved is not
   the lock judged stale, which is then put back. Then the package is read again, and one that
   changed since the staging copy was taken, or gained a link, or a name that differs from another
   only in case, is not written. Then each file is written into a folder of the write's own in the
   package's `dist/`, which git and the builder leave out, and renamed into its place, which
   replaces a file whole and keeps its mode, once the folder it goes in is found to be where the
   package's real path says. A failure part way puts back every file already moved and removes
   every folder made, a new package's own included, so the package is as it was. The lock, and
   `dist/` when the write made it, are removed afterwards; one that cannot be is named in the
   note, and the write stands.

The answer holds `written`; `changes`, each file `created`, `updated` or `removed`; `validation`,
the pipeline's answer, naming the package rather than its copy; `generatorOutput`, what each
generator printed, such as what to run next; once written, `warnings`, when there is one, for
what no check refuses and the package still lacks: each of a demo kit's own schemas with no
Properties heading, `layout.schema.<schema>`, in `labels/en.json`, which
`kit-schema-labels.spec.ts` asks of every kit (`src/schema-headings.ts`); and a `note`. One write runs at a time in a server,
and one commit at a time in a package. "As CI does" is on the files the package holds here: a
local file git ignores is checked here too, and CI, which checks out only what is committed, is
the stricter.

**What it never does:**

- **Run package code.** The generators are this repository's, loaded by their path, and their
  tree is rooted where formatting finds the repository's configuration and nothing of the
  package. The pipeline runs a package's `build.mjs` only once step 1 has found it the
  generator's, byte for byte, as for `validate_package`.
- **Write outside the package**, but for its staging folder, which is removed. A server killed
  outright part way through a commit cannot put files back, and can leave its folder and its lock
  in `dist/`; the lock is taken over by the next write, since its holder is gone.
- **Read a server, publish, sign or tag.** None of the three sends a request.

**What it cannot stop:** a process that writes into the package at the same moment as a commit,
outside the lock, such as an editor or the agent's own file tools. Each folder is checked just
before its file is moved, not held, so such a process could still swap a folder for a link in
between; and three writes at once on one stale lock could each take it, in the moment between
moving a live lock aside and putting it back. The skill keeps the agent's writes to these tools.

**What it does not do yet:**

- **Hold a package to a server's model.** Like CI, it gives the pipeline no content model, so a
  package on a customer's server is held to none, and a misspelt field there still passes. Run
  `npm run app-package -- <package> --model <file>` as well, as the skill says.
- **Compare with the version before** (`--previous`): raising a version is a person's step.

## Releasing a package

`release_check`, `{ package, previous? }`, runs the release check, `scripts/app-release-check.mjs`
here and `satori release-check` bundled, the one implementation in
`scripts/package-pipeline/release-check.mjs`, with what `validate_package` gives the pipeline as CI
does, the package's own allow-list and the platform's version, and `--kits` the folder the package
is in. It answers `ready`, the `reasons` it is not, what was `unchecked`, the `tag`,
`app-package/<name>/<version>`, and, ready, the `commands` a person runs: the tag and its push.

- **It builds and validates the package,** and with `previous`, the package as it is installed,
  inside the repository, holds it to that one by the upgrade check: here a package folder, as
  `app-upgrade-check.mjs` takes one, and bundled a folder or its zip, as `satori upgrade-check`
  does.
- **Its tag must not be one git has** in the repository the package is in. A tag pushed elsewhere
  and not fetched is not seen, which `unchecked` says.
- **It never tags, pushes or publishes,** never calls the Marketplace, and gets no credential: the
  check runs as the pipeline runs, with `PATH`, the temporary folder and the locale only. The skill
  tells the agent to hand the commands to the person, never to run them.

`src/release-check.spec.ts` runs it on copies of a kit in scratch git repositories of their own:
ready, a version tagged already, a package that does not build, a package in no git repository, and
a path outside its roots.

## Previewing a package

`preview_package` shows a package in the app running from this checkout, `npx nx serve nuxeo-ui`,
as dev mode would on a server:

1. **It validates first,** as `validate_package` does, with the same arguments. A package the
   pipeline refuses is not served, and the answer holds the findings.
2. **It serves through `config:dev`.** It runs `scripts/dev-config.mjs`, the script
   `npm run config:dev` runs, with Node, as npm would, giving it one option per file the dev server
   can serve: `--layout` for each `layouts/<Type>/<mode>.layout.json`, `--home`, `--navigation`,
   `--queue` for each queue, `--labels` for each language and `--task` for each task form. The
   script writes them into `apps/nuxeo-ui/public/agentic-ui-config/`, which git ignores, and
   **replaces what was served before**: one package is previewed at a time.
3. **It says what it could not serve,** and why: `app.json`, which the app registry serves on a
   server, not the development server; `actions.json` and `modules/`, which nothing in the app reads
   yet; `assets/`, which `config:dev` does not serve; version 1's fragments; and a file whose name
   the validator accepts and `config:dev` does not, such as labels for `es-419`, which would stop
   the script whole.
4. **It checks the dev server,** at `DEV_SERVER_URL`: each file the dev folder holds is asked for
   and compared byte for byte, and each the run removed is asked for again. Those not answered as
   they should be are named; the package is served all the same. The dev server sees a new file a
   moment after it is written (measured: under a second), so it is given five seconds. A dev server
   started before `agentic-ui-config/` existed serves nothing under it until it is restarted, and
   one started from another checkout or worktree serves that one's folder: the answer says which
   to do. Nothing answering means it is not running.
5. **It answers with the addresses:** the home, each queue and the tasks page, under
   `<DEV_SERVER_URL>/#/`. A record page opens on a record of its type, which the tool does not look
   up, since it reads no record: open one from a queue or a search. Each layout is named by what it
   draws, by its mode: the record page (`view`), its Properties panel (`metadata`), the Edit form
   (`edit`) or the Create form (`create`).
6. **For a demo kit, it says how to see the pages anyway,** in `standIn`. A package with a stand-in
   model, `content-model.json`, has types no server holds, so the dev server alone shows its shell. The tool runs `scripts/kit-stand-in.mjs --check`, which reads
   the kit's files and sends nothing, and answers with the two commands to run: the stand-in,
   `npm run kit:stand-in`, and the dev server pointed at it. Then a record page of each type, by
   its address, the page providers the stand-in answers, and those it answers HTTP 501. For a kit
   whose data the stand-in does not read, `reads` is false, with the reason. `null` for another
   package.

The app still signs in to the Nuxeo server the dev server proxies to
(`apps/nuxeo-ui/proxy.conf.json`), and draws what that server holds: the types, page providers,
workflows and records the package names must be there. With the stand-in in between, it draws the
kit's types, records and page providers from the kit's own files, and the rest from that server
([package-pipeline.md, "A demo kit's pages in dev mode"](../../docs/business-apps/package-pipeline.md#a-demo-kits-pages-in-dev-mode)).

**What it writes, and nothing else:** the dev folder, through the script; and, while it runs, a
folder of its own in the package's `dist/`, for the pipeline's zip and what step 5 unpacks to read
it back, removed afterwards, with `dist/` itself when the tool made it. The app definition's files,
`bundle/agentic-ui-config/`, are read before the pipeline runs and again after the script, and a
package whose definition changed in between is
refused, with the dev folder put back to the platform's defaults: what is served is what was
validated. No credential reaches the pipeline or the script.

**On a server, in dev mode.** A Nuxeo server with the Satori package can read a development
override folder on every request, `${nuxeo.data.dir}/agentic-ui-config-dev`, once
`nuxeo.agentic.ui.config.dev=true` is in its `nuxeo.conf`
([extension-reference.md](../../docs/extension-reference.md), "The fast loop while you are tuning
a value"). That folder takes only `bootstrap*.json`, `manifest*.json`,
`layouts/<Type>/<mode>.layout.json` and `assets/` (`DevOverrides.java`), and the configuration
servlet answers only those addresses. So on a server it previews a package's **layouts** and
nothing else: not the home, the menu, the queues, the labels or the task forms, which the app
registry serves only from an installed package that contributes its app. By hand, on the local Docker one, after setting the property and restarting once:

```bash
docker exec nuxeo mkdir -p /var/lib/nuxeo/agentic-ui-config-dev
docker cp business-apps/packages/<package>/bundle/agentic-ui-config/layouts \
  nuxeo:/var/lib/nuxeo/agentic-ui-config-dev/
```

The tool does not do this: writing to a server is a person's decision, and the property must never
be set on a shared or production server. Measured on 23 November 2026, the local Docker Nuxeo has
the Satori package and the Payers kit installed and the property unset.

## What it sends, and where

Hyland's AI use requirements apply to everything an agent reads. This server is built so that the
only place it sends anything is the Nuxeo server it is configured with:

- **One server, read only.** Every request is a `GET` under `<NUXEO_URL>/nuxeo/api/v1/`. There is
  no other method in the code, so no tool can write, run an operation or start a workflow. A
  redirect is never followed, and a URL that would leave the configured server is refused before
  it is sent.
- **Nothing else goes out.** No telemetry, no other host. `validate_package` runs Node and
  `unzip` on this machine, needs no network, and reads only inside the repository.
  `preview_package` does the same, then sends `GET`s for the files it served to the dev server,
  `DEV_SERVER_URL`, which must be on this machine, with no credential and no redirect followed.
  The write tools run Node, the generators and the pipeline on this machine, send nothing, and
  refuse a generator's `modelServer`.
- **Definitions, not records.** The tools read the model, searches, workflow models, vocabularies
  and operations. None reads a document's content, a group, an audit entry or a file. A workflow
  model's own documents are read for their steps, with the workflow's schemas only, and a
  directory's entries only when it is a vocabulary. The one user read is the configured account's own `/me`, to check who the requests
  run as; no tool answers it.
- **What the tools answer goes to the agent.** The MCP client passes it to the model the agent
  runs on. Point the server at a development server whose content model you may share with it.

## Configuration

From the environment only, read once when the server starts:

| Variable                | Meaning                                                                                                                                                                                                                                                                                  |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NUXEO_URL`             | The server's origin, such as `http://localhost:8080`. Default: that. `http` only for this machine                                                                                                                                                                                        |
| `NUXEO_USER`            | Required. No default                                                                                                                                                                                                                                                                     |
| `NUXEO_PASS`            | Required. No default                                                                                                                                                                                                                                                                     |
| `DEV_SERVER_URL`        | The dev server `preview_package` serves to. Default: `http://localhost:4200`, `nx serve`'s. This machine only                                                                                                                                                                            |
| `BUILDER_PACKAGE_ROOTS` | The folders the write tools write a package in, replacing `business-apps/packages/`: absolute or from the repository, separated as `PATH` separates. Each must exist; none may hold the repository, or reach one of its folders by another spelling or through a link. Default: that one |

- **No default account.** `scripts/beta-harness/nuxeo-credentials.mjs` says why. Without the pair
  the server still starts, `validate_package` and `preview_package` still answer, and each Nuxeo
  tool says what is missing. `preview_package` needs no credential: the person signs in to the app.
- **Checked on every call.** Each tool call first asks Nuxeo who it runs as (`/me`), and reads
  nothing unless the answer is `NUXEO_USER`, so an account that stopped being accepted since the
  last call is found. A server with anonymous authentication, such as the
  local Docker one, answers a request whose credentials it did not accept `200` as `Anonymous`,
  and a model read as the guest looks complete and is not. The harness's identity guard,
  `scripts/beta-harness/identity-guard.mjs`, judges the answer.
- **The password goes in the `Authorization` header, and nowhere else.** No message includes it,
  and the processes `validate_package`, `preview_package` and the write tools start do not get it.
- **A package root that is wrong** stops the write tools, each saying why, and nothing else.

## Registering it with Claude Code

From the repository's root, in a shell where `NUXEO_USER` and `NUXEO_PASS` are exported:

```bash
claude mcp add-json nuxeo-builder --scope local '{"type":"stdio","command":"node","args":["tools/builder-mcp/src/main.ts"],"env":{"NUXEO_URL":"${NUXEO_URL:-http://localhost:8080}","NUXEO_USER":"${NUXEO_USER}","NUXEO_PASS":"${NUXEO_PASS}"}}'
```

Then `claude mcp list` shows `nuxeo-builder`, and `/mcp` inside Claude Code shows its tools.

- **Node 24 runs it as it is.** It strips the types from the TypeScript; there is no build step and
  no `tsx` for the server. The repository's `node_modules` must be installed, for the MCP SDK and
  `zod`, and for the generators the write tools run: `tsx` loads them, and Nx gives them its tree.
- **For packages elsewhere,** add `"BUILDER_PACKAGE_ROOTS":"customer-apps"` to `env`.
- **Run it from the repository's root**, or give `args` an absolute path. `validate_package` reads
  package paths relative to the repository either way.
- **The single quotes matter.** They keep the shell from expanding `${NUXEO_PASS}`, so the
  configuration holds the name of the variable, not the password.

**Without registering it,** as an agent that may not change the person's Claude configuration:
`src/call.ts` starts the server over stdio, as a client does, makes one call and prints the answer.
The server reads its settings from the shell's environment, as when registered; `call.ts` reads
none. It gives the server only the five variables above, what Node needs to run, `PATH`, the
temporary directory and the locale, and how it reaches the server, `NODE_EXTRA_CA_CERTS` and the
proxy variables (`serverEnvironment`, in `src/config.ts`): nothing else the shell holds, such as
a token for another service or a `NODE_OPTIONS` that loads other code, reaches it. It exits 0 when the tool answered, 1 when it answered with an error, printed to stderr, and 2
when the command was wrong.

```bash
node tools/builder-mcp/src/call.ts --list
node tools/builder-mcp/src/call.ts validate_package '{ "package": "business-apps/packages/facilities-demo" }'
node tools/builder-mcp/src/call.ts apply_package_changes - < changes.json   # long arguments, from a file
```

## Outside this repository: `satori mcp`

The same server runs in a customer's own configuration repository, bundled into
[`@nuxeo/satori-cli`](../satori-cli/README.md) as `satori mcp`, which the `.mcp.json` that
`satori agents sync` writes starts from `node_modules/.bin`. `bundle.mjs`, which the tool's build
calls, makes it: `mcp.mjs` from `src/main.ts`, and `mcp-generator.mjs`, the generators' process, from
`src/bundle/run-generator.ts`. Its tools are these, by name, title, annotations and arguments, and their descriptions name the
configuration repository's places and commands, not this repository's. What
differs is where things are, which `src/host.ts` decides when the server is built, from what esbuild
defines, never from the environment:

| What                                       | In this repository                                             | `satori mcp`                                                                                                                                                      |
| ------------------------------------------ | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The root, which a package's path is from   | this repository                                                | the folder it is started in, or `--root`'s                                                                                                                        |
| `validate_package`, and each write's check | `scripts/app-package.mjs`                                      | the tool's own `satori build`: the steps `satori validate` takes, from the same modules, `scripts/package-pipeline/`, at the same version                         |
| The platform's version                     | `libs/platform`'s                                              | the one the tool carries                                                                                                                                          |
| Where the write tools write a package      | `business-apps/packages/`, or `BUILDER_PACKAGE_ROOTS`'s        | `config-packages/`, or `BUILDER_PACKAGE_ROOTS`'s                                                                                                                  |
| The generators                             | `tools/satori-generators`, loaded by `tsx`, with Nx's tree     | the same sources, bundled, with a tree of their own, `src/bundle/tree.ts`, and `src/bundle/devkit.ts` for `@nx/devkit`: Prettier's standalone build and EJS       |
| What a generator reads outside a package   | this repository                                                | `generators/`, beside the tool: their schemas and templates, the platform's routes and version, and `formatting.json`                                             |
| `preview_package`                          | serves to the development server                               | refuses, serving nothing: it needs this repository's development server and `config:dev`                                                                          |
| `release_check`                            | `scripts/app-release-check.mjs`                                | the tool's `satori release-check`, the same check                                                                                                                 |
| What the descriptions name                 | this repository's places and commands                          | the configuration repository's: `config-packages/`, `satori build`, `satori validate --model` (`HOST.words`)                                                      |
| What a generator says next                 | `npm run app-package`, `npx nx g`, `npm run app-package:model` | `satori validate`, `apply_generator` with its arguments, `satori model pull`: the request's `host`, `HOST.kind`, which `generator-process.ts` gives the generator |

- **One generator.** A generator run by `satori mcp` writes what it writes here, byte for byte:
  `formatFiles` formats with the same Prettier, with every plugin its Node build has, and this
  repository's configuration as Prettier resolves it for each kind of file, written at build time;
  `generateFiles` renders with the EJS Nx renders with. `tools/satori-cli/selftest.mjs` runs every
  app generator through both runners on the same package, and holds them to the same answer.
- **What it can reach is what it can here.** Nuxeo: `GET`s under `<NUXEO_URL>/nuxeo/api/v1/`, as
  `NUXEO_USER`, from the environment the IDE gives it, which `.mcp.json` names and never holds.
  Files: the packages inside its root, through no link and no hidden folder; the files the tool
  carries; and, for a write, a staging copy in the system's temporary folder, then the package,
  under its lock. Processes: Node, running the tool's own `satori.mjs build` and
  `mcp-generator.mjs`, each given only `PATH`, the temporary folder and the locale, so no
  credential, and `unzip`. Nothing else, and no other host.
- **Nothing of this repository.** The tool's selftest starts it from a tarball, in a folder with no
  `node_modules`, under Node's permission model, confined on its command line to that folder, and
  calls `validate_package`, a write it refuses and a generator's write it keeps. Node passes a
  permission given on the command line on to every Node process the server starts; one given in
  `NODE_OPTIONS` it would not, since the server gives what it starts an environment of its own. To
  confine the server, give the flags on its command line.
- **Not in it:** `call.ts`, the recorder and the specs, which are this repository's.

## Running and testing it

```bash
npx nx test @nuxeo-satori/builder-mcp
npx nx run @nuxeo-satori/builder-mcp:typecheck
```

- **The unit tests run against recorded answers** of the local Docker Nuxeo, in
  [`src/testing/recorded/`](src/testing/recorded/). `manifest.json` says when and from where they
  were recorded, and what was trimmed from the large answers. A read the recordings do not hold
  fails its test, naming the read.
- **The tests that run the pipeline need `unzip`**, as the pipeline does. On a Windows runner,
  which has none, vitest lists them as skipped. Anywhere else they run, and fail without it, so a
  CI image that lost it is not mistaken for a pass. Nothing here has been run on Windows.
- **`src/main.spec.ts`** starts the real entry point over stdio, as Claude Code does: with no
  credentials, with a server that answers as its guest, with one that stops accepting the account
  after the first call, validating the demo package, and running a generator for a write in the
  package root `BUILDER_PACKAGE_ROOTS` names.
- **`src/package-writes.spec.ts`** writes copies of the kits in a scratch package root, never the
  kits: each path, link and file type refused before anything runs; a write that would leave a
  finding, an unregistered rule, a layout of version 1 with an unregistered widget, which the
  pipeline alone passes, and an operation off the build allow-list, each refused with the package
  unchanged; a move that fails part way, and one the file system refuses, each put back; a package
  that changed or gained a link while it was checked, and a new one made meanwhile; a lock held,
  and one left behind; a path or a folder that differs only in case; a file's mode kept; a `..`
  in the package path after a link; a FIFO as the model; `app-model` on a package with no
  stand-in model; generators run on the staging copy, a generator writing outside the package, a
  `prettier.config.mjs` at the package's path that formatting must not load, and a new package
  made in one call. The checks against a write with a finding, a path that leaves the package, a
  link, a file of version 1, a package changed meanwhile, a move that fails part way, the lock,
  case, a mode, an option's pattern, that configuration, a `..` package path, a FIFO model and
  `app-model` outside a demo kit were each removed or undone once, and their tests seen failing,
  before they were trusted. The lock's two-process races are not reproduced by a test.
- **`src/preview-package.spec.ts`** runs the real pipeline and a byte copy of
  `scripts/dev-config.mjs` in a scratch checkout of its own, so the tests never write this
  checkout's dev folder, against a stand-in dev server: the files served and not, a refused
  package, a dev server that is down, behind or slow to see a file, a package changed while it was
  previewed, and no credential reaching the script.
- **The recorded run.** With a Nuxeo running, this runs every Nuxeo tool's reads against it and
  prints what each answered. Without `--check` it also rewrites the recordings, which are
  committed to a public repository, so:
  - **it keeps stock Nuxeo names only.** Every list the server answers is trimmed to the names in
    `KEPT` (`src/testing/recordings.ts`), each kept type to its stock facets and schemas, and a
    test holds the recordings to that list. What a kept name holds is kept as the server answered
    it: a server that overrides `default_search` or adds entries to `country` puts that in. So
    record from a stock server, such as the local Docker one;
  - **it keeps no document property but the workflow's own**, and writes none that would hold
    `NUXEO_USER` or `NUXEO_PASS`;
  - **it writes only from a server on this machine**, refusing before any request. That checks the
    host, not whose model the server holds: a forwarded port or a restored customer database
    passes it, which is what the first two are for.

  Read the diff before committing them all the same:

  ```bash
  node tools/builder-mcp/src/testing/record.ts --check
  ```

**Exit codes of the recorder:** 0, every scenario answered as expected; 1, one did not, or
nothing was written; 2, no credentials.
