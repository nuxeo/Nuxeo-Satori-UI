# Quill exception review — 4 December 2026

PR #706's static gate failed because the existing Quill exception expired on
30 November. This review renews the existing low-severity acceptance through
4 January 2027. It changes no dependency, application behavior or gate logic.

## Advisory and installed version

- The [primary advisory, GHSA-v3m3-f69x-jf25](https://github.com/advisories/GHSA-v3m3-f69x-jf25)
  identifies CVE-2025-15056, low severity, affected version `=2.0.3`, and no patched version.
- Fresh `npm view quill version dist-tags versions --json` reports `latest: 2.0.3`
  and no later stable release. The registry output was saved with the local audit artifacts.
- Fresh `npm audit --omit=dev --json` reports this same advisory and range, with
  one low finding and zero moderate, high or critical findings. Its `fixAvailable`
  suggests **2.0.2**, a downgrade, rather than a newer patched release.

## Mitigation review

Source was reviewed in the isolated PR checkout at UI commit
`8e35302a76d1b83e441b3d3db1e80eacbe3c26b3`.

1. `readQuillHtml()` in `note-editor.ts` sanitizes `getSemanticHTML()` with DOMPurify
   before returning. `onSave()` emits that result, and the parent `saveNote()` persists
   the same body as `note:note`.
2. The only other production `getSemanticHTML()` caller, `applyExternalContent()`,
   uses the value only for an equality comparison and discards it.
3. `htmlReadonlyView` renders stored HTML through `renderTrustedHtml()`, which
   sanitizes before trusting it for the template's `innerHTML` binding.
4. The existing export regression test drives `onSave()` with script and `onerror`
   markup, checks both are absent from the emitted value, and checks legitimate
   “Note body” content survives. Returning an empty string cannot satisfy that test.

The write claim applies specifically to **Quill export**. Source mode intentionally
emits manually edited HTML unchanged; it is not described as sanitized on write.
Stored HTML is independently sanitized on the reviewed read path.

## Validation and bounded acceptance

The focused command below passed **54 tests in one file**, without cache:

```text
nx run document-detail:test --testFiles=src/lib/note-editor/note-editor.spec.ts --maxWorkers=2 --skip-nx-cache --outputStyle=static
```

The advisory ID, affected range, severity and all four AST-checked mitigation anchors
remain unchanged. The exception must be reviewed again by **4 January 2027**, or sooner
if Quill publishes a replacement release or these code paths change. This is an
explicit time-limited acceptance of a mitigated finding, not a claim that the installed
package is vulnerability-free. No alert is dismissed and no gate is weakened.

The local Windows supply-chain command reached its module-reference self-test and stopped
with `EPERM` while creating a directory symlink. It is not recorded as a local gate pass;
the unchanged Linux CI gate is the final validation for this exception update.
