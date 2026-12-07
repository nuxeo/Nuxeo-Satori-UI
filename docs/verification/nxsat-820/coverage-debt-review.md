# Coverage exception review — 4 December 2026

The Sonar workflow for UI commit `8e35302a76d1b83e441b3d3db1e80eacbe3c26b3`
failed its coverage-debt gate because 19 existing exceptions expired on 30 November.
The measured Search and shared-component coverage floors passed. The workflow's
coverage-debt gate runs after scanning; this failure is distinct from the Sonar quality gate.

## Search state now measured

`search-aggregation.service.ts` is changed by this ticket and had previously been mocked
by its consumers. Two new tests exercise the real service through signal consumers:

- Consecutive saves notify saved-search consumers without clearing the selected search.
- Explicit resynchronization notifies keyword consumers when the applied term is unchanged;
  editing a request draft alone does not relabel the applied term.

The fresh, uncached Nuxeo-client coverage run passed **891 tests in 56 files**.
All 12 measured statements and all three functions in the service were exercised.
Its dated exception is removed. The project reports 88.12% statements and 89.71% lines;
the total test count across the previously verified targets plus these two tests is 7,600.

## Remaining unchanged debt

The remaining 18 source files are unchanged from PR merge base
`6b6b41ff8e02c6913426c0df7acca68b80ff9398` through the reviewed UI commit.
The fresh CI report identified them as zero-statement entries in their **owning-project**
reports. A source/test ownership review found no owning-project spec that makes an entry
stale. Their acceptance is renewed through **4 January 2027**, with an individual reason
in `.ai/state/coverage-uninstrumented-allowlist.json` describing the outstanding behavior.
These are acknowledged coverage gaps, not verified functionality or permanent exemptions.

| Owning project     | Files still requiring coverage                                                                                                                                            |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| nuxeo-client       | folderish-types, saml-login.config, asset-aggregation, asset, clipboard-target, content-model, document, nuxeo-drive, principal-permissions, task, trash-filter, workflow |
| permission-dialogs | legacy delete-permission-dialog                                                                                                                                           |
| ui                 | compare-icon-image, document-compare-dialog, open-document-compare-dialog, export-dialog, share-dialog                                                                    |

The old blanket reason “no test imports it” was too broad. Actual downstream tests exercise
asset aggregation, clipboard target, Drive token/transfer behavior and Trash reset. The gate
reads each project's own coverage map, so those consumers do not remove this debt from the
owning-project report. Similarly, the existing Nxs delete-permission dialog test covers a
different component from the legacy permission-dialogs entry.

All 18 files contain executable initialization or methods. None is moved into the permanent
`noStatements` exemption. Coverage thresholds, ratchet baseline and gate logic are unchanged.
The next review must add owning-project behavior tests or explicitly reassess this dated debt.
