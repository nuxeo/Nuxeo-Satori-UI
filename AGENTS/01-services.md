# Services — All Public Methods

Most frontend data services live in `libs/shared/nuxeo-client/src/lib/services/` and are
imported from `@nuxeo/satori-platform/nuxeo-client`.

Knowledge Discovery uses the dedicated shared client in `libs/shared/kd-client/src/lib/`
and is imported from `@agentic-ui/shared/kd-client`. It calls Knowledge Discovery through
Nuxeo automation operations exposed by the Hyland Content Intelligence Connector (CIC) —
there is no separate backend in this repo.

Knowledge Enrichment uses the dedicated shared client in `libs/shared/ke-client/src/lib/`
and is imported from `@agentic-ui/shared/ke-client`. It posts multipart blob requests to
Nuxeo automation operations exposed by the same CIC bundle.

---

## DocumentDetailService (`document-detail.service.ts`)

Primary service for single-document operations.

```typescript
getFullDocument(uid: string): Observable<NuxeoDocument>
getDocumentPermissions(uid: string): Observable<NuxeoDocument>
fetchBlob(uid: string, options?: FetchBlobOptions): Observable<Blob>
  // GET @blob/file:content?clientReason=view (default) or download; fallback blobholder:0
fetchBlobByXpath(uid: string, xpath: string, options?: FetchBlobOptions): Observable<Blob>
fetchPdfRendition(uid: string): Observable<Blob>
fetchThumbnail(uid: string): Observable<Blob>
getAuditLog(uid: string, pageSize?: number, currentPageIndex?: number, query?: AuditLogQuery): Observable<AuditLogList>
  // query: principalName, eventIds, eventCategory, startDate, endDate (exclusive), sortBy, sortOrder — all server-side
getPublishedVersions(uid: string): Observable<NuxeoDocumentList>
getSectionTree(): Observable<NuxeoDocumentList>
unpublishDocument(proxyUid: string): Observable<unknown>
republishDocument(sourceUid: string, targetSectionId: string): Observable<NuxeoDocument>
lockDocument(uid: string): Observable<NuxeoDocument>
unlockDocument(uid: string): Observable<NuxeoDocument>
addToFavorites(uid: string): Observable<NuxeoDocument>
removeFromFavorites(uid: string): Observable<NuxeoDocument>
trashDocument(uid: string): Observable<NuxeoDocument>
trashDocuments(uids: string[]): Observable<NuxeoDocument[]>
restoreFromTrash(uid: string): Observable<NuxeoDocument>
permanentlyDelete(uid: string): Observable<void>
subscribe(uid: string, notifications?: string): Observable<NuxeoDocument>
unsubscribe(uid: string, notifications?: string): Observable<NuxeoDocument>
addToCollection(uid: string, collectionId: string): Observable<NuxeoDocument>
getCollections(): Observable<NuxeoDocumentList>
exportBlob(uid: string): Observable<Blob>
exportZip(uid: string, filename?: string): Observable<Blob>
bulkDownload(uids: string[], filename?: string): Observable<Blob>
exportXml(uid: string): Observable<Blob>
getRunnableWorkflows(uid: string): Observable<NuxeoWorkflowModel[]>
createCollection(title: string, description?: string): Observable<NuxeoDocument>
searchUsersGroups(searchTerm: string): Observable<UserGroupSuggestion[]>
addPermission(uid: string, params: { username?, email?, permission, notify?, comment?, begin?, end?, creator? }): Observable<NuxeoDocument>  // creator defaults to CURRENT_USERNAME
addPermissionWithNotification(uid, params): Observable<PermissionWithNotificationResult>  // add ACE then send notification separately
replacePermissionWithNotification(uid, params): Observable<PermissionWithNotificationResult>
addExternalPermissionWithNotification(uid, params): Observable<PermissionWithNotificationResult>  // saves with notify:false, then optional separate notification
addExternalPermission(uid: string, params: { email, permission, notify?, comment?, begin?, end?, creator? }): Observable<NuxeoDocument>  // delegates to addPermission; notify defaults false; creator defaults to CURRENT_USERNAME
replacePermission(uid: string, params: { id?, username?, email?, permission, notify?, comment?, begin?, end? }): Observable<NuxeoDocument>
removePermission(uid: string, params: { user, permission, acl? }): Observable<NuxeoDocument>  // removes EVERY ACE `user` holds in `acl` — Nuxeo ignores `permission`
removePermissionById(uid: string, aceId: string, acl = 'local'): Observable<NuxeoDocument>  // removes exactly one ACE by its Nuxeo id; an unknown id is a 200 no-op, so re-read to confirm
blockPermissionInheritance(uid: string): Observable<NuxeoDocument>
unblockPermissionInheritance(uid: string): Observable<NuxeoDocument>
sendNotificationEmailForPermission(uid: string, aceId: string): Observable<NuxeoDocument>
```

---

## BrowseService (`browse.service.ts`)

