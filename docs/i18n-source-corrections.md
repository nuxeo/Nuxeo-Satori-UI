# NXSAT-861 English source corrections

## 1. Scope

The 28 English source messages and their matching translator-context entries are corrected to
match existing application behavior: 16 access-permission labels, one republish confirmation,
three panel instructions, two selection summaries, one file-size label, one column-settings title
and four notification labels. The publish operation, permission model, selected-item count and
layout are unchanged.

The existing translation keys are retained. These corrections describe the operations the keys
already represent; they do not repurpose a key for a different operation. Retaining them also
preserves approved Crowdin translations, including the 39 separately exported corrections in
[PR #401](https://github.com/nuxeo/Nuxeo-Satori-UI/pull/401). Historical key suffixes such as
`right`, `weight` and `select-an-agent-on-the-right` do not instruct translators to use a physical
direction or weight. Their context states the intended meaning explicitly.

## 2. Localization handoff

The source upload uses `update_without_changes`, so retained approval does not establish that a
translation was reviewed against the corrected English. After the source/context upload:

1. Review the 28 modified source messages in Crowdin project 160. Use the English catalogue and
   context diff in this PR as the review list. Check all affected target languages, including
   translations whose previous approval survived the source update.
2. In particular, selected-count summaries must describe the actual selected count without
   claiming that all matching results are selected. Keep `{{ count }}` and `{{ tool }}` intact.
3. Obtain linguistic approval, download the approved export through the existing workflow and
   review the resulting translation PR. Do not hand-edit non-English catalogues.
4. Check that existing translated values do not revert to English. The 39 corrections already in
   PR #401 remain a separate integration; this source change does not claim that PR is merged.

The English fallback at `libs/shared/ui/src/lib/i18n/platform-en.ts` is generated with
`node tools/i18n/platform-english.mjs`. Application-only keys are intentionally excluded; every key
used by the published platform package receives its corrected English value.

## 3. Verification

The selection-topbar regression renders the real English catalogue for counts of one and three.
It must show `1 item selected` and `3 items selected`, without an unsupported claim that every
matching result was selected. The cases fail with the original source strings.

Run the catalogue, interpolation-placeholder, translator-context, shipped-language and generated
fallback guardrails, affected lint/build/tests and the normal PR checks. Verify the permission
labels, republish confirmation, file-size label, selection summary and panel instructions in the
application. Arabic and Hebrew instructions must make sense with right-to-left layout.

All ten languages remain configured. This change does not edit non-English exports or complete
the separate product triage for unfinished administration controls in NXSAT-861.
