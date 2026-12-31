---
title: 'Satori components: with and without Satori access'
---

<!--
Source of the Confluence page of the same title; docs/satori-components/with-and-without-satori.confluence.json
names the page. Publishing replaces the page, so edit here, never there.

Every component exported from libs/shared/satori-components/src/index.ts, or opened by something
it exports (the toast, through NxsToastService), needs a section under "Side by side" and a row
under "All components"; `npm run docs:satori-comparison:check` fails CI otherwise. The images are not committed: `npm run docs:satori-comparison:capture` renders them
into the evidence folder, and `npm run docs:satori-comparison:publish` attaches them to the page.
On GitHub they show as missing images, by design.
-->

# Satori components: with and without Satori access

## Summary

The `nxs-` library renders the same pages whether or not a customer has access to Satori. Eleven primitives — avatar, tag, status tag, breadcrumbs, rich tooltip, error state, tabs, the document toolbar's action bar, the card, the empty state and the upload — exist twice, under one registered ID each: a built-in version in `@nuxeo/satori-platform/components`, and a thin wrapper around Satori's own component in `@nuxeo/satori-platform/components-satori`. Every other component is the same component in both cases; only the theme differs.

> **Note:** the library is not published yet; this page describes the configuration it is built to support.

## Why both exist

`@hylandsoftware/satori-ui` is published only on GitHub Packages and needs a token, while our library must install from public npm with no credentials. An Angular build fails on a missing import, so the library cannot import Satori and skip it when absent.