```typescript
getByPath(nuxeoPath: string): Observable<NuxeoDocument>  // enrichers acls, permissions, favorites, subscribedNotifications, breadcrumb — `breadcrumb` carries every ancestor's title, read with nuxeoBreadcrumbTitles()
getUserWorkspace(): Observable<NuxeoDocument>  // POST automation/User.GetUserWorkspace (Web UI)
getRepositoryRoot(): Observable<NuxeoDocument>  // falls back to NXQL when GET /path/ is denied
getNavTreeBootstrap(pageSize?: number): Observable<NavTreeBootstrap>  // root + top-level folders for all permission profiles
getBrowseFolderContents(nuxeoPath: string, pageSize?: number, page?: BrowsePageRequest, filters?: BrowseFolderFilters): Observable<BrowseFolderContents>  // browse page loader with restricted-user fallbacks; `page` ({ currentPageIndex?, sort?: { sortBy, sortOrder }[] }) is server paging and sort, honoured by every source — folders, Root, Domain, Favorites and Collection; below the root a failure is Nuxeo's own HttpErrorResponse, so map it with nxsErrorStatus(). `filters` (title, type, modified range, contributor) are applied by the **server**: an active filter runs `POST automation/Repository.Query` over `ecm:parentId` for a folder or Domain and `collectionMember:collectionIds` for a Collection or Favorites, so the rows, `totalSize` and `hasNextPage` all describe the whole container rather than one page, and `serverFiltered: true` says so. The repository root is the one container no query reproduces (`tree_children` lists only its Folderish children, and a user who cannot read it takes the bootstrap fallback): it answers `serverFiltered: false` and the caller narrows what it was handed
getBrowseFolderTypes(nuxeoPath: string, maxDocuments?: number): Observable<string[]>  // the distinct `ecm:primaryType`s a container holds, for the browse type dropdown, which cannot build its options from the rows any more: under an active type filter those rows are all of that one type. One bounded, header-free request (54 KB for 66 children against 151 KB with `properties: '*'` and the `permissions` enricher), cached per folder by the caller and asked for when the dropdown opens. `Repository.Query` takes `SELECT *` only — `SELECT DISTINCT ecm:primaryType` and a bare `SELECT ecm:primaryType` both answer 200 with **zero** rows rather than erroring, and `GROUP BY` fails the operation — so the types are collected from the documents. Do NOT reimplement any of this against `search/lang/NXQL/execute`, which is **OpenSearch-backed**: measured on a live instance it disagrees with `@children` in both directions — 91 documents against 66, 13 live children missing from the index and 38 trashed ones whose index entries still read `ecm:isTrashed = 0` — so a filter evaluated there both drops real documents and resurrects deleted ones, and `ILIKE` returns 0 rather than erroring, silently making title matching case-sensitive
getCollectionMembers(collectionUid: string, pageSize?: number, page?: BrowsePageRequest): Observable<NuxeoDocumentList>  // Favorites / Collection member listing, one page in the requested order; a sort key the provider cannot use is HTTP 400
getFolderContext(nuxeoPath: string): Observable<NuxeoDocument>  // includes @subtypes enricher
getCreatableSubtypes(nuxeoPath: string): Observable<string[]>  // parsed allowed child types
getChildren(nuxeoPath: string, pageSize?: number, currentPageIndex?: number): Observable<NuxeoDocumentList>
getTreeChildren(parentUid: string, pageSize?: number): Observable<NuxeoDocumentList>  // tree_children page provider, all pages
getNavTreeChildren(parent: NuxeoDocument, pageSize?: number, page?: BrowsePageRequest): Observable<NuxeoDocumentList>  // Root/workspaces: tree_children; Domain: @children, folders only, first page, total = folders kept; with `page`, Root answers that one page in that order (a listing), without it Root lists every page (a tree level). A domain listing goes through getBrowseFolderContents, which pages @children with files
getFolderIdsWithSubfolders(parentUids: readonly string[]): Observable<ReadonlySet<string> | null>  // one NXQL probe per tree level; null = incomplete, keep arrows
updateDocument(uid: string, properties: Record<string, unknown>, options?: { enrichPermissions?: boolean }): Observable<NuxeoDocument>
copyDocuments(uids: string[], targetUid: string): Observable<NuxeoDocument[]>  // Document.Copy automation
moveDocuments(uids: string[], targetUid: string): Observable<NuxeoDocument[]>  // Document.Move automation
getTrashedChildren(parentUid: string, pageSize?: number): Observable<NuxeoDocumentList>
hasChildCollections(collectionsFolderUid: string): Observable<boolean>  // NXQL pageSize=1 existence check
restoreDocument(uid: string): Observable<NuxeoDocument>
startCsvExport(parentUid: string): Observable<string>
pollAndDownloadCsv(executionId: string): Observable<Blob>
```

---

## BrowseContextService (`browse-context.service.ts`)

Tracks the Nuxeo path that drives the browse nav drawer tree (Nuxeo Web UI pattern). Updated
from browse navigation, document detail, and tree clicks.

```typescript
readonly contextPath: Signal<string>  // normalized repository path, default '/'
readonly treeRefreshTick: Signal<number>  // incremented when browse nav tree should reload
readonly contentRefreshTick: Signal<number>  // incremented when browse folder listing should reload
readonly clipboardPasteTick: Signal<number>  // incremented when clipboard copy/move completes

setFromRouterUrl(routerUrl: string): void
setFromDocument(doc: NuxeoDocument): void  // folderish → doc.path; leaf → parent folder
setFromNuxeoPath(nuxeoPath: string): void
requestTreeRefresh(): void  // invalidate/reload browse nav drawer tree (e.g. after domain creation)
requestContentRefresh(): void  // reload browse main view children (e.g. after domain creation)
notifyClipboardPasteComplete(event: ClipboardPasteEvent): void  // optimistic listing merge + reload
consumeClipboardPasteEvent(): ClipboardPasteEvent | null
resetContext(): void  // restore repository root path (e.g. on sign-out)
```

