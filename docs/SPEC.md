# LineLedger contract (authoritative)

Forge app for Jira. A *deviation* is a Jira issue that permits use of a substitute part up to a unit limit and an expiry date.
*Changes* are Jira issues that use some of those units. A release is blocked when the deviation cannot cover it.
Plain JavaScript, ES modules, no TypeScript, no extra dependencies beyond @forge/api, @forge/kvs, @forge/resolver, @forge/react, @forge/bridge, react.

## src/rules.js (pure, no imports)
- `usage(dev, statuses)` -> `{used, remaining}`. `statuses` maps issueId to `{done: boolean}`. A linked change counts as used when done, and ALSO when its status is missing (unknown is counted, fail closed).
- `evaluate({dev, changeId, statuses, today})` -> `{allowed, code, message, used, remaining, units}`. Excludes changeId itself from `used`. `remaining` = maxUnits - used, before this change. Checks in order:
  NOT_LINKED (changeId not in dev.changes, allowed false), UNSIGNED (dev.signed is null), EXPIRED (today > expiresOn; the expiry day itself is allowed), OVER_LIMIT (units > remaining), OK (allowed true).
  Messages are plain sentences a quality engineer understands. OVER_LIMIT names units needed, units left, deviation key, and approver name. Exactly at the limit is allowed.
- `validateDeviation(input)` / `validateUnits(n)` -> null or error string. part: 1-120 chars trimmed. maxUnits and units: integers 1..1000000000. expiresOn: a real YYYY-MM-DD date. approver.accountId required.
- `applyEdit(dev, patch)` -> new dev with patch applied. If part, maxUnits, expiresOn or approver.accountId differ, `signed` becomes null.
- `today()` -> UTC date YYYY-MM-DD.

## Data (KVS)
- `dev:<issueId>` = `{issueId, issueKey, part, maxUnits, expiresOn, approver:{accountId,name}, editedBy:{accountId,name}, signed:null|{accountId,name,at}, changes:[{issueId, issueKey, units}]}`
- `change:<issueId>` = `{devId}`
- `gate:<projectKey>` = `{at, issueKey, allowed, code}`

