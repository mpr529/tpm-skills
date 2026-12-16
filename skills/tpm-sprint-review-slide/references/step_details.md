# Step details

The agent instructions are in [SKILL.md](../SKILL.md). This file holds the full detail of Steps 2 to 8; read each step's section before running it. Tool names are the bare `jira_*` names (Claude Code adds the `mcp__atlassian__` prefix), and `SK` is the skill's folder.

## Step 2: Resolve field ids and find the sprint

1. Call `jira_get_fields` with filters `sprint`, `epic`, and `effort` to read the ids of the Sprint field (`gh-sprint`), Epic Link (`gh-epic-link`), and the points field. Pass non-default ids to the helper with `--sprint-field`, `--epic-field`, `--points-field`.
2. `jira_search_issues`: `project in (<keys>) AND sprint in openSprints()`, fields = the Sprint field, `max_results` 100. This query only discovers sprints; Step 3 pins one.
3. Read the sprints. When the MCP saved the result to a file, run `node $SK/scripts/sprint_tools.ts sprints <file>`. When it came back inline, read the Sprint strings directly (`goal=…,id=…,name=…,rapidViewId=<board>,…,state=ACTIVE`); do not rewrite an inline result to a file just to run the helper.
4. Keep ACTIVE sprints (only the given board, if one was given). One → use it and say which. Several → ask. None, or the user says it closed → rerun with `sprint in closedSprints() AND updated >= -21d` and offer the CLOSED sprint with the latest end date.

## Step 3: Pull the sprint's work

`jira_search_issues`: `sprint = <id> ORDER BY key`, fields summary, status, issuetype, Epic Link, parent, and the points field. Paginate until a page returns fewer than `max_results`.

Save every page as a file: use the file the MCP saved, and when a page came back inline, write it to a file unchanged (the raw result JSON, or the MCP text blocks holding it). Never retype or tally tickets by hand; a sprint can hold 100 or more. Then run:

```bash
node $SK/scripts/sprint_tools.ts summarize [--epic-field <id>] [--points-field <id>] <page files…>
```

It prints the tickets grouped by epic with `total`, `done`, `in_progress` and `to_do` per group, and drops a ticket repeated across pages. Done = status category Done. Sub-tasks count toward their parent's epic; a ticket whose parent is an Epic (Jira Cloud) belongs to that epic; an epic in the sprint is its own group. Step 6 takes done / total from these counts.

The helper puts tickets it cannot place in a leftover group: `no-epic` (no Epic Link and no parent) or `parent:<KEY>` (a sub-task whose parent is not an Epic and not in the sprint). No goal's epic covers them, so they would count toward no goal and stay off the slide. List them (key, summary, status) and ask the user which goal each belongs to, or whether it belongs to none. Do not drop them silently.

## Step 4: Walk up to the L2 and L1

For each epic, run `jira_search_issues` with `issue in linkedIssues("<KEY>", "partly makes up")` (fields summary, issuetype, project) and repeat on each parent until it reaches `project = TPMO AND issuetype = Initiative`, at most 4 hops. The first TPMO Epic on the way up is the L2; the Initiative is the L1. Remember each issue's parent by key: when a walk reaches an issue already resolved for another epic, reuse its chain instead of searching again.

- In this walk, never batch-get TPMO issues with `issuelinks`. An L2 or L1 can carry 1,000+ links and return megabytes, and a sprint walk climbs from many epics. `tpm-jira-park-epic` reads one named epic's links, and `tpm-jira-hierarchy-scan` reads a team's epics and their parents, so they fetch `issuelinks` by design; the rule here does not apply to them.
- An epic with no upward link is "Not linked to an L2". Show it; never hide it.
- `TPMO-817` is the KTLO L1. Treat its goals as KTLO, not a capability.

Then fetch the anchor issue (Step 7) with fields `summary, description` only.

## Step 5: Sprint goals