Path helpers: `libs/shared/nuxeo-client/src/lib/utils/browse-path.utils.ts`
(`parseBrowseNuxeoPathFromRouterUrl`, `cumulativeNuxeoPathPrefixes`, `topLevelNuxeoFolderPath`,
`nuxeoPathsEqualFlexible`, …).

---

## DocumentChanges (`document-changes.service.ts`)

Says across the application that an action changed or removed a document, once the server took it
(NXSAT-872). Browse's header handlers report rename, edit, move, lock, favourite, subscription
(`updated`) and trash (`removed`). A copy Browse makes reports nothing: Browse reads its own
listing again after it. A copy made in the full-screen viewer (`ViewerDocumentActions`) reports
the new document (`created`, with the copy's uid, not the source's: the source has not changed). The full-screen viewer reads the file again,
or steps past it; a list that may now hold the copy reads itself again. A customer handler for a
header action should report the same way. An event stream: nothing is
replayed. `inFlight` is state: Browse brackets a favourite, lock or subscription change with
`begin`/`end`, and the viewer disables those toggles meanwhile, as Browse refuses a second one.
`begin` is counted per document, so overlapping changes (Browse's and a customer's) each hold it
in flight until their own `end`. **Call `end` in the request's `finalize`**, so it runs on success,
error and cancellation alike; a missed `end` keeps the viewer's toggles disabled for good.

```typescript
readonly changes: Observable<DocumentChange>   // { uid, kind: 'updated' | 'removed' | 'created' }
updated(uid: string): void                     // it still exists, and something about it changed
removed(uid: string): void                     // moved to the trash or deleted
created(uid: string): void                     // a new document, a copy: the copy's uid
readonly inFlight: Signal<ReadonlySet<string>> // uids with a begin not yet matched by an end
begin(uid: string): void                       // counted: one end per begin
end(uid: string): void                         // in finalize()
```

---

## ClipboardTargetService (`clipboard-target.service.ts`)

Tracks the current browse folder used as the paste target for clipboard Copy/Move (Web UI `target-document`).

```typescript
readonly target: Signal<NuxeoDocument | null>
setTarget(doc: NuxeoDocument | null): void
clear(): void
```

---

## SearchAggregationService (`search-aggregation.service.ts`)

Shared state service for search. Holds aggregation results and saved search state as signals.

```typescript
readonly aggregations: Signal<SearchAggregations>
readonly items: Signal<SearchResultItem[]>
readonly drawerFilters: Signal<Record<string, string>>
readonly selectedSavedSearchId: Signal<string>
readonly selectedSavedSearchTitle: Signal<string>
readonly savedSearchVersion: Signal<number>
readonly keywordSyncVersion: Signal<number>

markSavedSearchDirty(): void
```

`SearchSession` in `libs/features/search` keeps the filters and the open saved search here, runs
the one search the page and the drawer show, and publishes its `items` and `aggregations` here; the
drawer's queue reads `items`. Search for results through the session, not by calling
`SearchService.search` beside it.

`keywordSyncVersion` changes on explicit reset/open actions so a keyword draft can be restored
even when the applied text is unchanged. Metadata-only updates do not replace the draft.

## SearchService (`search.service.ts`)

`default_search`, saved searches and the lookups the search filters use. See
`docs/api-integrations.md` §31 for the parameters and the server's behaviour.

Search result rows expose optional `description` from the existing `dc:description`
response property. It is plain text; no snippet request or additional schema is sent.

```typescript
search(params: SearchQueryParams): Observable<SearchResponse>
suggest(searchTerm: string, pageSize?: number): Observable<GlobalSearchSuggestion[]>
getUserCollections(): Observable<SearchCollectionOption[]>
getTagSuggestions(term: string): Observable<string[]>          // TagService.suggestTags; [] when blank or on failure
getSavedSearches(pageProvider?: string): Observable<SavedSearchOption[]>
getSavedSearchById(id: string): Observable<Record<string, string>>   // lists as JSON; optional contentViewData retained
saveSavedSearch(request: SaveSavedSearchParams): Observable<unknown>
updateSavedSearch(id: string, request: SaveSavedSearchParams): Observable<unknown>
renameSavedSearch(id: string, title: string, pageProviderName?: string): Observable<unknown>  // keeps params
deleteSavedSearch(id: string): Observable<unknown>
```

---

## KdClientService (`kd-client.service.ts`)

Frontend client for Knowledge Discovery. Talks to the Hyland Content
Intelligence Connector (`nuxeo-labs-content-intelligence-connector`) via
Nuxeo automation endpoints (`/nuxeo/site/automation/<OpName>`). Uses the
connector's first-class ops (`HylandKnowledgeDiscovery.getAllAgents`,
`askQuestionAndGetAnswer`) where available and its generic
`HylandKnowledgeDiscovery.Invoke` passthrough for read-only metadata. Op
names and upstream paths are overridable via the `KD_CIC_OPERATIONS` and
`KD_UPSTREAM_PATHS` tokens.