## Backend: src/store.js, src/jira.js, src/index.js
Exports of src/index.js: `resolver` (Resolver definitions), `validate`, `getDeviationStatus`, `checkRelease`, `draftExtension`.
Rules: every read first fetches the issue asUser (404/403 -> error `You cannot view this issue`). Every write first checks EDIT_ISSUES asUser with `/rest/api/3/mypermissions?issueId=..&permissions=EDIT_ISSUES`. Always use the `route` template. Account id comes from context only, never from input.
Statuses for calculation: asApp POST `/rest/api/3/issue/bulkfetch` with fields status, done = statusCategory.key === 'done'. Issues not returned stay missing from the map. A non-2xx response throws.
Resolver functions return data or `{error: string}`; they never throw to the UI.
- `getPanel()` uses context.extension.issue.id. Returns `{issue:{id,key,projectKey}, me:accountId, canEdit, role:'deviation'|'change'|'none', dev, usage, evaluation, changes:[{issueId, issueKey, units, done, summary, assignee, restricted}], gate, context}`. For role change, dev is the linked deviation and evaluation is for this issue. changes display details are fetched asUser; ones the user cannot see get restricted true, key hidden, units still shown. evaluation is null unless role is change.
- `saveDeviation({part,maxUnits,expiresOn,approver})` creates or edits via applyEdit. Refuse if this issue is already a linked change.
- `signDeviation({part,maxUnits,expiresOn})` only when context accountId equals dev.approver.accountId and the values sent match the stored ones, else error.
- `linkChange({deviationKey, units})` on the change issue; needs edit permission on it and view permission on the deviation. Refuse if this issue is a deviation, is already linked to another deviation, or is done. Same deviation: updates units.
- `unlinkChange()` refused if the change is done.
- `listDeviations()` for the board: all `dev:` records (page through the cursor) the user can view, each with usage and gate. `listProjects()` -> `[{id,key,name}]` the user can create issues in.
- `loadSample({projectId})`: asUser create 4 issues with the project's first non-subtask issue type: `DEV: Substitute bolt M8 grade 10.9 for 8.8` and three changes `Pump line A build`, `Pump line B build`, `Pump line C build`, all labelled lineledger-sample. Store a deviation (part `Bolt M8 x 30, grade 10.9`, 500 units, expires 24 days from today, approver and signer = current user) with units 200, 200, 150. Create a `Blocks` issue link so the deviation blocks change C (ignore failure). Then move changes A and B to a done-category transition if one is directly available. Return `{issues:[keys], warnings:[strings]}`.
- `draftExtensionFromPanel({extraUnits, reason})` calls the same helper as the action.
Writes to dev plus change use kvs.transact so both land together. Add a comment that two simultaneous edits or releases are last-write-wins, fixed later by Forge SQL.
`validate(payload)`: payload.issue `{id,key}`. No `change:` record -> `{result:true}`. Blocked with code DEVIATION_MISSING when the deviation issue was deleted or cannot be read. Otherwise evaluate. Record `gate:<projectKey>` (failure to record must not alter the result). Return `{result, errorMessage}`. Whole body in try/catch: on any exception return result false with `LineLedger could not verify this release, so it was blocked. Try again.`
Teamwork Graph helper `graphContext(cloudId, issueId)`: `api.asUser().requestTeamworkGraph(query, variables)` with one query, `jiraWorkItemHierarchy(id: $id)` without a `kinds` filter (the service fails on that filter), selecting `edges { node { ... on JiraWorkItem { id key summary status { name } assignee { name } } } }`, and id `ari:cloud:jira:<cloudId>:issue/<issueId>`. Returns `{items:[{key,summary,status,owner,relation}], warning}` (`relation` is `Related`, `owner` null when missing). GraphQL errors or exceptions are logged with `console.error` and return `{items:[], warning:'Teamwork Graph could not be read just now. The release check does not depend on it.'}`; empty results give the warning `No related work returned. Either none exists, or an administrator has not enabled Teamwork Graph access.` It never breaks the panel. Used by getPanel (field `context`) and by both read actions.
Actions `(payload, context)`: inputs issueKey (string); draftExtension also extraUnits (integer), reason (string). accountId from context.principal?.accountId or context.accountId. getDeviationStatus returns limit, usage, expiry, signer, changes with owners, and related work. checkRelease returns the evaluation plus related work. draftExtension creates, asUser, one issue in the deviation's project titled `Extension request: <KEY> +<n> units` with an ADF description (part, limits, usage, reason, note that a person must approve and it changes no limit), links it with `Relates` (ignore failure), returns its key.

## Frontend: src/frontend/panel.jsx and src/frontend/board.jsx (UI Kit, @forge/react, invoke from @forge/bridge)
Each ends with `ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>)`.
Panel: role none -> two clear choices, set up a deviation or link this change to one. Deviation -> units used of limit (ProgressBar plus text), expiry, approver, sign-off state, Sign button only for the approver, edit form with a warning that edits cancel sign-off, linked changes table with owner and state. If editedBy and signed are the same person, say so. Change -> verdict SectionMessage first (Can release / Blocked and why), then units, deviation facts, related work, and a Draft extension request form when blocked by OVER_LIMIT or EXPIRED. Gate line on every view: `Release gate last ran <time>` or a warning `Not protected yet: the release gate has never run in this project` with the text `A Jira admin must add the LineLedger release gate rule to the arrow into Done. Steps are on the LineLedger board under Apps.`
Board: table of deviations sorted by least units left, a project Select and Load sample data button, and short gate setup steps. Loading, empty and error states everywhere. Colour never carries meaning alone. Sentence case, no marketing copy.

## manifest.yml
Runtime nodejs24.x. app.id `ari:cloud:ecosystem::app/00000000-0000-0000-0000-000000000000` (replaced by forge register). app.rovo: tag `lineledg`, description under 100 chars, keywords under 50 chars combined.
Modules: jira:issuePanel (render native, resource panel -> src/frontend/panel.jsx), jira:globalPage (render native, resource board -> src/frontend/board.jsx), jira:workflowValidator `release-gate` (function validate, projectTypes company-managed), rovo:agent, rovo:skill (source.dir skills/deviation-review, dependencies.tools), rovo:mcp (name LineLedger MCP), three `action` modules: get-deviation-status GET, check-release GET, draft-extension-request CREATE, and the function entries (handler index.<export>).
Scopes only: storage:app, read:jira-work, read:jira-user, write:jira-work, read:graph:issue:jira, read:graph:user:atlassian.