Material is not a substitute: Satori is built on Angular Material and adds these components on top, and Angular Material has no avatar, breadcrumbs or rich tooltip (its chip is not Satori's tag).

Pages ask for the ID, never `sat-*`, which keeps Satori types out of our public API so a Satori upgrade only touches the wrappers.

## How it is decided

A page never names a component; it asks for the ID, e.g. `nxs.primitives.avatar`, with the same inputs, e.g. `{ initials: 'NK', color: 'teal', label: 'Narasimha Koppula' }`, and whatever is registered under that ID renders.

## With Satori access

Install `@hylandsoftware/satori-ui` from GitHub Packages (this needs a token) alongside our library.

Register the providers `provideSatori()` (theme and icons), `provideNxsComponents()`, then `provideNxsSatoriComponents()` — the later registration wins, so everything rendered by one of these IDs renders Satori's component in Satori's theme: `<sat-avatar>`, `<sat-category-tag>`, `<sat-status-tag>`, `<sat-breadcrumbs>`, `<sat-rich-tooltip>`, the error states, `<sat-navigation-tabs>`, and Satori's action-bar buttons.

The Satori components also need Satori's translation strings: register `provideAndConfigureSatoriUITranslations()` from `@hylandsoftware/satori-ui/translations`, or add Satori's `sat.*` strings to your own translation loader. Without them, the breadcrumbs' "Show more breadcrumbs" button, the breadcrumbs' screen-reader name when no `label` is given, and the rich tooltip's close hint show raw translation keys.

The wrapper maps our inputs onto Satori's: our `color` becomes Satori's `category`, and initials are never passed empty, because an empty value crashes Satori's avatar.

Our own product app is in this group.

## Without Satori access

Install from public npm only. Satori is an optional peer, so the install succeeds (verified: with no credentials the install works, and the same install fails with a 404 if Satori is made required).

Register only `provideNxsComponents()`; the same IDs render the built-in `nxs-` versions. Same page template, IDs and inputs.

The whole app takes the customer's own Material theme, not only these eight.

## Satori installed but not registered

Leaving out `provideNxsSatoriComponents()` gives the built-in versions; nothing breaks.

## Side by side

Every component in the library, with the same inputs on both sides: on the left without Satori (built-in components, Material theme), on the right with Satori. The eleven primitives with a Satori variant render Satori's own component when Satori is registered, and come from the "Primitives/By registered ID" story, whose template and inputs are the same in both Storybooks — only what is registered differs. Every other component is the same story under Satori's theme.

### Avatar

| Field           | Value                                                                                                                |
| --------------- | -------------------------------------------------------------------------------------------------------------------- |
| Component       | `NxsAvatarComponent`                                                                                                 |
| Registered ID   | `nxs.primitives.avatar`                                                                                              |
| With Satori     | Satori's own component: `NxsSatoriAvatarComponent` renders `<sat-avatar>`                                            |
| Storybook story | `primitives-by-registered-id--material-registration`; with Satori `primitives-by-registered-id--satori-registration` |

![Avatar: without Satori on the left, with Satori on the right](avatar-side-by-side.png 'Left: without Satori (built-in component, Material theme). Right: with Satori. Same inputs.')

Both are 36 px teal circles. Satori's has a thin white border and uses Noto Sans; the built-in one blends teal with the Material theme's surface and text, so it is a little darker and greyer. Each of the eight colour names is its own hue on both sides, in any theme. At size 24 both show one initial. Screen readers hear one image, named by `label`, on both sides; a label of only spaces or invisible characters makes both decorative.

### Tag

| Field           | Value                                                                                                                |
| --------------- | -------------------------------------------------------------------------------------------------------------------- |
| Component       | `NxsTagComponent`                                                                                                    |
| Registered ID   | `nxs.primitives.tag`                                                                                                 |
| With Satori     | Satori's own component: `NxsSatoriTagComponent` renders `<sat-category-tag>`                                         |
| Storybook story | `primitives-by-registered-id--material-registration`; with Satori `primitives-by-registered-id--satori-registration` |

![Tag: without Satori on the left, with Satori on the right](tag-side-by-side.png 'Left: without Satori (built-in component, Material theme). Right: with Satori. Same inputs.')

Satori's is a little larger — 24 px tall with 14 px text, against 20 px with 12 px — with softer colours. Neither cuts a long label short: the built-in one wraps it onto a further line inside the tag, as Web UI's tags do, while Satori's stays on one line and spills out of a narrow box.

### Status tag

| Field           | Value                                                                                                                |
| --------------- | -------------------------------------------------------------------------------------------------------------------- |
| Component       | `NxsStatusTagComponent`                                                                                              |
| Registered ID   | `nxs.primitives.statusTag`                                                                                           |
| With Satori     | Satori's own component: `NxsSatoriStatusTagComponent` renders `<sat-status-tag>`                                     |
| Storybook story | `primitives-by-registered-id--material-registration`; with Satori `primitives-by-registered-id--satori-registration` |

![Status tag: without Satori on the left, with Satori on the right](status-tag-side-by-side.png 'Left: without Satori (built-in component, Material theme). Right: with Satori. Same inputs.')

Both take the same label, `status` and `hideIcon`, and both have the seven statuses Satori's status tag has. The built-in one draws its colours from Material's theme roles, so its palette differs from Satori's. Each status takes its own background and text colour, which `--nxs-status-tag-<status>-background` and `-foreground` override.

### Breadcrumbs

| Field           | Value                                                                                                                |
| --------------- | -------------------------------------------------------------------------------------------------------------------- |
| Component       | `NxsBreadcrumbsComponent`                                                                                            |
| Registered ID   | `nxs.primitives.breadcrumbs`                                                                                         |
| With Satori     | Satori's own component: `NxsSatoriBreadcrumbsComponent` renders `<sat-breadcrumbs>`                                  |
| Storybook story | `primitives-by-registered-id--material-registration`; with Satori `primitives-by-registered-id--satori-registration` |

![Breadcrumbs: without Satori on the left, with Satori on the right](breadcrumbs-side-by-side.png 'Left: without Satori (built-in component, Material theme). Right: with Satori. Same inputs.')

When space runs out, both fold the middle of the trail into a "…" menu ("Show more breadcrumbs"), keeping the first item and the current page. Satori has its own chevron icon and a rounded purple focus ring. Satori fits a trail to its box only when it starts or the box resizes, not when the trail changes, so ours hands each new trail to a new `sat-breadcrumbs`; without that, a long trail overflowed after navigating.

Both name the landmark from our `label`; with no label, Satori's uses its own translation. One gap on the Satori side: at 110 px or narrower Satori hides every item, including the current page, where the built-in breadcrumbs keep "…" and the current page and cut the page's name short.

### Rich tooltip

| Field           | Value                                                                                                                |
| --------------- | -------------------------------------------------------------------------------------------------------------------- |
| Component       | `NxsRichTooltipComponent`                                                                                            |
| Registered ID   | `nxs.primitives.richTooltip`                                                                                         |
| With Satori     | Satori's own component: `NxsSatoriRichTooltipComponent` renders `<sat-rich-tooltip>`                                 |
| Storybook story | `primitives-by-registered-id--material-registration`; with Satori `primitives-by-registered-id--satori-registration` |
| Captured        | Opened from the keyboard                                                                                             |

![Rich tooltip: without Satori on the left, with Satori on the right](rich-tooltip-side-by-side.png 'Left: without Satori (built-in component, Material theme). Right: with Satori. Same inputs, opened from the keyboard.')

Both open on hover or keyboard focus after 200 ms, close 1.5 s after the pointer leaves, and close at once on Escape. The built-in one also opens on click, Enter or Space, which Satori's ignores; it closes as soon as keyboard focus leaves, where Satori's waits 1.5 s; and Escape closes it wherever focus is, where Satori's hears Escape only while focus is on its button. The built-in panel is never wider than the window and moves sideways to stay on screen near either edge, in either reading direction.

Screen readers: the built-in version uses `aria-expanded`/`aria-controls` and a live region; Satori uses `role=tooltip` with linked hidden text ending "Press Escape key to close". Both use the Material Icons font for the trigger icon.

### Icon

| Field           | Value                                 |
| --------------- | ------------------------------------- |
| Component       | `NxsIconComponent`                    |
| Registered ID   | —                                     |
| With Satori     | Same component; theme only            |
| Storybook story | `primitives-icon--sized-and-coloured` |

![Icon: without Satori on the left, with Satori on the right](icon-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The same Material Icons glyph in both; it takes the theme's primary colour.

### Document type icon

| Field           | Value                                         |
| --------------- | --------------------------------------------- |
| Component       | `NxsDocTypeIconComponent`                     |
| Registered ID   | —                                             |
| With Satori     | Same component; theme only                    |
| Storybook story | `primitives-document-type-icon--across-types` |

![Document type icon: without Satori on the left, with Satori on the right](doc-type-icon-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The same icon for each document type, and no visible difference: the icons take the surrounding text colour, which both themes keep near-black.

### Thumbnail

| Field           | Value                          |
| --------------- | ------------------------------ |
| Component       | `NxsThumbnailComponent`        |
| Registered ID   | —                              |
| With Satori     | Same component; theme only     |
| Storybook story | `primitives-thumbnail--loaded` |

![Thumbnail: without Satori on the left, with Satori on the right](thumbnail-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The same thumbnail in both. It draws nothing of its own beyond the image: the caller sizes it and rounds its corners, so the theme changes nothing visible. Until the image arrives, or when there is none, the projected content shows instead, usually the document-type icon.

### Folder header

| Field           | Value                               |
| --------------- | ----------------------------------- |
| Component       | `NxsFolderHeaderComponent`          |
| Registered ID   | —                                   |
| With Satori     | Same component; theme only          |
| Storybook story | `panels-folder-header--with-detail` |

![Folder header: without Satori on the left, with Satori on the right](folder-header-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The same layout in both; the theme sets the type, the colours and the projected button's style.

### Domain hint

| Field           | Value                                 |
| --------------- | ------------------------------------- |
| Component       | `NxsDomainHintComponent`              |
| Registered ID   | —                                     |
| With Satori     | Same component; theme only            |
| Storybook story | `states-domain-hint--inside-a-domain` |

![Domain hint: without Satori on the left, with Satori on the right](domain-hint-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The same note in both; the theme sets its colours and type.

### Empty state

| Field           | Value                                                                                                                |
| --------------- | -------------------------------------------------------------------------------------------------------------------- |
| Component       | `NxsEmptyStateComponent`                                                                                             |
| Registered ID   | `nxs.primitives.emptyState`                                                                                          |
| With Satori     | Satori's own component: `NxsSatoriEmptyStateComponent` renders `<sat-empty-state>`                                   |
| Storybook story | `primitives-by-registered-id--material-registration`; with Satori `primitives-by-registered-id--satori-registration` |

![Empty state: without Satori on the left, with Satori on the right](empty-state-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same inputs.')

The same icon, heading, message and action in both, from the same inputs. Satori centres them in a column with its own measure, so the two differ in layout because the components do. The emptiness is announced once either way: the built-in component carries `role="status"` on itself, and Satori's `sat-empty-state` carries it, so the wrapper adds no second region.

It is registered under an ID, so a customer can replace it. Nothing we ship renders it by ID yet — the document list and the document history write `<nxs-empty-state>` into their own templates — so replacing the ID changes what your own hosts show, not those two screens.

### Error state

| Field           | Value                                                                                                                |
| --------------- | -------------------------------------------------------------------------------------------------------------------- |
| Component       | `NxsErrorStateComponent`                                                                                             |
| Registered ID   | `nxs.primitives.errorState`                                                                                          |
| With Satori     | Satori's own component: `NxsSatoriErrorStateComponent` renders `<sat-401-error-state>`                               |
| Storybook story | `primitives-by-registered-id--material-registration`; with Satori `primitives-by-registered-id--satori-registration` |

![Error state: without Satori on the left, with Satori on the right](error-state-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

A folder listing the server failed to answer: the same icon, heading, explanation and Retry button in both. The theme sets the type, the icon's error colour and the button's style.

It has four variants, chosen by the status of the request that failed: the session has ended, the user has no access, the item is not there, or something went wrong. Retry appears only for the last, because asking again after the first three gets the same answer. It is registered under an ID, so a customer can replace it. `NxsSatoriErrorStateComponent` re-registers the same ID on Satori, rendering `<sat-401-error-state>`, `<sat-403-error-state>`, `<sat-404-error-state>` or `<sat-500-error-state>` for the status it is given; the screenshots show the 500. The Material implementation continues to use Angular Material components.

### Banner

| Field           | Value                              |
| --------------- | ---------------------------------- |
| Component       | `NxsBannerComponent`               |
| Registered ID   | `nxs.primitives.banner`            |
| With Satori     | Same component; theme only         |
| Storybook story | `notices-banner--trashed-document` |

![Banner: without Satori on the left, with Satori on the right](banner-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

A notice within a document: a trashed document, with Restore and Delete permanently. It is the same component with and without Satori access.

It takes a message and a list of actions, each a button with its own emphasis, and a tone (info, warning or error) that picks the icon and colours. Each action is data rather than a projected button, so a host can render the same banner by its ID. It is registered under an ID, so a customer can replace it. Satori has its own banner, which this component does not yet wrap; until it does, the ID renders this component with Satori too.

### Chip set

| Field           | Value                              |
| --------------- | ---------------------------------- |
| Component       | `NxsChipSetComponent`              |
| Registered ID   | `nxs.primitives.chipSet`           |
| With Satori     | Same component; theme only         |
| Storybook story | `chips-chip-set--removable-values` |

![Chip set: without Satori on the left, with Satori on the right](chip-set-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The values a vocabulary field holds, each as a chip with a remove button, as the metadata and collection dialogs and the search filters show them. It is the same component with and without Satori access.

It takes the chips as data, each with its label and the remove button's accessible name, and it emits the chip when its remove button is pressed. The host drops the value from its own list, and the chip leaves with it. It is registered under an ID, so a customer can replace it. Satori has no removable chip of its own, so the ID renders this component with Satori too.

### Spinner

| Field           | Value                      |
| --------------- | -------------------------- |
| Component       | `NxsSpinnerComponent`      |
| Registered ID   | —                          |
| With Satori     | Same component; theme only |
| Storybook story | `states-spinner--named`    |

![Spinner: without Satori on the left, with Satori on the right](spinner-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The same Material progress spinner in both, in the theme's primary colour. The capture stops its animation, so it shows as a still arc.

### Toast

| Field           | Value                            |
| --------------- | -------------------------------- |
| Component       | `NxsToastComponent`              |
| Registered ID   | —                                |
| With Satori     | Same component; theme only       |
| Storybook story | `states-toast--error-with-retry` |

![Toast: without Satori on the left, with Satori on the right](toast-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The same dark toast in both: the message, a Retry button and a Dismiss (×) button. The theme sets the type and the colour of Retry, blue under Material and purple under Satori. A page never places the toast in a template; it calls `NxsToastService`, which is what the library exports, and the toast opens at the bottom of the window.

This is the error toast. Because it carries a button it stays until dismissed, and screen readers announce it straight away; a toast without a button closes after four seconds.

### Column picker

| Field           | Value                                       |
| --------------- | ------------------------------------------- |
| Component       | `NxsColumnPickerComponent`                  |
| Registered ID   | —                                           |
| With Satori     | Same component; theme only                  |
| Storybook story | `tables-column-picker--some-columns-hidden` |

![Column picker: without Satori on the left, with Satori on the right](column-picker-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The same panel, checkboxes and buttons in both; the theme sets the type, the colours and the control styles.

### Permissions panel

| Field           | Value                                  |
| --------------- | -------------------------------------- |
| Component       | `NxsPermissionsPanelComponent`         |
| Registered ID   | `nxs.components.permissionsPanel`      |
| With Satori     | Same component; theme only             |
| Storybook story | `panels-permissions-panel--manageable` |

![Permissions panel: without Satori on the left, with Satori on the right](permissions-panel-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The same panel in both. The library defines its ID and our app registers it; `provideNxsComponents()` does not, so a customer who wants it addressable by ID registers it themselves.

### Nuxeo Drive dialog

| Field           | Value                                 |
| --------------- | ------------------------------------- |
| Component       | `NxsDriveDialogComponent`             |
| Registered ID   | —                                     |
| With Satori     | Same component; theme only            |
| Storybook story | `dialogs-nuxeo-drive--no-drive-token` |

![Nuxeo Drive dialog: without Satori on the left, with Satori on the right](drive-dialog-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The same dialog content in both; the theme sets the type, the colours and the button styles.

### Favorite toggle

| Field           | Value                                 |
| --------------- | ------------------------------------- |
| Component       | `NxsFavoriteToggleComponent`          |
| Registered ID   | —                                     |
| With Satori     | Same component; theme only            |
| Storybook story | `actions-favorite-toggle--a-favorite` |

![Favorite toggle: without Satori on the left, with Satori on the right](favorite-toggle-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The same star button in both, for a document that is already a favorite. A favorite's star takes the theme's primary colour, blue under Material and purple under Satori; a document that is not a favorite shows an outlined grey star. Pressing it adds the document to the user's favorites or removes it, and the page that shows the star decides what message to give.

### Action menu

| Field           | Value                                           |
| --------------- | ----------------------------------------------- |
| Component       | `NxsActionMenuComponent`                        |
| Registered ID   | —                                               |
| With Satori     | Same component; theme only                      |
| Storybook story | `actions-action-menu--opened-from-the-keyboard` |

![Action menu: without Satori on the left, with Satori on the right](action-menu-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs, opened from the keyboard.')

The folder header's "More actions" button with its menu open, opened with Enter from the keyboard, so the first entry has focus: Share and Notify Me can be chosen, and Export is shown disabled. The same button and menu in both; the theme sets the type, the menu's surface and the highlight on the focused entry.

The page gives the menu its entries and runs the one chosen. An entry that is not allowed is shown disabled; one hidden by the configuration is not listed, and with none left, no button renders.

### User and group picker

| Field           | Value                                         |
| --------------- | --------------------------------------------- |
| Component       | `NxsUserGroupPickerComponent`                 |
| Registered ID   | —                                             |
| With Satori     | Same component; theme only                    |
| Storybook story | `pickers-user-and-group-picker--with-a-value` |

![User and group picker: without Satori on the left, with Satori on the right](user-group-picker-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The same outlined field in both, holding a group. It finds users and groups as the user types — from three characters, as in Web UI — and lists each with a person or group icon and, for a user, the email address. Satori has no picker of its own; the theme sets the field's outline, type and colours.

### Vocabulary select

| Field           | Value                                                 |
| --------------- | ----------------------------------------------------- |
| Component       | `NxsVocabularySelectComponent`                        |
| Registered ID   | —                                                     |
| With Satori     | Same component; theme only                            |
| Storybook story | `pickers-vocabulary-select--several-from-a-hierarchy` |

![Vocabulary select: without Satori on the left, with Satori on the right](vocabulary-select-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The same field in both, holding two countries from the Coverage vocabulary as chips reading `Europe/France` and `Africa/Kenya`, as Web UI writes a hierarchical entry. The theme sets the chips' shape and colours. Satori has no vocabulary field.

### Tag input

| Field           | Value                          |
| --------------- | ------------------------------ |
| Component       | `NxsTagInputComponent`         |
| Registered ID   | —                              |
| With Satori     | Same component; theme only     |
| Storybook story | `pickers-tag-input--with-tags` |

![Tag input: without Satori on the left, with Satori on the right](tag-input-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The same field in both, holding two tags as chips with remove buttons. It suggests the tags documents already have and adds new ones with Enter or a comma. This is an editable field; Satori's category tag, the `nxs.primitives.tag` above, only displays a label.

### Document reference input

| Field           | Value                                            |
| --------------- | ------------------------------------------------ |
| Component       | `NxsDocumentReferenceInputComponent`             |
| Registered ID   | —                                                |
| With Satori     | Same component; theme only                       |
| Storybook story | `pickers-document-reference-input--with-a-value` |

![Document reference input: without Satori on the left, with Satori on the right](document-reference-input-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The same field in both, holding a note, looked up from its uid. It searches the repository's full text from three characters, as Web UI's document suggestion does, and lists each result with its type icon, title and path. Satori has no equivalent.

### Date input

| Field           | Value                              |
| --------------- | ---------------------------------- |
| Component       | `NxsDateInputComponent`            |
| Registered ID   | —                                  |
| With Satori     | Same component; theme only         |
| Storybook story | `pickers-date-input--with-a-value` |

![Date input: without Satori on the left, with Satori on the right](date-input-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The same field and calendar button in both, holding 31 December. A typed date is read in the order the user's language writes dates, and the calendar is Angular Material's under either theme; Satori has no date field of its own.

### Pager

`pageSizeOptions` optionally adds the shared Material select and emits `pageSizeChange`.
`showEdges` shows First/Last navigation (Last requires a known total) and is on by default;
`[showEdges]="false"` leaves only Previous and Next. Browse, Collections, Trash and Search offer 25,
50 and 100 items per page with a default of 50, and the size is one setting (`PageSizeService`),
so a size chosen on one of them stays on the next; the Browse audit tab and document history keep
their own size options, and the administration pagers have no size select. The pager shows for any list that has items, even one page, with every
button disabled; `nxs-document-list` embeds it, and the seven places that used `mat-paginator`
(the Browse audit tab, document history and the administration pages) use it too.

`preserveFocus` optionally keeps disabled navigation buttons focusable using Material's
`disabledInteractive` behavior and `aria-disabled`; unavailable actions still emit nothing.
Search enables it so reaching the first or last page preserves keyboard focus. It does not
keep a hidden pager mounted or change the page-size select's disabled behavior. The default
remains `false`, preserving native disabled buttons for existing consumers.

| Field           | Value                            |
| --------------- | -------------------------------- |
| Component       | `NxsPagerComponent`              |
| Registered ID   | —                                |
| With Satori     | Same component; theme only       |
| Storybook story | `tables-pager--uncounted-folder` |

![Pager: without Satori on the left, with Satori on the right](pager-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The same range and Previous and Next buttons in both; the theme sets the type and the buttons' style. It shows "of N" only when Nuxeo counted the list. Nuxeo counts a folder's children only when they fit on one page, so a folder's second page reads "51–100"; it counts a collection's members on every page.

### Viewer controls

| Field           | Value                                   |
| --------------- | --------------------------------------- |
| Component       | `NxsViewerControlsComponent`            |
| Registered ID   | —                                       |
| With Satori     | Same component; theme only              |
| Storybook story | `media-viewer-controls--paged-document` |

![Viewer controls: without Satori on the left, with Satori on the right](viewer-controls-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The bar under the full-screen viewer: page thumbnails, Previous and Next page, the page number, zoom, rotate and full screen. The same component in both; the theme sets the type, the icon buttons and the surface. The icons are Satori's under either theme.

### Viewer pages

| Field           | Value                          |
| --------------- | ------------------------------ |
| Component       | `NxsViewerPagesComponent`      |
| Registered ID   | —                              |
| With Satori     | Same component; theme only     |
| Storybook story | `media-viewer-pages--document` |

![Viewer pages: without Satori on the left, with Satori on the right](viewer-pages-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The column of page thumbnails beside the document in the full-screen viewer, labelled "Pages". The same component in both; the theme sets the type, the surface and the selected pages' colour.

### Viewer

| Field           | Value                      |
| --------------- | -------------------------- |
| Component       | `NxsViewerComponent`       |
| Registered ID   | —                          |
| With Satori     | Same component; theme only |
| Storybook story | `media-viewer--document`   |

![Viewer: without Satori on the left, with Satori on the right](viewer-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The full-screen viewer that holds the title bar, the Pages column, the file, the Properties panel and the controls bar. The same component in both; the theme sets the surfaces, the canvas grey and the type.

### Viewer title bar

| Field           | Value                             |
| --------------- | --------------------------------- |
| Component       | `NxsViewerTitleBarComponent`      |
| Registered ID   | —                                 |
| With Satori     | Same component; theme only        |
| Storybook story | `media-viewer-title-bar--default` |

![Viewer title bar: without Satori on the left, with Satori on the right](viewer-title-bar-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The bar above the full-screen viewer: the file's location as text, Previous and Next file around its type icon and name, the viewer's actions and Close preview. The same component in both; the theme sets the type, the icon buttons and the surface. Its location is `nxs-breadcrumbs` and its actions `nxs-document-toolbar` in both, not the Satori adapter's breadcrumbs or action bar.

### Document list

| Field           | Value                                   |
| --------------- | --------------------------------------- |
| Component       | `NxsDocumentListComponent`              |
| Registered ID   | —                                       |
| With Satori     | Same component; theme only              |
| Storybook story | `tables-document-list--folder-contents` |

![Document list: without Satori on the left, with Satori on the right](document-list-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

A folder's first page: the same table, sort headers, checkboxes and pager in both. The theme sets the type, the colours and the header's surface. The type tag and the contributor's avatar in each row render whatever is registered under `nxs.primitives.tag` and `nxs.primitives.avatar`, so with Satori registered they are Satori's own tag and avatar, and without it the built-in ones.

What a page gets from the list beyond the table:

- **Icons and names.** A file's icon follows its extension (PDF, Word, Excel, PowerPoint, images, video,
  audio, archives and text); any other file shows a dashed "missing icon" titled "No Satori icon for
  this file type". Folders keep the type icon. A page decides which folder names are links with
  `folderOpens`; the Trash list shows a trashed folder's name as plain text.
- **Columns.** The page passes them. The standard lists use Name, Modified and Size; Browse and
  Trash start there and offer the other columns in the column picker.
- **Active row.** With `activeRow`, clicking a row with nothing checked marks it, moving focus carries
  the mark, and checking a row, clicking blank space or pressing Escape clears it. `activeRowChange`
  and `rowFocused` report it.
- **Selection.** With more than one page the header has a "Selection scope" menu: "Select this
  page" and, when the page supplies `selectAllItems`, "Select all items". Selection is kept across
  pages, and the list says what is selected ("N items selected on this page (Page X of Y).", "All N
  items selected across P pages.", "N items selected.") beside the list, or in the app's selection bar
  through `SelectionMessageService` when the page sets `showSelectionMessage` to `false`. A "Select all
  items" that fails, or finds more items than it will read, says so in a toast and changes nothing.
- **Skip link.** "Skip to pagination" comes first and moves focus to the pager.

The list itself has no Satori counterpart today; Satori's row-state layer, when it arrives, is meant to sit on this same Material table.

### Document tree

| Field           | Value                                       |
| --------------- | ------------------------------------------- |
| Component       | `NxsDocumentTreeComponent`                  |
| Registered ID   | —                                           |
| With Satori     | Same component; theme only                  |
| Storybook story | `navigation-document-tree--inside-a-domain` |

![Document tree: without Satori on the left, with Satori on the right](document-tree-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

A domain's branch expanded down to the folder on screen, which is highlighted as the current one. The same rows, arrows and highlight in both; the theme sets the type and the highlight's colour. A folder that holds no folder has no arrow, as in Nuxeo Web UI.

### Rename dialog

| Field           | Value                      |
| --------------- | -------------------------- |
| Component       | `NxsRenameDialogComponent` |
| Registered ID   | —                          |
| With Satori     | Same component; theme only |
| Storybook story | `dialogs-rename--renaming` |

![Rename dialog: without Satori on the left, with Satori on the right](rename-dialog-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The same dialog, title field and buttons in both; the theme sets the type, the field's outline and the buttons' style. It changes the document's title, and stays open with the reason when the server refuses.

### Folder picker

| Field           | Value                                      |
| --------------- | ------------------------------------------ |
| Component       | `NxsFolderPickerDialogComponent`           |
| Registered ID   | —                                          |
| With Satori     | Same component; theme only                 |
| Storybook story | `dialogs-folder-picker--choosing-a-folder` |

![Folder picker: without Satori on the left, with Satori on the right](folder-picker-dialog-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The same location trail, folder list and buttons in both; the theme sets the type, the colours and the buttons' style. It only chooses a folder; the page that opened it copies or moves.

### Dropzone

| Field           | Value                                                                                                                |
| --------------- | -------------------------------------------------------------------------------------------------------------------- |
| Component       | `NxsDropzoneComponent`                                                                                               |
| Registered ID   | `nxs.primitives.upload`                                                                                              |
| With Satori     | Satori's own component: `NxsSatoriUploadComponent` renders `<sat-upload-field>`                                      |
| Storybook story | `primitives-by-registered-id--material-registration`; with Satori `primitives-by-registered-id--satori-registration` |

![Dropzone: without Satori on the left, with Satori on the right](dropzone-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same inputs.')

The same label, chooser text and icon in both, from the same inputs. The built-in component draws a dashed area with a separate button; Satori's upload field is one control — a label above, and an area that both opens the chooser and takes the drop — so the two differ in shape because the components do.

Satori ships two upload components, and the field is the one wrapped. Its sibling `sat-upload-area` overlays whatever it wraps while a file is dragged anywhere over the window, but the overlay reads "Drop files here." as a literal in its own template, with no key in Satori's catalogue — so on this component, whose every other string the caller translates, it would have shown English to every other locale. The field's own text is translated, and the wrapper replaces it with the caller's `buttonLabel` anyway.

One thing Satori adds that the built-in component does not: a polite live region naming what was uploaded. It is kept rather than switched off.

### Upload queue

| Field           | Value                            |
| --------------- | -------------------------------- |
| Component       | `NxsUploadQueueComponent`        |
| Registered ID   | —                                |
| With Satori     | Same component; theme only       |
| Storybook story | `upload-upload-queue--uploading` |

![Upload queue: without Satori on the left, with Satori on the right](upload-queue-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

An upload in progress: one file uploaded, one on its way with its own progress bar, one waiting. The same list in both; the theme sets the type, the icons' colours and the progress bar's colour.

### Search filters

The horizontal layout uses CDK connected overlays with focus trapping, Escape/Close focus
restoration, outside dismissal, and viewport-bounded positioning. Its In panel stages the
existing Files-only filter until Apply; Reset in that panel resets the draft. Date retains
the existing range keys and multi-selection. People, Tags and Collections show lookup
choices inside the panel, avoiding a second overlay. Coverage keeps geographic semantics.
Department, app-area Location and new search scopes are deliberately excluded.

The search workspace uses `layout="horizontal"` to present the existing metadata and date
criteria as compact disclosure menus above the results. This layout omits the component's full-text
field and footer because Keywords is provided by the expandable app header, and Save Search and Reset
are provided by the workspace. Horizontal menus group Nature and Size under Properties, Authors under
People and Subjects under Categories; Coverage retains its geographic label. Opening another menu, pressing Escape,
or clicking outside dismisses the active menu. The default
`vertical` layout remains available for drawers and existing consumers; both layouts edit the same
filter model and use the same lookup services.

| Field           | Value                                 |
| --------------- | ------------------------------------- |
| Component       | `NxsSearchFiltersComponent`           |
| Registered ID   | —                                     |
| With Satori     | Same component; theme only            |
| Storybook story | `search-search-filters--with-choices` |

![Search filters: without Satori on the left, with Satori on the right](search-filters-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The search filters with a full-text term, a date range, an author and a nature chosen: the same boxes, collapsible groups and checkboxes in both, each choice with the count the server gave it. The theme sets the type, the colours of the checkboxes and the buttons, and the focus rings.

### Saved search select

`labelKey` customizes the translated label; `defaultLabel` adds an explicit empty-ID
choice. Search uses these for Filter set / Default while retaining saved-search lookup,
keyboard navigation and loading/error handling from the shared component.
Its opt-in `nxs-saved-search-select--compact` host class gives the Search workspace a
36px input, 6px label gap and solid dropdown indicator; existing drawer consumers retain
the default presentation. The host sets the field width.

| Field           | Value                                  |
| --------------- | -------------------------------------- |
| Component       | `NxsSavedSearchSelectComponent`        |
| Registered ID   | —                                      |
| With Satori     | Same component; theme only             |
| Storybook story | `search-saved-search-select--one-open` |

![Saved search select: without Satori on the left, with Satori on the right](saved-search-select-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The box listing the user's saved searches, with one open: the same labelled box and list in both; the theme sets the type and the colours.

### Saved search actions

| Field           | Value                                               |
| --------------- | --------------------------------------------------- |
| Component       | `NxsSavedSearchActionsComponent`                    |
| Registered ID   | —                                                   |
| With Satori     | Same component; theme only                          |
| Storybook story | `search-saved-search-actions--changed-saved-search` |

![Saved search actions: without Satori on the left, with Satori on the right](saved-search-actions-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

Save as, Save and the menu button for a saved search the user owns, with its filters changed. The same buttons in both; the theme sets their shape and colours. On a search shared read-only only Save as is offered, in both.

### Document toolbar

| Field           | Value                                                                                                                |
| --------------- | -------------------------------------------------------------------------------------------------------------------- |
| Component       | `NxsDocumentToolbarComponent`                                                                                        |
| Registered ID   | `nxs.primitives.actionBar`                                                                                           |
| With Satori     | Satori's own component: `NxsSatoriActionBarComponent` renders `<button satActionBarButton>`                          |
| Storybook story | `primitives-by-registered-id--material-registration`; with Satori `primitives-by-registered-id--satori-registration` |

![Document toolbar: without Satori on the left, with Satori on the right](document-toolbar-side-by-side.png 'Left: without Satori (built-in component, Material theme). Right: with Satori. Same inputs.')

The action row of a File someone else has locked: Edit, Add to collection, the padlock — disabled, because this reader cannot unlock it — and Delete as icon buttons, and a "More actions" button for Publish document and Export. Without Satori they are Material icon buttons; with Satori they are Satori's action-bar buttons — the buttons `sat-action-group` is made of — with Satori's rounded hover layer and focus ring.

Both keep what the page relies on: an entry marked `overflow` is always in the menu, a disabled entry stays focusable so its tooltip — who holds the lock — can be read from the keyboard, an enabled padlock on a locked document is drawn in its "on" colour, and every control carries `data-action-id`. That is why the Satori version lays its buttons out itself rather than in `sat-action-group`, which disables an entry so it cannot take focus, moves entries into its menu by width alone, and renders neither the "on" colour nor `data-action-id`. So neither version moves an inline entry into the menu when space runs out. The page gives the toolbar its entries and runs the one chosen; with nothing to overflow, no "More actions" button renders.

Both also draw what the page header needs: a divider wherever two neighbouring entries' groups differ, in the row and in the menu; a toggle such as Show details announced as pressed and drawn in the selected tonal colours, and in the menu as a checkbox item with a check mark; an icon turned on its side; Delete permanently's label in the error colour; and, given the target's name, each inline button named after it, `Copy link “Product imagery”`. Both show a 2px primary focus ring on every control: with Satori it is Satori's own, a border inside its button; without, a ring outside the button, or Material's own where the theme turns on strong focus indicators. Both leave 4 pixels between buttons and 8 either side of a divider; Satori's buttons are 48 by 40 pixels with 12-pixel corners, the built-in ones 40-pixel circles. The page header's action sets — the active row, one or several checked rows, and the Trash — have their own stories in both Storybooks, under "Documents/Document toolbar" and "Documents/Satori action bar".

### Tabs

| Field           | Value                                                                                                                |
| --------------- | -------------------------------------------------------------------------------------------------------------------- |
| Component       | `NxsTabsComponent`                                                                                                   |
| Registered ID   | `nxs.primitives.tabs`                                                                                                |
| With Satori     | Satori's own component: `NxsSatoriTabsComponent` renders `<sat-navigation-tabs>`                                     |
| Storybook story | `primitives-by-registered-id--material-registration`; with Satori `primitives-by-registered-id--satori-registration` |

![Tabs: without Satori on the left, with Satori on the right](tabs-side-by-side.png 'Left: without Satori (built-in component, Material theme). Right: with Satori. Same inputs.')

A document's View, Permissions and History tabs and a "Claims" tab a manifest adds, with View selected and its body under the strip. Without Satori, Material's tab group underlines the selected tab; with Satori, Satori's navigation tabs draw it on a tinted background with a short bar beneath.

Satori's tabs are a strip of links and show no panel, so the Satori version renders the selected tab's body under the strip itself, as the panel its tab names, and adds what Satori's strip leaves out: Enter and Space select the focused tab, and the selected tab is the strip's tab stop. On both, the arrow keys move between tabs and Home and End go to the first and last, and a body once shown is kept while another tab is selected, so an unsaved edit survives a look at another tab. When the tabs do not fit, Material's strip scrolls and Satori's wraps onto a second row. The `--nxs-tabs-*` tokens style Material's strip only.

The page gives the tabs their list and one template every body renders from, so a tab a manifest adds renders like a packaged one.

### Details panel

| Field           | Value                                       |
| --------------- | ------------------------------------------- |
| Component       | `NxsDetailsPanelComponent`                  |
| Registered ID   | —                                           |
| With Satori     | Same component; theme only                  |
| Storybook story | `documents-details-panel--document-details` |

![Details panel: without Satori on the left, with Satori on the right](details-panel-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

A document page's side panel for "Quarterly report.pdf": the header with its close button, the Properties, Comments and Activity views with Properties selected, and the view's content. The same panel in both; the theme sets the type, the divider and the selection underline.

The page decides which views exist — no Comments view on a document that cannot be commented on — and projects what each one shows.

### Properties panel

| Field           | Value                                         |
| --------------- | --------------------------------------------- |
| Component       | `NxsPropertiesPanelComponent`                 |
| Registered ID   | —                                             |
| With Satori     | Same component; theme only                    |
| Storybook story | `documents-properties-panel--file-properties` |

![Properties panel: without Satori on the left, with Satori on the right](properties-panel-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

A File's properties: its state, version, publications, dates, creator and contributors, then title, file name, tags, description, nature, coverage and subjects, and the collection it is in. The same rows in both; the theme sets the type, the label colour and the chips.

Every value is a label or a name: a directory entry or a user that arrives as an object never shows as `[object Object]`. Tags show only on a document that can be tagged.

### Metadata editor

| Field           | Value                                      |
| --------------- | ------------------------------------------ |
| Component       | `NxsMetadataEditorComponent`               |
| Registered ID   | —                                          |
| With Satori     | Same component; theme only                 |
| Storybook story | `documents-metadata-editor--customer-type` |

![Metadata editor: without Satori on the left, with Satori on the right](metadata-editor-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

Editing a customer "Policy" type: the Dublin Core fields, then its section with a policy number, a premium, a checkbox, product codes, a holder, contacts and a signed copy shown read-only. The same controls in both; the theme sets the type, the outlines and the chips.

It checks the schema's rules as the user types and on Save, names the field in every message, and sends only what changed.

### Comments

| Field           | Value                        |
| --------------- | ---------------------------- |
| Component       | `NxsCommentsComponent`       |
| Registered ID   | —                            |
| With Satori     | Same component; theme only   |
| Storybook story | `documents-comments--thread` |

![Comments: without Satori on the left, with Satori on the right](comments-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

A document's comment thread signed in as one of its authors: three comments, the first with its two replies folded behind "2 replies", the last cut short behind "Show all", Edit and Delete on the user's own comment only, and the comment box. The same thread in both; the theme sets the type, the avatars, the outline of the box and the link colour.

It follows Web UI's thread: the newest page first, replies only on top-level comments, Edit and Delete for the author and administrators, a confirmation before deleting, Ctrl+Enter to submit.

### Tag editor

| Field           | Value                            |
| --------------- | -------------------------------- |
| Component       | `NxsTagEditorComponent`          |
| Registered ID   | —                                |
| With Satori     | Same component; theme only       |
| Storybook story | `documents-tag-editor--editable` |

![Tag editor: without Satori on the left, with Satori on the right](tag-editor-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

A document's two tags as chips, each with a remove button, and the box that adds one. The same field in both; the theme sets the chip colour, the outline of the box and the type.

It follows Web UI's tag field on the document page: existing tags suggested as you type, the typed text offered as a new tag, each change saved at once, and read-only without Write or on a version or proxy.

### Delete permission dialog

| Field           | Value                                       |
| --------------- | ------------------------------------------- |
| Component       | `NxsDeletePermissionDialogComponent`        |
| Registered ID   | —                                           |
| With Satori     | Same component; theme only                  |
| Storybook story | `dialogs-delete-permission--external-share` |

![Delete permission dialog: without Satori on the left, with Satori on the right](delete-permission-dialog-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The confirmation before an external user's share is deleted: the person's email, the right, the date it ends and who granted it, with Cancel and Delete. The same dialog in both; the theme sets the type, the table's lines and the button styles.

It deletes that one entry, as Web UI does, so the same person's other entries on the document stay.

### Share with external user dialog

| Field           | Value                                       |
| --------------- | ------------------------------------------- |
| Component       | `NxsShareExternalDialogComponent`           |
| Registered ID   | —                                           |
| With Satori     | Same component; theme only                  |
| Storybook story | `dialogs-share-with-external-user--default` |

![Share with external user dialog: without Satori on the left, with Satori on the right](share-external-dialog-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The empty form for sharing a document by email: the email, the right, the start and end dates, the message, and Cancel, Create and add another, and Create. The same form in both; the theme sets the type, the outlines and the button styles.

It follows Web UI's external-user popup: the end date is required, the person is always emailed, and the rights offered are the ones the document type makes visible.

### Update permission dialog

| Field           | Value                                       |
| --------------- | ------------------------------------------- |
| Component       | `NxsUpdatePermissionDialogComponent`        |
| Registered ID   | —                                           |
| With Satori     | Same component; theme only                  |
| Storybook story | `dialogs-update-permission--external-share` |

![Update permission dialog: without Satori on the left, with Satori on the right](update-permission-dialog-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

Changing an external user's share: whose it is, the right, the dates with the end required, and the message the person is sent. The same form in both; the theme sets the type, the outlines and the button styles.

It replaces the entry in one call, as Web UI does, and writes back a date the user did not change exactly as Nuxeo holds it.

### Manage versions

| Field           | Value                                    |
| --------------- | ---------------------------------------- |
| Component       | `NxsManageVersionsComponent`             |
| Registered ID   | —                                        |
| With Satori     | Same component; theme only               |
| Storybook story | `documents-manage-versions--checked-out` |

![Manage versions: without Satori on the left, with Satori on the right](manage-versions-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

A document checked out at 1.2+ with its list open: Create Version above the versions, newest first, each with when and by whom it was last changed. The same list in both; the theme sets the type, the menu's surface and the highlight on the focused entry.

It follows Web UI's version control: choosing a version opens it rather than restoring it, Create Version only while there are changes to version and only with `WriteVersion`, and "Unversioned" where the user may not version.

### Create version dialog

| Field           | Value                                  |
| --------------- | -------------------------------------- |
| Component       | `NxsCreateVersionDialogComponent`      |
| Registered ID   | —                                      |
| With Satori     | Same component; theme only             |
| Storybook story | `dialogs-create-version--major-chosen` |

![Create version dialog: without Satori on the left, with Satori on the right](create-version-dialog-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

Creating a version of a contract at 1.2: Minor (1.3) and Major (2.0), with Major chosen. The same dialog in both; the theme sets the type, the radio buttons and the button styles.

It follows Web UI's dialog: the number each choice gives, Major first, and a toast naming the version created.

### Document history

| Field           | Value                                 |
| --------------- | ------------------------------------- |
| Component       | `NxsDocumentHistoryComponent`         |
| Registered ID   | —                                     |
| With Satori     | Same component; theme only            |
| Storybook story | `documents-document-history--history` |

![Document history: without Satori on the left, with Satori on the right](document-history-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

A document's history filtered to one user: the filters, then the table of actions with their dates and times, users, categories, comments and states, a page at a time. The same table in both; the theme sets the type, the outlines of the fields and the avatars.

It follows Web UI's audit search: every filter and the sort go to the server, so they reach every entry and not only the page on screen.

### Card

| Field           | Value                                                                                                                |
| --------------- | -------------------------------------------------------------------------------------------------------------------- |
| Component       | `NxsCardComponent`                                                                                                   |
| Registered ID   | `nxs.primitives.card`                                                                                                |
| With Satori     | Satori's own component: `NxsSatoriCardComponent` renders `<sat-interactive-card>`                                    |
| Storybook story | `primitives-by-registered-id--material-registration`; with Satori `primitives-by-registered-id--satori-registration` |

![Card: without Satori on the left, with Satori on the right](card-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same inputs.')

One document in a folder's card view, rendered by `nxs.primitives.card` as browse and search render each card: the same title, type, thumbnail frame and selection checkbox in both, from the same inputs. The layouts differ because the components do — Satori's card stacks its title above its content, where the built-in card frames the thumbnail on top and puts the text under it, with the checkbox over the corner.

What a click does is the same in both: the heading opens the item, so does a click anywhere on the card that is not on another control, and the checkbox and any button passed for the corner or the footer do not. A provider that registers its own card under the ID replaces every card in browse's, search's and the trash's card views. The page passes the card its open and selection handlers and the templates for its thumbnail and actions, so a replacement gets them too.

### Users and groups page

| Field           | Value                                 |
| --------------- | ------------------------------------- |
| Component       | `NxsAdminUsersGroupsPageComponent`    |
| Registered ID   | `nxs.components.adminUsersGroupsPage` |
| With Satori     | Same component; theme only            |
| Storybook story | `pages-users-and-groups--populated`   |

![Users and groups page: without Satori on the left, with Satori on the right](admin-users-groups-page-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The administration screen for accounts, rendered by `nxs.components.adminUsersGroupsPage` in the administration route: one search across users and groups, the recently created accounts, and the create, edit and delete actions for each kind. Both sides show the same search form, tables, pagers and status line. The theme sets the type, the table chrome and the button styles.

The page does not navigate itself. Choosing a user or group calls its callback with the name, and the host routes to the details page. Each action reports on a status line that stays on screen until the next action, so a refusal is still visible after its dialog closes.

### User details page

| Field           | Value                                 |
| --------------- | ------------------------------------- |
| Component       | `NxsAdminUserDetailsPageComponent`    |
| Registered ID   | `nxs.components.adminUserDetailsPage` |
| With Satori     | Same component; theme only            |
| Storybook story | `pages-user-details--profile`         |

![User details page: without Satori on the left, with Satori on the right](admin-user-details-page-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

One account on one page, rendered by `nxs.components.adminUserDetailsPage`: its profile, the groups it belongs to, and the permissions it holds directly and through each group. Both sides show the same sections and tables. The theme sets the type and the table and button styles.

Each permission table pages on its own. Deleting the account asks first, and the page calls `deleted` so the host can return to the list.

### Group details page

| Field           | Value                                  |
| --------------- | -------------------------------------- |
| Component       | `NxsAdminGroupDetailsPageComponent`    |
| Registered ID   | `nxs.components.adminGroupDetailsPage` |
| With Satori     | Same component; theme only             |
| Storybook story | `pages-group-details--profile`         |

![Group details page: without Satori on the left, with Satori on the right](admin-group-details-page-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

One group on one page, rendered by `nxs.components.adminGroupDetailsPage`: its label, its members, the groups nested in it, and the permissions it holds. Both sides show the same sections and tables. The theme sets the type and the table and button styles.

Each member and nested group has its own remove action, named with the member it removes. Deleting the group asks first, and the page calls `deleted` so the host can return to the list.

### Change password dialog

| Field           | Value                               |
| --------------- | ----------------------------------- |
| Component       | `NxsChangePasswordDialogComponent`  |
| Registered ID   | —                                   |
| With Satori     | Same component; theme only          |
| Storybook story | `dialogs-change-password--matching` |

![Change password dialog: without Satori on the left, with Satori on the right](change-password-dialog-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The dialog an administrator opens from a user's details page to set that user's password. The same two fields, labels and Set password button in both. The theme sets the type, the field outlines and the button style.

It saves nothing itself: it closes with the new password and the caller sends it to the server, which decides whether the administrator may make the change.

### Confirm dialog

| Field           | Value                       |
| --------------- | --------------------------- |
| Component       | `NxsConfirmDialogComponent` |
| Registered ID   | —                           |
| With Satori     | Same component; theme only  |
| Storybook story | `dialogs-confirm--asking`   |

![Confirm dialog: without Satori on the left, with Satori on the right](confirm-dialog-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The generic confirmation for an action that cannot be undone, such as deleting a user or a group. The same title, message and Cancel and confirm buttons in both. The theme sets the type and the button styles.

The caller passes the words, already translated, and acts on `afterClosed()`; the dialog never calls a service itself. Cancel is the first button, so focus does not land on the destructive action by default.

### User form dialog

| Field           | Value                         |
| --------------- | ----------------------------- |
| Component       | `NxsUserFormDialogComponent`  |
| Registered ID   | —                             |
| With Satori     | Same component; theme only    |
| Storybook story | `dialogs-user-form--creating` |

![User form dialog: without Satori on the left, with Satori on the right](user-form-dialog-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The form an administrator uses to create a user or edit one. The same fields, group chips and buttons in both. The theme sets the type, the field outlines, the chip and button styles, and the colour of the refusal message.

In create mode the dialog writes the account itself, and a refusal (the username is taken, the server needs a password, or a generic failure) keeps it open and names the reason. In edit mode it closes with the values and the caller saves them.

### Group form dialog

| Field           | Value                          |
| --------------- | ------------------------------ |
| Component       | `NxsGroupFormDialogComponent`  |
| Registered ID   | —                              |
| With Satori     | Same component; theme only     |
| Storybook story | `dialogs-group-form--creating` |

![Group form dialog: without Satori on the left, with Satori on the right](group-form-dialog-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The form an administrator uses to create a group or edit one, and to set its members. The same fields, member chips and buttons in both. The theme sets the type, the field outlines and the chip and button styles.

The dialog saves nothing itself: it closes with the values and the caller creates or updates the group. The group name is fixed once the group exists; the label and members can change.

### Publish dialog

| Field           | Value                               |
| --------------- | ----------------------------------- |
| Component       | `NxsPublishDialogComponent`         |
| Registered ID   | `nxs.components.publishDialog`      |
| With Satori     | Same component; theme only          |
| Storybook story | `dialogs-publish--choose-a-section` |

![Publish dialog: without Satori on the left, with Satori on the right](publish-dialog-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

Publishing a supplier contract at 1.2: the sections as a tree, Contracts chosen, and the version to publish. The same dialog in both; the theme sets the type, the fields and the button styles.

The library defines its ID and our app registers it; `provideNxsComponents()` does not. Both publish actions open whatever the ID resolves to.

### Task detail

| Field           | Value                            |
| --------------- | -------------------------------- |
| Component       | `NxsTaskDetailComponent`         |
| Registered ID   | `nxs.components.taskDetail`      |
| With Satori     | Same component; theme only       |
| Storybook story | `components-task-detail--review` |

![Task detail: without Satori on the left, with Satori on the right](task-detail-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

One workflow task and what the user can do with it: its actions, abandon, delegate, reassign and the workflow graph. The same panel in both; the theme sets the type, the colours and the buttons.

### Trash list

| Field           | Value                            |
| --------------- | -------------------------------- |
| Component       | `NxsTrashListComponent`          |
| Registered ID   | `nxs.components.trashList`       |
| With Satori     | Same component; theme only       |
| Storybook story | `components-trash-list--default` |

![Trash list: without Satori on the left, with Satori on the right](trash-list-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The trash at `/trash`, as a table with a row menu for Restore and Delete permanently. The same component in both: the theme sets the type, the colours and the shape of the controls. Its cards and type tags render the `nxs.primitives.card` and `nxs.primitives.tag` registrations, which are Satori's own components where `components-satori` is provided.

### Storyboard

| Field           | Value                                |
| --------------- | ------------------------------------ |
| Component       | `NxsStoryboardComponent`             |
| Registered ID   | `nxs.components.storyboard`          |
| With Satori     | Same component; theme only           |
| Storybook story | `media-storyboard--video-storyboard` |

![Storyboard: without Satori on the left, with Satori on the right](storyboard-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The strip of frames under a video that seeks it, one button per frame with its timecode. The same component in both: the theme sets the type and the focus ring, and the strip takes the inverse surface either way, because it sits under a video. A frame whose thumbnail has not arrived shows a placeholder rather than a broken image, in both.

### Asset grid

| Field           | Value                               |
| --------------- | ----------------------------------- |
| Component       | `NxsAssetGridComponent`             |
| Registered ID   | `nxs.components.assetGrid`          |
| With Satori     | Same component; theme only          |
| Storybook story | `tables-asset-grid--search-results` |

![Asset grid: without Satori on the left, with Satori on the right](asset-grid-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The grid view of the asset search screen: a thumbnail, the document's name and its type as a pill, with a checkbox that appears on hover, on focus and while selected. The same component in both: the theme sets the type, the card's shape and the checkbox's style.

### Asset facets drawer

| Field           | Value                                       |
| --------------- | ------------------------------------------- |
| Component       | `NxsAssetFacetsDrawerComponent`             |
| Registered ID   | `nxs.components.assetFacetsDrawer`          |
| With Satori     | Same component; theme only                  |
| Storybook story | `search-asset-facets-drawer--asset-filters` |

![Asset facets drawer: without Satori on the left, with Satori on the right](asset-facets-drawer-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The faceted filter panel inside the assets drawer: a full-text box, a collapsible group per facet with its result counts, and a footer that resets, saves the search or runs it. The same component in both; the theme sets the type, the switch and the buttons.

### Profile flyout

| Field           | Value                          |
| --------------- | ------------------------------ |
| Component       | `NxsProfileFlyoutComponent`    |
| Registered ID   | `nxs.components.profileFlyout` |
| With Satori     | Same component; theme only     |
| Storybook story | `shell-profile-flyout--open`   |

![Profile flyout: without Satori on the left, with Satori on the right](profile-flyout-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The account button at the end of the header with its flyout open: the person's avatar, name, title, department, email with a copy button, time zone and location, the Dark theme switch and the account menu. The same flyout in both; the theme sets the type, the colours of the band, the avatar and the switch, and the highlight on the focused entry.

The page gives it the person's details and handles what it reports: the theme choice, and a menu entry such as Settings or Sign out. An entry the page lists as not available shows a message in the flyout instead. A page that wants a shorter flyout lists the rows to leave out in `hiddenItems`, by ID: `title`, `department`, `company`, `email`, `copy-email`, `time-zone`, `location`, `dark-theme` or any menu entry.

### Donut chart

| Field           | Value                                    |
| --------------- | ---------------------------------------- |
| Component       | `NxsDonutChartComponent`                 |
| Registered ID   | —                                        |
| With Satori     | Same component; theme only               |
| Storybook story | `components-charts-donut-chart--default` |

![Donut chart: without Satori on the left, with Satori on the right](donut-chart-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The same ring, legend and tooltip in both. The slices wear `--nxs-chart-*`, which read Satori's `--sat-sys-cat-*-icon` roles when a theme emits them and the design guide's values otherwise, so the colours match; the theme sets the type and the tooltip.

### Bar chart

| Field           | Value                                  |
| --------------- | -------------------------------------- |
| Component       | `NxsBarChartComponent`                 |
| Registered ID   | —                                      |
| With Satori     | Same component; theme only             |
| Storybook story | `components-charts-bar-chart--default` |

![Bar chart: without Satori on the left, with Satori on the right](bar-chart-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The same bars, values and tooltip in both. The bars wear `--nxs-chart-*`, so their colour is the same; the theme sets the type and the tooltip.

### Line chart

| Field           | Value                                   |
| --------------- | --------------------------------------- |
| Component       | `NxsLineChartComponent`                 |
| Registered ID   | —                                       |
| With Satori     | Same component; theme only              |
| Storybook story | `components-charts-line-chart--default` |

![Line chart: without Satori on the left, with Satori on the right](line-chart-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The same lines, axis, legend and tooltip in both. The lines wear `--nxs-chart-*`, so their colours are the same; the theme sets the type and the tooltip.

### Widget card

| Field           | Value                           |
| --------------- | ------------------------------- |
| Component       | `NxsWidgetCardComponent`        |
| Registered ID   | —                               |
| With Satori     | Same component; theme only      |
| Storybook story | `primitives-widget-card--ready` |

![Widget card: without Satori on the left, with Satori on the right](widget-card-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The same white card in both, with a ranked list in its body. Its loading spinner and its error banner are the library's own spinner and banner, so they follow the theme the same way.

### Ranked list

| Field           | Value                         |
| --------------- | ----------------------------- |
| Component       | `NxsRankedListComponent`      |
| Registered ID   | —                             |
| With Satori     | Same component; theme only    |
| Storybook story | `tables-ranked-list--default` |

![Ranked list: without Satori on the left, with Satori on the right](ranked-list-side-by-side.png 'Left: without Satori (Material theme). Right: with Satori (Satori theme). Same component, same inputs.')

The same table in both. Only the font and the link and line colours follow the theme.

<!-- satori:comparison:components -->

## Full screenshots

Storybook's "Primitives/By registered ID" story renders all eleven registered IDs that have a Satori variant — avatar, breadcrumbs, tag, status tag, rich tooltip, error state, tabs, action bar, card, empty state and upload — with one template and the same inputs.

![The eleven primitives without Satori](without-satori-full.png 'Without Satori (built-in components, Material theme).')

![The eleven primitives with Satori](with-satori-full.png 'With Satori. Same inputs.')

![The eleven primitives: without Satori on the left, with Satori on the right](full-side-by-side.png 'Left: without Satori (built-in components, Material theme). Right: with Satori. Same inputs.')

## Detailed differences

Colours are given as background / text.

| Primitive        | Without Satori (built-in, Material theme)                                                                                                                                                                                         | With Satori (`sat-*`, Satori theme)                                                                                                                       |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Avatar**       | 36 px circle, no border, teal `#d2e6e9`/`#076768`                                                                                                                                                                                 | 36 px with 1 px white border, teal `#e1f7f7`/`#3d7879`, Noto Sans                                                                                         |
| **Tag**          | 20 px, 12 px text, padding 2/8, purple `#e9d7f0`/`#602072`, wraps a long label inside the tag                                                                                                                                     | 24 px, 14 px text, padding 2/6, white inset ring, `#f4f0fb`/`#5c59b6`, never truncates                                                                    |
| **Breadcrumbs**  | 20 px high, link `#005cbb`, grey 18 px Material chevron, browser default focus outline, collapses to "…" ("Show more breadcrumbs")                                                                                                | 28 px high, link `#5654ac`, 16 px Satori SVG chevron, rounded purple focus ring, collapses to "…" ("Show more breadcrumbs")                               |
| **Rich tooltip** | Hover or focus after 200 ms, and click/Enter/Space; panel under the button (radius 8, max 320 px, kept on screen), closes 1.5 s after the pointer leaves, instantly on Escape, Tab-away or outside click, grey highlight on focus | Hover or focus after 200 ms, floating 20 px below (radius 12, max 40% of viewport width), Escape instant, otherwise closes after 1.5 s, purple focus ring |

## What a customer without access also loses

The whole Satori theme (colours, Noto Sans, focus rings, form-field defaults, Satori's SVG icon set) and the app chrome (`sat-app-header`, `sat-platform-nav`, `sat-logo`). The base library has no replacement for these.

## How our own app uses this

The app registers both entry points, so anything rendered by an ID that has a Satori variant shows Satori. The screens resolve each avatar, category tag, status tag and breadcrumb trail of their own by ID, and document detail its tab strip and its header's action row — `docs/extension-reference.md` §6a lists where — so there the app shows Satori's, and a component registered later under the same ID, with `provideSatoriExtensions({ components })`, replaces it; no JSON manifest entry selects a component for these IDs. Browse's, search's and the trash's card views render each card by ID too, so there the app shows Satori's interactive card, and a component registered under its ID replaces it the same way. Library components nested in a screen, such as the comments, history and properties panel on document detail, still draw the built-in avatar and tag directly; a registration does not reach them until they render by ID.

Only things rendered by ID — these screens, and customer extensions — go through the choice.

## Known gaps

- Satori breadcrumbs hide everything at 110 px or less.
- Storybook's default theme names Roboto but doesn't load it, so the built-in screenshots render in Arial.
- The built-in Storybook registers no SVG icons — the icon set is Satori's, which a build without GitHub Packages cannot include — so anything drawn from that set is blank in the without-Satori screenshots. That covers the document toolbar's icon buttons and the empty state's illustration, which is why the left half of the Empty state image has text and a button but no picture: the component is passed `folder_open` and finds nothing registered under that name. In an application the host registers the icons, so both halves show it.

## Open questions

- Should our own screens move from `sat-*` to the registered IDs so customers can swap them?

## All components

The components in the library today:

<!-- satori:comparison:summary -->

| Component                       | Registered ID (if any)                                                                                                       | Differs with Satori?         |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| Avatar                          | `nxs.primitives.avatar`                                                                                                      | Yes — Satori's own component |
| Tag                             | `nxs.primitives.tag`                                                                                                         | Yes — Satori's own component |
| Status tag                      | `nxs.primitives.statusTag`                                                                                                   | Yes — Satori's own component |
| Breadcrumbs                     | `nxs.primitives.breadcrumbs`                                                                                                 | Yes — Satori's own component |
| Rich tooltip                    | `nxs.primitives.richTooltip`                                                                                                 | Yes — Satori's own component |
| Icon                            | —                                                                                                                            | Same component; theme only   |
| Document type icon              | —                                                                                                                            | Same component; theme only   |
| Thumbnail                       | —                                                                                                                            | Same component; theme only   |
| Folder header                   | —                                                                                                                            | Same component; theme only   |
| Domain hint                     | —                                                                                                                            | Same component; theme only   |
| Empty state                     | `nxs.primitives.emptyState`                                                                                                  | Yes — Satori's own component |
| Error state                     | `nxs.primitives.errorState`                                                                                                  | Yes — Satori's own component |
| Chip set                        | `nxs.primitives.chipSet`                                                                                                     | Same component; theme only   |
| Banner                          | `nxs.primitives.banner`                                                                                                      | Same component; theme only   |
| Spinner                         | —                                                                                                                            | Same component; theme only   |
| Toast                           | —                                                                                                                            | Same component; theme only   |
| Column picker                   | —                                                                                                                            | Same component; theme only   |
| Permissions panel               | `nxs.components.permissionsPanel` (the library defines the ID; our app registers it, `provideNxsComponents()` does not)      | Same component; theme only   |
| Nuxeo Drive dialog              | —                                                                                                                            | Same component; theme only   |
| Favorite toggle                 | —                                                                                                                            | Same component; theme only   |
| Action menu                     | —                                                                                                                            | Same component; theme only   |
| User and group picker           | —                                                                                                                            | Same component; theme only   |
| Vocabulary select               | —                                                                                                                            | Same component; theme only   |
| Tag input                       | —                                                                                                                            | Same component; theme only   |
| Document reference input        | —                                                                                                                            | Same component; theme only   |
| Date input                      | —                                                                                                                            | Same component; theme only   |
| Pager                           | —                                                                                                                            | Same component; theme only   |
| Viewer controls                 | —                                                                                                                            | Same component; theme only   |
| Viewer pages                    | —                                                                                                                            | Same component; theme only   |
| Viewer                          | —                                                                                                                            | Same component; theme only   |
| Viewer title bar                | —                                                                                                                            | Same component; theme only   |
| Document list                   | —                                                                                                                            | Same component; theme only   |
| Document tree                   | —                                                                                                                            | Same component; theme only   |
| Rename dialog                   | —                                                                                                                            | Same component; theme only   |
| Folder picker                   | —                                                                                                                            | Same component; theme only   |
| Dropzone                        | `nxs.primitives.upload`                                                                                                      | Yes — Satori's own component |
| Upload queue                    | —                                                                                                                            | Same component; theme only   |
| Search filters                  | —                                                                                                                            | Same component; theme only   |
| Saved search select             | —                                                                                                                            | Same component; theme only   |
| Saved search actions            | —                                                                                                                            | Same component; theme only   |
| Document toolbar                | `nxs.primitives.actionBar`                                                                                                   | Yes — Satori's own component |
| Tabs                            | `nxs.primitives.tabs`                                                                                                        | Yes — Satori's own component |
| Details panel                   | —                                                                                                                            | Same component; theme only   |
| Properties panel                | —                                                                                                                            | Same component; theme only   |
| Metadata editor                 | —                                                                                                                            | Same component; theme only   |
| Comments                        | —                                                                                                                            | Same component; theme only   |
| Tag editor                      | —                                                                                                                            | Same component; theme only   |
| Delete permission dialog        | —                                                                                                                            | Same component; theme only   |
| Share with external user dialog | —                                                                                                                            | Same component; theme only   |
| Update permission dialog        | —                                                                                                                            | Same component; theme only   |
| Manage versions                 | —                                                                                                                            | Same component; theme only   |
| Create version dialog           | —                                                                                                                            | Same component; theme only   |
| Document history                | —                                                                                                                            | Same component; theme only   |
| Card                            | `nxs.primitives.card`                                                                                                        | Yes — Satori's own component |
| Users and groups page           | `nxs.components.adminUsersGroupsPage` (the library defines the ID; our app registers it, `provideNxsComponents()` does not)  | Same component; theme only   |
| User details page               | `nxs.components.adminUserDetailsPage` (the library defines the ID; our app registers it, `provideNxsComponents()` does not)  | Same component; theme only   |
| Group details page              | `nxs.components.adminGroupDetailsPage` (the library defines the ID; our app registers it, `provideNxsComponents()` does not) | Same component; theme only   |
| Change password dialog          | —                                                                                                                            | Same component; theme only   |
| Confirm dialog                  | —                                                                                                                            | Same component; theme only   |
| User form dialog                | —                                                                                                                            | Same component; theme only   |
| Group form dialog               | —                                                                                                                            | Same component; theme only   |
| Publish dialog                  | `nxs.components.publishDialog` (the library defines the ID; our app registers it, `provideNxsComponents()` does not)         | Same component; theme only   |
| Task detail                     | `nxs.components.taskDetail`                                                                                                  | Same component; theme only   |
| Trash list                      | `nxs.components.trashList`                                                                                                   | Same component; theme only   |
| Storyboard                      | `nxs.components.storyboard`                                                                                                  | Same component; theme only   |
| Asset grid                      | `nxs.components.assetGrid`                                                                                                   | Same component; theme only   |
| Asset facets drawer             | `nxs.components.assetFacetsDrawer`                                                                                           | Same component; theme only   |
| Profile flyout                  | `nxs.components.profileFlyout`                                                                                               | Same component; theme only   |
| Donut chart                     | —                                                                                                                            | Same component; theme only   |
| Bar chart                       | —                                                                                                                            | Same component; theme only   |
| Line chart                      | —                                                                                                                            | Same component; theme only   |
| Widget card                     | —                                                                                                                            | Same component; theme only   |
| Ranked list                     | —                                                                                                                            | Same component; theme only   |

This table and the screenshots are kept current as components are added.

## About this page

Published from `docs/satori-components/with-and-without-satori.md` in the `nuxeo/Nuxeo-Satori-UI` repository, with screenshots captured from the component library's Storybook. Edit the Markdown there: publishing replaces this page.