Agent create/update/delete are **not** exposed: the CIC connector has
no write-side ops for agents, its `Invoke` passthrough rejects `DELETE`
with `Only GET, POST and PUT are supported.`, and the upstream Discovery
service returns `400 Bad Request` for `POST /agent/agents` through this
auth surface. Agent management is done in the Hyland Insight admin UI;
new agents appear here automatically through `listAgents`.

```typescript
listAgents(): Observable<KdAgentSummary[]>
getAgent(agentId: string): Observable<KdAgentDetails>
listModels(): Observable<KdModelInfo[]>
listGuardrails(): Observable<{ guardrailGroups: KdGuardrailGroup[] }>
submitQuestion(request: KdQuestionRequest): Observable<KdQuestionSubmission>
getAnswer(questionId: string): Observable<KdAnswerResponse>
submitFeedback(questionId: string, request: KdFeedbackRequest): Observable<void>
getQuestionHistory(agentId: string, pageNumber?: number, pageSize?: number): Observable<KdQuestionHistoryPage>
```

---

## KeClientService (`ke-client.service.ts`)

Frontend client for Knowledge Enrichment. Talks to the Hyland Content
Intelligence Connector (`nuxeo-labs-content-intelligence-connector`) via the
`HylandKnowledgeEnrichment.Enrich` automation op. Unlike KD, KE uses a
multipart request with a JSON `request` part and a blob `input` part.

The client normalizes the Context API response fields (`textClassification`,
`textSummary`, `namedEntityText`, `imageDescription`, `namedEntityImage`) and
also tolerates the connector's generic `{ response, responseCode,
responseMessage }` envelope when present.

```typescript
enrich(blob: Blob, request: KeEnrichRequest): Observable<KeEnrichmentResult>
```

---

## ContentLakeIngestService (`content-lake-ingest.service.ts`)

Triggers HxAI Content Lake ingestion for existing Nuxeo documents via the
`nuxeo-hxai-connector` bulk `ingest` action. Used by the Knowledge Discovery
upload panel after `DocumentImportService` creates File documents in Nuxeo.

```typescript
startIngest(documentUids: string[]): Observable<ContentLakeIngestCommand>
getStatus(commandId: string): Observable<ContentLakeIngestStatus>
waitUntilComplete(commandId: string, pollIntervalMs?: number): Observable<ContentLakeIngestStatus>
findDuplicates(files: File[], sourceIds?: string[]): Observable<ContentLakeDuplicate[]>
checkIngested(documentUid: string, sourceIds?: string[]): Observable<boolean>
backfillIngestMarkerIfNeeded(doc: NuxeoDocument, sourceIds?: string[]): Observable<ContentLakeBackfillResult>
markIngested(documentUids: string[]): Observable<NuxeoDocument[]>
```

---

## CollectionService (`collection.service.ts`)

```typescript
getById(uid: string): Observable<NuxeoDocument>
getAll(pageSize?: number): Observable<NuxeoDocumentList>
getFavorites(userId: string, pageSize?: number): Observable<NuxeoDocumentList>
getCollectionMembers(collectionUid: string, pageSize?: number, page?: BrowsePageRequest): Observable<NuxeoDocumentList>  // one page, in the requested order; totalSize is the collection's size on every page
updateProperties(uid: string, properties: Record<string, unknown>): Observable<NuxeoDocument>
bulkDownload(collectionUid: string, filename?: string): Observable<Blob>
```

---

## TaskService (`task.service.ts`)

```typescript
notifyTasksChanged(): void
getUserTasks(userId: string, pageSize?: number): Observable<NuxeoTask[]>
getTask(taskId: string): Observable<NuxeoTask>
getDocumentTasks(docId: string, userId?: string): Observable<NuxeoTask[]>
```

---

## UserService (`user.service.ts`)

```typescript
searchUsers(query: string): Observable<NuxeoUser[]>
searchUsersPaged(query: string, pageSize?: number, currentPageIndex?: number): Observable<NuxeoUserList>
getRecentlyCreatedUsersAndGroups(pageSize?: number, currentPageIndex?: number): Observable<NuxeoDocumentList>
  // GET /nuxeo/api/v1/search/pp/LATEST_CREATED_USERS_OR_GROUPS_PROVIDER/execute
searchGroups(query: string): Observable<NuxeoGroup[]>
searchGroupsPaged(query: string, pageSize?: number, currentPageIndex?: number): Observable<NuxeoGroupList>
getUser(userId: string): Observable<NuxeoUser>
getGroup(groupId: string): Observable<NuxeoGroup>
createUser(input: { username, firstName, lastName, company?, email, password?, groups? }): Observable<NuxeoUser>
  // With password → POST /nuxeo/api/v1/user
  // Without password → User.Invite automation (invitation email flow)
