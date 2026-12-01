# Cross-team asks

The optional Cross-team asks slide is a pre-read: the asks between pillars that touch this initiative, and the ones that are slipping or no longer committed. The agent instructions are in [SKILL.md](../SKILL.md); the slide layout is in [deck_contract.md](deck_contract.md); how to write the talking points is in [authoring_guide.md](authoring_guide.md#ask_points-and-ask_short).

## Sources

| Source | Read with | Used for |
| --- | --- | --- |
| P&T Pillar to Pillar Asks List, `Asks` tab (`11qE_BugVS6ao2hIgr6GsItBhmIJwr4o7SHCq-uDUzd8`, or the sheet the user names) | Google Sheets MCP `get_values` (Claude Code: `mcp__google-sheets__get_values`; Cursor: `get_values` on the Google Sheets MCP server), range `Asks` | Every ask, its status, need-by date, teams and dependency ticket |
| Each dependency ticket on a matching row | `jira_batch_get_issues` (Claude Code: `mcp__atlassian__jira_batch_get_issues`; Cursor: the same name on the Atlassian MCP server; `summary`, `status`, `labels`, `issuelinks`) | Whether the work has started or is done |
| Issues with the pillar's ask label, when the user names one (for example `df-ask`) | `jira_search_issues` (Claude Code: `mcp__atlassian__jira_search_issues`; Cursor: the same name) with the JQL `extract_asks.py --list-tickets` prints | Asks tracked in Jira but missing from the list |

Columns are found by their header name, so the tab can gain or reorder columns. The tab, Jira and the label are only read; nothing is written to the list or to Jira. There is no default label: labels are set per pillar, so ask the user.

## Which asks touch the initiative

`extract_asks.py` needs the initiative's pillar (`--pillar`; inferred from the list when every row the initiative asked names the same asking pillar) and, optionally, the teams that work on it (`--teams`). A row is:

- **We need** when the asking pillar is the initiative's pillar and the row names the initiative or one of its L2s.
- **Asked of us** when its dependency ticket is the initiative or one of its L2s; or the dependent pillar is the initiative's pillar and the row names one of its L2s or one of the `--teams` (a Dependent Team cell matches when any part, split on a comma, slash, or semicolon, is one of those teams); or the row names one of its L2s and another pillar asked for it.

The dependency ticket is the first Jira key in the cell, so a browse link or a note around the key still counts. A matched row with a blank Dependency cell shows the ticket's Jira summary, or a yellow `[Dependency not written on the list]` box when there is no ticket, for the leads to fill in on the list; either way it is an `extract_asks: warning:`. Dependency tickets link to the asking pillar's L2, not to the delivering pillar's, so asks made of the pillar can only be matched to one initiative by L2, ticket or team. Asks of the pillar that match no initiative are counted in the footnote, not shown. Rows marked `Not an Ask - Intra-Pillar` are skipped, and so are rows whose asking pillar and dependent pillar are the same pillar. `Completed` rows are counted, not shown. A labelled Jira ticket that is not on the list shows as a row when it links to one of the initiative's L2s, and is counted otherwise.

## Flags

Each flag is a fixed rule, and an ask shows every flag whose rule it meets: a committed ask past its need-by date whose ticket is still in To Do shows both PAST NEED-BY and NOT STARTED. The red and orange flags mark an ask as slipping or no longer committed (`needs_point`), so the slide needs a talking point for it. The rest are list hygiene for the delivery note.

| Flag | Color | Rule |
| --- | --- | --- |
| NOT COMMITTED | Red | Ask Status is Not Committed: the dependent pillar declined or deprioritized it. |
| DEFERRED | Red | Ask Status is Deferred: moved to a later quarter. |
| PAST NEED-BY | Red | The need-by date has passed, the ask is not Completed and its ticket is not Done. |
| FLAGGED | Orange | Ask Status is Flagged: up for leadership review. |
| NOT STARTED | Orange | Committed, the ticket is still in a To Do status, and the need-by date is within `--soon-days` (45 by default). |
| NOT COMMITTED YET | Orange | New, Needs Scoping or In Discussion, and the need-by date is within `--soon-days`. |
| RE-CONFIRM | Orange | Previously Committed: the list asks for it to be confirmed again each cycle. |
| DONE IN JIRA | Plain | The ticket is Done, but the list does not say Completed. |
| NOT LINKED | Plain | Committed, with no dependency ticket key or `Linked in Jira?` set to No. |
| NO NEED-BY | Plain | No need-by date. A date is read as `YYYY-MM-DD`, `M/D/YYYY`, `M/D/YY`, or `Nov 15, 2026`. `ASAP` and a quarter (`Q4 2026`) show as written. Other text shows as written and is an `extract_asks: warning:`. |
| OWNER UNCLEAR | Plain | The list names another dependent pillar, but Jira has the L2 or the ticket under this initiative. |
| NOT ON LIST | Plain | Jira carries the ask label, but the list has no row for it. |

Jira due dates are not used: dependency tickets rarely set one. The status category of the ticket and the list's need-by date are the slipping signal.

## On the slide

Up to six rows, red and orange first (we-need before asked-of-us), then the rest; the footnote counts the hidden rows and how many of them are flagged. A deck without `--asks` has no asks slide and its intro slide names three pre-read sections, exactly as before.
