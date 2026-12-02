# A worked example: a health payer's members, claims and cases

How a request like "build us a claims app" goes, from a package with only its branding. Each step
is a recipe of [recipes.md](recipes.md). The examples' `payers-claims-demo` is a fuller app of the
same kind, built by Nuxeo; read it, and never copy its ids, types or groups.

1. **Read the server.** `describe_document_type` for the types the person names. On a development
   server with none of them, offer a stand-in model, for a demo or a prototype, and go on only on
   their yes.
2. **The app.** Ask its name and its groups, then add the app definition: for example the id
   `acme-claims`, the label "Acme Claims", the group `claims-adjusters`.
3. **The model**, on their yes, one `app-model` call a type:
   - `Member`: `memberId`, `fullName`, `plan=Gold|Silver|Bronze`, `dateOfBirth:date`,
     `status=Active|Inactive`, with a page provider `acme_members`;
   - `Claim`: `claimNumber`, `member:document`, `amount:double`, `serviceDate:date`,
     `status=Submitted|In review|Approved|Denied`, `priority=Normal|High`, with page providers
     `acme_claims_to_review` (`where` its status is Submitted or In review, `aggregates` its status
     and priority, `sort` its service date) and `acme_high_value_claims` (`where` its amount is
     over 10000);
   - `Case`: `caseNumber`, `claim:document`, `reason`, `status=Open|Closed`, with a page provider
     `acme_open_cases`.

   Each type has Nuxeo's `default` lifecycle, so a claim can be approved (`approve`, from
   `project` to `approved`) with nothing more: the record page's own Change state offers it.
   `attachments` with `Claim`, when it is first written, gives a claim its documents, Nuxeo's
   `files` schema. Every queue's and figure's search is one of these page providers, each written
   with `pageProvider`: write them here, before the queues. A search changed later, such as a higher amount, is the same `app-model`
   call with `force`. None of this is Studio's while the model is a stand-in.

4. **The record pages**: `app-layout` for each type. The `document` properties show as links to
   the record they name.
5. **The forms**: `app-form` `edit` and `create` for `Claim`, with `claim:claimNumber`,
   `claim:member` and `claim:amount` required.
6. **The queues**: `app-queue` for each page provider of step 3, by its name: "Claims to review",
   with the claim number, the member, the amount, the status and the priority, and `facets`
   `claim:status,claim:priority`; "High-value claims"; "Open cases". A name step 3 did not write is
   refused. Then read the queue file of "Claims to review": its facets are `claim_status_agg` and
   `claim_priority_agg`. Never say it has them before the file does.
7. **The home and the menu**: `home.json`, a figure for each queue and the claims changed last;
   `navigation.json`, the home and the three queues; their texts in `labels/en.json`;
   `app-registry`.
8. **An Approve button**, when it is asked for: `app-action` with `operation`
   `Document.SetProperty`, `parameters` `{"xpath": "claim:status", "value": "Approved"}`, `on`
   `record,row`, `type` `Claim` and `queue` `claims-to-review`, so that each of its rows offers it
   ([recipes.md](recipes.md), "A button"). Only once a person has named the operation in the
   deployment's allow-list, `deployment/build-allow-list.json`: until then it is refused, and you
   say so. Not a `transition`: this build does not draw a lifecycle button, and Change state
   already offers `approve`. Then read the queue file: its `rowActions` names the button.
9. **Branding**: the title and the customer's colours ([branding.md](branding.md)).
10. **Check and build**: `npm run validate`, `npm run build`; then the person's steps.

What a request like this cannot be given by configuration, and is said so:

- **Workflows**, such as a claim's review: they are Nuxeo Studio's, and a task form is written for
  a workflow the server has.
- **Letters**, such as a denial letter: they need the letters add-on and Nuxeo's Template
  Rendering.
- **Buttons that run the customer's own Automation chains**: the chains are Studio's, and the
  deployment's allow-list a person's.