updateUser(userId: string, updates: { firstName?, lastName?, company?, email?, password?, groups? }): Observable<NuxeoUser>
deleteUser(userId: string): Observable<void>
createGroup(input: { groupname, grouplabel, memberUsers?, memberGroups? }): Observable<NuxeoGroup>
updateGroup(groupname: string, updates: { grouplabel?, memberUsers?, memberGroups? }): Observable<NuxeoGroup>
deleteGroup(groupname: string): Observable<void>
```

---

## TagService (`tag.service.ts`)

```typescript
addTag(uid: string, label: string): Observable<string[]> // the document's tags afterwards, as Nuxeo stored them
removeTag(uid: string, label: string): Observable<string[]> // the tags left
searchTags(term: string): Observable<string[]>
suggestTags(term: string): Observable<string[]> // Tag.Suggestion, as Web UI; searchTags' directory 404s on Nuxeo 2025
```

---

## WorkflowService (`workflow.service.ts`)

```typescript
getWorkflowModels(): Observable<NuxeoWorkflowModel[]>
getDocumentWorkflows(docId: string): Observable<NuxeoWorkflow[]>
getMyWorkflows(): Observable<NuxeoWorkflow[]>
getWorkflow(workflowId: string): Observable<NuxeoWorkflow>
cancelWorkflow(workflowInstanceId: string): Observable<void>
getWorkflowGraph(workflowInstanceId: string): Observable<unknown>
getWorkflowModel(modelName: string): Observable<NuxeoWorkflowModel>
getWorkflowModelGraph(modelName: string): Observable<unknown>
```

---

## DocumentService (`document.service.ts`)

General document utilities.

```typescript
getRecentlyEdited(pageSize?: number): Observable<NuxeoDocumentList>
getRecentlyViewed(userId: string, pageSize?: number): Observable<NuxeoDocumentList>
getExpiredDocuments(pageSize?: number): Observable<NuxeoDocumentList>
getById(docId: string): Observable<NuxeoDocument>
```

---

## DocumentImportService (`document-import.service.ts`)

```typescript
getDefaultImportParentPath(): Observable<string>
getEmptyDocumentWithDefaults(parentPath: string, docType: string): Observable<NuxeoCreateDocumentTemplate>
createChildDocument(parentPath, name, docType, properties): Observable<NuxeoDocument>
initUploadBatch(handler?: string): Observable<string>
uploadFileToBatch(batchId: string, fileIndex: number, file: File): Observable<void>
createBlobHoldingDocument(parentPath, name, docType, properties, file, options?): Observable<NuxeoDocument>
createBlobHoldingDocumentReliable(parentPath, name, docType, properties, file, stagedBatch?, options?): Observable<NuxeoDocument>
createBlobHoldingDocumentFromBatch(parentPath, name, docType, properties, batchId, fileIndex, options?): Observable<NuxeoDocument>
stageFileInBatch(file, options?): Observable<StagedBatchFile>
createDocumentWithBlob(...): Observable<NuxeoDocument>
createFileFromBatch(...): Observable<NuxeoDocument>
importFiles(parentPath, files, options?): Observable<NuxeoDocument[]>
importFilesWithProperties(parentPath, entries: ImportFileEntry[], options?): Observable<NuxeoDocument[]>
importCsvFile(options: CsvServerImportOptions): Observable<string>
importFromCsvText(parentPath: string, csvText: string): Observable<CsvImportResult>
```

Exported helpers from the same module (not class methods):

```typescript
isBlobHoldingDocType(docType: string): boolean
inferBlobDocTypeFromFile(file: File): string
resolveImportBlobDocType(file: File, allowedTypes: readonly string[]): string
titleFromFileName(fileName: string): string
sanitizeDocumentCreateName(name: string): string
mergeCreateDocumentBody(template, docType, nameFallback, overrides): Record<string, unknown>
documentHasMainBlob(doc: NuxeoDocument): boolean
BLOB_HOLDING_DOC_TYPES: ReadonlySet<string>
```

Types exported from the same module:

```typescript
ImportProgress;
ImportFilesOptions;
CreateBlobHoldingDocumentOptions;
```

---

## SelectionService (`selection.service.ts`)

Manages multi-select state in browse/search. Uses signals.

`cleared$: Observable<void>` emits synchronously for every `clear()` call, including the shell
topbar and reset paths. Pending selection work subscribes to it to prevent late results from
restoring a cleared selection.

```typescript
toggle(id: string, label?: string, preview?: SelectionPreview, type?: string): void
selectAll(
  ids: string[],
  labels?: Record<string, string>,
  previews?: Record<string, SelectionPreview>,
  types?: Record<string, string>,
): void
forgetPreviews(): void
clear(): void
deleteSelected(): Observable<NuxeoDocument[]>
```

**`preview` is a borrowed object URL, and this service does not own it.** Callers pass a `blob:` URL
they minted, and the selection topbar binds the retained string into `<img [src]>`. Selection is
global and survives a new search, so the owner's URL can be revoked while this service still holds
it — which renders a broken image beside a still-selected item.

`forgetPreviews()` is the current mitigation: every owner calls it immediately before revoking a
thumbnail batch, which drops the previews to `null` and degrades the popup to its placeholder. It
does **not** clear the selection. Callers as of this writing: `search`, `trash`, `assets`, `browse`.

That is deliberately the conservative half. The complete fix is for this service to own preview
lifetime — hold the blobs, or refetch on demand — so a selection keeps its thumbnails across a
search. That is a design change to a shared service and has not been made.

---

## DirectoryService (`directory.service.ts`)

Nuxeo vocabulary / directory lookups and admin CRUD. Picker methods (`getEntries`, `getL10nEntries`, `getAllL10nEntries`) query the server on every call (Nuxeo Web UI parity).

```typescript
getEntries(directoryName: string, lang?: string): Observable<DirectoryEntry[]>   // lang defaults to 'en'
getAdminEntries(directoryName: string): Observable<ManagedDirectoryEntry[]>
getDirectoryCatalog(): Observable<Map<string, DirectoryMetadata>>
createEntry(directoryName: string, values: VocabularyEntryFormValues): Observable<ManagedDirectoryEntry>
updateEntry(directoryName: string, entryId: string, values: VocabularyEntryFormValues): Observable<ManagedDirectoryEntry>
deleteEntry(directoryName: string, entryId: string): Observable<void>
getL10nEntries(directoryName: string): Observable<L10nDirectoryEntry[]>
getAllL10nEntries(directoryName: string): Observable<L10nDirectoryEntry[]>
getEventTypes(): Observable<DirectoryEntry[]>
getEventCategories(): Observable<DirectoryEntry[]>
```

---

## ContentModelService (`content-model.service.ts`)

Nuxeo's content model — document types, facets and schemas — read from `/config/types`,
`/config/facets` and `/config/schemas` in one `forkJoin`.

```typescript
getContentModel(): Observable<NuxeoContentModel>
```

Read-only: Nuxeo exposes no REST write path for the content model, so there is no `set`
counterpart. The three reads are cached for the lifetime of the application with
`shareReplay({ bufferSize: 1, refCount: false })`. That is not an optimisation — the model is
server-side configuration that changes only when a package is installed, and the consumer builds
its observable in a constructor, so `refCount: true` would issue three requests every time a
metadata panel opened. `facets` and `schemas` are coerced to `[]` when the server answers with an
empty body, because an `undefined` becomes a crash inside the caller's `DocumentModel` rather than
an empty property list.

---

## PrincipalPermissionsService (`principal-permissions.service.ts`)

ACL management for documents.

```typescript
// Methods for adding/blocking permissions — see file for full API
```

---

## NuxeoDriveService (`nuxeo-drive.service.ts`)

```typescript
hasDriveToken(): Observable<boolean>
buildEditUrl(docUid: string, blobUrl: string, filename: string): string
buildDirectTransferUrl(folderPath: string): string
openDriveUrl(url: string): void
```

---

## AssetAggregationService (`asset-aggregation.service.ts`)

Same pattern as `SearchAggregationService` but for the DAM assets page.

---

## TrashFilterService (`trash-filter.service.ts`)

Shared state for trash filters. Uses signals.

---

## SettingsService (`settings.service.ts`)

User preferences and cloud service connections.

---

## AdministrationService (`administration.service.ts`)

Admin console operations (users, groups, system info).

---

## AnalyticsDataService (`libs/features/administration/src/lib/analytics-data/analytics-data.service.ts`)

Administration > Analytics numbers (NXSAT-946), feature-internal (not exported). One method per widget, each
`Observable<AnalyticsAnswer<T>>` that never errors: `{ kind: 'ready', data } | { kind: 'forbidden' } | { kind:
'error' }`. Requests are Web UI's queries through `NuxeoApiBase` (see `docs/api-integrations.md`, "Administration —
Analytics"). `range` is `{ from, to }`, `YYYY-MM-DD` days in the browser's zone, at most 12 months; an invalid range
answers `error` without a request.

| Method                                                                                                    | Widget                                           |
| --------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `documentTotal()`                                                                                         | R0 every document, no range (not a Web UI query) |
| `documentCount(range)`                                                                                    | R1 documents created in the range                |
| `documentTypes(range)`, `mimeTypes(range)`, `topCreators(range)`                                          | R2, R3, R5 `AnalyticsGroups` (`groups`, `total`) |
| `topDownloads(range)`                                                                                     | R4 resolved documents in rank order (20 asked)   |
| `createdOverTime(range)`, `modifiedOverTime(range)`                                                       | R6, R7 `AnalyticsSeries` (day / week / month)    |
| `searchesByProvider`, `topSearchTerms`, `searchesByResultCount`, `searchesByPage`, `topFilters` (`range`) | S1, S3-S6 `AnalyticsGroups`                      |
| `searchesPerHour(range)`                                                                                  | S2 24 hour-of-day totals                         |
| `workflowModels()`                                                                                        | W1                                               |
| `workflowDuration`, `workflowInitiators`, `workflowActions`, `workflowTaskDuration` (`range, model`)      | W2-W5                                            |

Wire a widget with `analyticsWidget(params, load, isEmpty)` (`analytics-widget.ts`, injection context): a range
change drops the previous answer (`switchMap`); `analyticsCardInputs(state)` maps a refusal to the card's empty state
with `admin.analytics.no-access`.

---

## AnalyticsPageState (`libs/features/administration/src/lib/admin-analytics-page/analytics-page-state.ts`)

The Analytics page's selected tab and date range (NXSAT-947). Feature-internal: provided by
`AdminAnalyticsPageComponent`, so the tab bodies (NXSAT-948 to 951) and the data service they call
(NXSAT-946) read one instance with `inject(AnalyticsPageState)`. The address is the only source of
truth (`?tab=search&range=30d`, Custom adds `&from=YYYY-MM-DD&to=YYYY-MM-DD`); every writer navigates
with `replaceUrl`, so reload, a shared link and Back restore the same state.

```typescript
readonly tabs: Signal<readonly AnalyticsTabDefinition[]>  // the AI tab only while AI is enabled
readonly tab: Signal<AnalyticsTabDefinition>   // unknown or unavailable → the first tab
readonly tabId: Signal<AnalyticsTabId>          // 'repository' | 'search' | 'workflow' | 'distribution' | 'ai-anomalies'
readonly tabIndex: Signal<number>
readonly choice: Signal<AnalyticsRangeChoice>   // '7d' | '30d' | '12m' | 'custom'; default '30d'
readonly customFrom: Signal<AnalyticsDay | null>
readonly customTo: Signal<AnalyticsDay | null>
readonly rangeProblem: Signal<'missing' | 'order' | 'future' | 'too-long' | null>
readonly range: Signal<AnalyticsRange | null>   // { from, to } calendar days, browser zone, both included;
                                                 // null while Custom cannot be used: fetch nothing