Split the sprint's goal text into 1–4 goals (numbered lines, bullets, semicolons). If the goal is empty, ask the user to choose:

- **Paste the sprint goals** (recommended).
- **Draft them from the sprint's work:** one goal per top epic by ticket count, at most 3, KTLO last, each written as an outcome ("Ship the catalog list API for BDH"), not a ticket list. Label them as drafts.

Map each goal to its epics and tickets, including any leftover tickets the user assigned in Step 3. For pasted goals, match on epic names and keywords and show the mapping for the user to correct. A leftover ticket assigned to no goal stays off the slide; say so in the Step 6 table so the user sees the open work.

## Step 6: Results and approval

For each goal, compute done / total by adding the Step 3 counts of its epics and assigned tickets, never from points. Status: `met` = all done, or the stated outcome shipped and the rest are follow-ups (say which); `partial` = some done; `missed` = none done. Result text ≤ 110 characters: what shipped, what didn't, and why if known. Ticket keys go in `notes`, not on the slide.

The deck title is `<LABEL> Sprint Review — <end date>`. `<LABEL>` is the team's "File label" in `team_projects.md` (for "Wdata / Cube" that is `CUBE`); for "Other", use the Jira project key or a team name with no `/`. Before asking, find the folder and check whether it already holds the title, with the Drive search tool named in `slides_flow.md`. On the claude.ai connector that is `search_files` with the query `title = 'Sprint Reviews' and mimeType = 'application/vnd.google-apps.folder'`, then `title = '<title>' and mimeType = 'application/vnd.google-apps.presentation' and parentId = '<folder id>'` (escape a `'` in the title as `\'`). On a server whose `search` takes `exactName`, `mimeTypeFilter`, and `folderName`, pass those instead. Only search here; when the folder is missing, remember that and say so in the question below. Step 8 creates it after the yes.

Show one table — goal | L2 | status | done/total | result — and ask: "Build the slide and create it in Google Drive (My Drive/Sprint Reviews)?" When the folder was missing, add "The Sprint Reviews folder does not exist yet and will be created." When the search found the title, ask instead: "`Sprint Reviews/<title>` already exists (<link>). It stays as is. Create another deck named `<title> (2)`?" Apply the user's edits. Do not continue without a yes.

## Step 7: Choose the anchor

Leave KTLO goals out of this choice; they show a `TPMO-818 · KTLO` label.

- All goals under one L2 → `level: "L2"`. Title = the L2's short name (its parenthetical, if it has one), `parent` = its L1.
- Goals across L2s under one L1 → `level: "L1"`; each goal card shows its L2.
- Goals across several L1s → `level: "team"`, title = team name; cards show L1 › L2.

Description: 1–2 sentences, at most 300 characters, taken from the issue's Vision or Scope section. Do not invent scope.

## Step 8: Build and create the deck

Links come from the Jira data already fetched, with no prompt for a URL. Copy the `self` value of any issue Jira returned in Steps 2–4 (for example `https://<host>/rest/api/2/issue/10042`) into `slide.json` as `jira_self`, unchanged; the script turns it into the base URL and links each TPMO key to `<base>/browse/<KEY>`. If no issue carried a `self`, the `JIRA_BASE_URL` environment variable is used when set, and otherwise the slide prints TPMO keys as plain text and the delivery says so. Never guess a host.

Write `slide.json` as described in `slide_json.md` (a complete sample is the skill's `assets/example_slide.json`), then:

```bash
node $SK/scripts/slides_requests.ts --data slide.json --out-dir "$WORK/slides" [--jira-base <url>]
```

Do not edit the script. If Step 6 found no folder, create it first (`create_file` with `contentMimeType` `application/vnd.google-apps.folder`); then `parentId` = the folder's id. Then follow `slides_flow.md`: create the deck in `Sprint Reviews/` under the Step 6 title, have one sub-agent send `batch-01.json` unchanged and check it, add the speaker notes, delete the starting slide, and hand the user the deck link.
