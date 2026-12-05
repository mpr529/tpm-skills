# Jira lanes: field IDs, sprint query and grouping

The agent instructions are in [SKILL.md](../SKILL.md). Read this file before Step 1: it holds the detail for Steps 1 to 3 and the command that groups a saved sprint result into lanes. Pagination background and failure modes are in `process-reference.md`.

## Step 1: Epic Link and Epic Name field IDs

Epic Link and Epic Name field IDs are per Jira site, not universal. Call `jira_get_fields` (or the site's equivalent) with a filter of `"epic"` and read off:

- **Epic Link**: schema `com.pyxis.greenhopper.jira:gh-epic-link` (links a sprint issue to its epic).
- **Epic Name**: schema `com.pyxis.greenhopper.jira:gh-epic-label` (the epic's display name; use this, not the epic's `summary`, since they can differ).

Do this once per session and project; never hardcode IDs.

## Step 2: pin the sprint and paginate

**Pin one sprint**: a user-supplied sprint id, else the project's single open sprint from the Jira MCP's sprint-listing tool; if more than one is open, ask which. Run `jira_search_issues` with JQL `project = {KEY} AND sprint = {id}`, never `sprint in openSprints()` (it mixes every open sprint on every board).

**Paginate to exhaustion.** Read the tool descriptor for `max_results` / `start_at` (or the site's equivalent). Request `max_results` at the API max (typically 100), append each page, and increment `start_at` while a page is full: a full page is a truncation signal, not completion. Stop only when a page returns fewer than `max_results` (including empty). If the tool will not return a further page, **warn that the result is truncated** and do not present the lane list as complete.

Read `fields.<epic-link-field-id>` per issue.

**Group by epic, including sub-tasks:**

- If Epic Link is set, that epic is the lane.
- If Epic Link is empty, resolve the parent (sub-task → parent story → that story's Epic Link; if the parent is itself an epic, that parent is the lane).
- If still no epic, skip the issue; it is not its own lane.

## Grouping a saved result

A 40-issue sprint can exceed a tool's inline limit and be saved to a file, and a `fields`-narrowing parameter is unreliable across MCP implementations. Treat the saved file as the expected case: never open the raw file and never approximate it. Save each page's result to its own file if the tool does not, then run this command with the Epic Link field ID and every page file. It applies the grouping rules above and prints one tab-separated line per lane, `<epic key>\t<ticket count>`, most tickets first, then a `skipped` line for issues with no epic and an `unresolved parent` line for sub-tasks whose parent is not in the result:

```sh
node <skill-dir>/scripts/group_lanes.ts --epic-field <epic-link-field-id> <saved-file> [<saved-file> ...]
```

An `unresolved parent` line names sub-tasks whose parent story was not in the sprint result, each as `<sub-task>:<parent>` (`ATL-6:ATL-99`): look up those parents with `jira_search_issues` on `key in (...)`, read their Epic Link, and add each sub-task to that lane. Epics that appear in the result themselves are not counted as tickets.

## Step 3: epic names and lane order

For each distinct epic key, look up its Epic Name with a follow-up `jira_search_issues` on `key in (...)` (same field-ID lookup as Step 1), or reuse data already fetched if the epics themselves appeared in Step 2's result set.

Build the final lane order: `[lead lane] + epic lanes sorted by descending ticket count`. Ticket-count ordering is a proxy for the board's swimlane order (see SKILL.md Limitations).