readonly today: Signal<AnalyticsDay>

selectTab(id: string): void
selectChoice(choice: string): void   // Custom starts from the range on screen
setCustomFrom(day: AnalyticsDay | null): void
setCustomTo(day: AnalyticsDay | null): void
```

Pure helpers in `analytics-range.ts`: `presetAnalyticsRange` (today minus 7 / 30 days / 12 months to
today, as Web UI counts), `customRangeProblem` (which message a refused Custom range gets; its 12-month
check is `AnalyticsDataService`'s own `isValidAnalyticsRange`), `analyticsDayOf`, `analyticsDayToDate`,
`addAnalyticsDays`, `addAnalyticsMonths`. `AnalyticsDay`, `AnalyticsRange`, `ANALYTICS_MAX_MONTHS`,
`parseAnalyticsDay` and `addAnalyticsMonths` have one definition, in `analytics-data/analytics-queries.ts`;
`analytics-range.ts` re-exports them (NXSAT-948 removed its second copy of the month arithmetic).

---

## AppConfigService (`libs/shared/app-config/src/lib/app-config.service.ts`)

Layer 0/1 configuration, loaded once at startup. Import: `@nuxeo/satori-platform/app-config`.

| Member                                                                      | Notes                                                                                                                                                                                                                                                                                                                                                               |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `load(): Promise<void>`                                                     | Fetches `agentic-ui-config/bootstrap.json` and `manifest.json` together, anonymously and without the interceptors; folds their fragments over the defaults; applies a presales preset where enabled. Never rejects. Runs once: later calls return the same promise, so another initializer can `await` it.                                                          |
| `bootstrap` / `manifest`                                                    | Signals of the merged configuration. `manifest().extensionLayers` holds each fragment's `extensions` block, resolved per layer by `AppExtensionsService`.                                                                                                                                                                                                           |
| `diagnostics`                                                               | Source of each half, the fragments applied with their package, server diagnostics, and fallback messages.                                                                                                                                                                                                                                                           |
| `activePreset`                                                              | `{ name, label }` of the preset in force, or `null`; shown by the header badge.                                                                                                                                                                                                                                                                                     |
| `reportBrandingLogoUnavailable(url, reason)`                                | Called by the brand surfaces when the browser could not show the configured logo — a missing file, bytes that are not an image, a cross-origin response with no CORS header, or no intrinsic size. Clears `brandingLogo` so both surfaces fall back to the Satori marks, and records one diagnostic naming the address. Keyed by URL and reported once (NXSAT-721). |
| `themes`, `brandingLogo`, `resolveTheme(id)`, `featureToggle(id, fallback)` | Unchanged.                                                                                                                                                                                                                                                                                                                                                          |

Removed in NXSAT-312, with no replacement: `loadBootstrap()`, `loadManifest()`, `resetManifest()`,
`diagnostics().manifestAttempt`, and `parseRuntimeManifest`.

---

## AppExtensionsService (`libs/shared/extensions/src/lib/app-extensions.service.ts`)

Import: `@nuxeo/satori-platform/extensions`.

- `evaluateRule(rule, context): boolean` keeps the documented visibility-rule semantics:
  unknown non-security rule IDs permit.
- `evaluateOptInRule(rule, context, setting): boolean` evaluates an explicit feature opt-in.
  Unknown rules, invalid nested references, excessive nesting and evaluator failures deny the
  whole opt-in. It reports the setting and reason once per distinct refusal in the page session
  through the `[agentic-ui-extensions]` console channel. Used by `app.tabs.view.preferARender`.

---

## NxsToastService (`libs/shared/satori-components/src/lib/toast/toast.service.ts`)

The core slice's one toast (NXSAT-308), over Material's `MatSnackBar`. Import:
`@nuxeo/satori-platform/components`. Not provided in root: list `provideNxsToast()` in the
component's `providers`. In a spec, `TestBed.overrideProvider(NxsToastService, { useValue })`.

| Member                                                         | Notes                                                                                                                                                                                                                                                           |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `show(message: string, options?: NxsToastOptions): void`       | Something happened. Announced politely. `message` is already translated; a blank one opens nothing.                                                                                                                                                             |
| `error(message: string, options?: NxsToastErrorOptions): void` | Something the user asked for did not happen. Announced assertively. `retry` adds a translated Retry button running it.                                                                                                                                          |
| `NxsToastOptions`                                              | `duration` in ms: below `NXS_TOAST_DURATION` (4000, Web UI's) it is raised to it, `0` keeps the toast until dismissed. `action: { label, run }` adds one button; a toast with an action defaults to `0`. Every toast has a Dismiss button and closes on Escape. |

---

## DocumentLayoutService (`libs/shared/document-layouts/src/lib/document-layout.service.ts`)

Per-type layouts (NXSAT-311). Internal: `@agentic-ui/shared/document-layouts` exports
the `<lib-document-layout>` and `<lib-document-layout-form>` components that use it, and
`readValidationFailure` — not the service — and no `@nuxeo/satori-platform` entry point
re-exports the library.

| Member                                                                                                                              | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ----------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `layoutFor(type: string, mode: LayoutMode, documentSchemas: readonly DocumentSchemaRef[] = []): Observable<ResolvedLayout \| null>` | The contributed file for `type`/`mode` if `agentic-ui-config/layouts.json` lists one, else the layout generated from `GET /config/types/<type>` (`fetch-schema: fields`). `documentSchemas` is the `schemas` list of the document's own read: each schema in it the type lacks — one a dynamic facet added — and the layout could show is read from `GET /config/schemas/<name>` (`fetch-schema: fields`), and its section follows the type's own; a layout file may name its fields. The index and files are read without the interceptors, so with no `Authorization` header — though, being same-origin, with the browser's cookies; index, files, types and schemas are each read once per session, except that a failed type or schema read is retried. `null` when the type cannot be read; a schema that cannot be read is left out, and so is a section a layout file leaves with no field to show — as the generated layout leaves out a schema with no fields. Never errors; every fallback is logged under `[agentic-ui-layouts]`. |
| `vocabularyLabel(directory: string, id: string): Observable<string \| null>`                                                        | The label of one vocabulary entry, from `GET /directory/<directory>/<entry id>` (`translate-directoryEntry: label`, in English) — one read per value a document shows, and one for its parent in an `l10n…` vocabulary, labelled `Parent/Child`; never the whole vocabulary. An `l10n…` value stores the path (`art/architecture`) while the entry's id is its last segment (`architecture`, parent `art`), so the leaf is what is read and the path never is — encoded it is an HTTP 400 and unencoded a 404 (NXSAT-726). Each entry is read once per session; a failed read is logged under `[agentic-ui-layouts]` and retried. `null` when the entry cannot be read. Never errors.                                                                                                                                                                                                                                                                                                                                                         |

---

## ArenderService (`arender.service.ts`)

```typescript
getPreviewerUrl(docUid: string, blobXPath = 'file:content'): Observable<string | null>
getDiffUrl(leftDocUid: string, rightDocUid: string): Observable<string | null>
isAvailable(): Observable<boolean>
```

**`null` is a real return value, not an error.** All three depend on `ARENDER_CONFIG`, which is
`InjectionToken<ARenderConfig | null>` — a customer need not configure ARender, and the config is
also rejected outright if `viewerOrigin` fails `isNavigableBaseUrl`. `nuxeoInternalUrl` is vestigial
under NEV 2026 and is deliberately **not** checked. Callers must handle `null` rather than treating
it as a failed request.

**The URL comes from the server, not from this service.** `getPreviewerUrl` and `getDiffUrl` POST to
`Document.ARenderGetPreviewerUrl` / `Document.ARenderGetDiffUrl` (from the `nuxeo-arender` addon) and
return `previewerUrl` from the response, after checking it against `viewerOrigin` as an origin
allow-list. The client cannot build the URL itself: NEV requires a `documentId` parameter carrying
the blob digest. So `null` additionally covers a missing addon (404), a caller without `Read` on the
document (403), and a returned URL that is not framable. See `docs/api-integrations.md`.

**Browser authentication is prepared before each launch.** The optional
`ARENDER_PREPARE_SESSION: InjectionToken<() => Observable<boolean>>` defaults to `true` for standalone
consumers. Satori provides `AuthService.ensureBrowserSession(): Observable<boolean>`: it verifies a
cookie-only `/me` response matches the signed-in user, and repairs an expired Basic user's browser
session using `/login.jsp` followed by authenticated `/me` and a second cookie-only check. SSO sessions
are only verified. A failed preparation returns `null` without requesting or launching a viewer URL.

This block previously documented `getViewerUrl(blobUrl: string): string` and
`isAvailable(): Promise<boolean>`, neither of which existed — a signature the code had never had.
Consumers reading it would have built against a synchronous, non-nullable contract.

---

## NuxeoApiBase (`nuxeo-api-base.ts`)

Low-level HTTP wrapper. **Do not inject directly in features or components.**

```typescript
get<T>(path: string, options?: HttpOptions): Observable<T>
post<T>(path: string, body: unknown, options?: HttpOptions): Observable<T>
put<T>(path: string, body: unknown, options?: HttpOptions): Observable<T>
delete<T>(path: string, options?: HttpOptions): Observable<T>
```
