# Querying the ledger (steps 2 to 4)

The steps are in [SKILL.md](../SKILL.md#instructions). Instead of reading the whole `Risks` tab into the conversation and working out Priority, update due, raised to L1 and the order by hand, save the tabs to files and let `scripts/query_risks.ts` apply `computed_rules.md` (with today in America/Chicago). It prints the counts and the 10 most urgent rows; the main agent formats the answer.

`$WORK` is a new folder for this run (for example from `mktemp -d`). `<skill-dir>` is this skill's folder. `run_script` means running the file with `node` in the host shell (Claude Code: `Bash`; Cursor: `Shell`).

## Save the tabs

With `get_values` on the Heads Up spreadsheet, by sheet name and the whole tab, never a fixed range such as `A1:AH1000`: `Ledgers` to `$WORK/ledgers.json`, then `Risks` to `$WORK/risks-1.json`. Compare the rows you got with the tab's row count from `get_spreadsheet`; if the tab has more, read the rest in blocks of 1,000 rows (`Risks!A1001:AZ2000`, …) to `risks-2.json`, and so on. Save each result unchanged (a large result the host already saved to a file can be copied). Read `Jira cache` to `$WORK/jira_cache.json` when the key is not on a live ledger, or the question covers more than one initiative or is company-wide.

## Run the query

```bash
node <skill-dir>/scripts/query_risks.ts --ledgers "$WORK/ledgers.json" --risks "$WORK/risks-1.json" [--risks "$WORK/risks-2.json" …] [--jira-cache "$WORK/jira_cache.json"] --app-url "<APP_URL>" <SCOPE> [--only <filter> …]
```

| Question | `<SCOPE>` |
| --- | --- |
| an initiative (the app's L1 view: its own risks plus its raised capability risks) | `--initiative TPMO-9001` |
| every risk in an initiative, all capabilities | `--initiative TPMO-9001 --all-capabilities` |
| a capability, or the L1's own list | `--capability TPMO-9002` |
| one or more risks | `--risk R-0042` |
| several initiatives | `--initiative TPMO-9001 --initiative TPMO-9010` |
| company-wide | `--company` |

Filters, repeatable, all must hold: `open`, `raised` (raised to L1), `materialized`, `update-due`, `no-next-step`, `high`. Add `--include-demo` only when the user asks about `DEMO-` initiatives; `--limit N` changes the 10 rows shown. Exit 2 means a file is not a `get_values` result or a column is missing: read that tab again once, then report the error.

## Read the answer

One JSON object, one line per field and one per risk:

- `counts`: `matched`, and among the open ones `raised_to_l1`, `materialized`, `high`, `update_due`, `no_next_step`. Lead the answer with the count that fits the question.
- `left_out`: soft-deleted rows, rows on an archived or missing ledger, and `DEMO-` rows. Say what you left out when it is not obvious.
- `risks`: the `shown` most urgent, already in the app's order, each with `link`, `title`, `status`, `priority`, `materialized` and `raised` (with `materialized_days` and `raised_days`), `impact`, `source`, `owners` (names, never emails), `description` (one short line), `next_step` (`none` when blank) or `outcome` on a Closed risk, and `days_over` when update due. Show more than `shown` only if asked, and give the total from `counts.matched`.
- `no_ledger`: each key in the scope with no live ledger and its state (and `total` per state). For several initiatives or company-wide, it lists everything in the Jira cache with no ledger. A state of `No ledger (read the Jira cache tab …)` means run again with `--jira-cache`.
- `undated`: open risks whose `last_updated` is blank or not a date. Their update-due check was skipped and they sort last in their group; name them and say their last update could not be read.
- `not_on_risks_tab`: a risk ID that is not there. Say you cannot find it.
- `risks_tab_rows`: rows received, header included. If that is fewer than the tab's row count, say the Risks tab could not be read in full.

## When to use a sub-agent

A single risk (`R-0042`), one capability or one initiative needs none: save the tabs and run the query yourself. For a question about several initiatives or company-wide, start one sub-agent (Claude Code: the Agent tool, general-purpose; Cursor: the Task tool) so the tab reads stay out of the conversation. It only reads; give it no other work. Wait for its answer.

> Read the Heads Up spreadsheet `<SPREADSHEET_ID>` with the Google Sheets MCP (`get_spreadsheet`, `get_values`); never call a tool that changes it. Save `Ledgers`, `Risks` (whole tab by sheet name; if `get_spreadsheet` shows more rows than you got, read the rest in blocks of 1,000 rows) and `Jira cache` unchanged as JSON in `<WORK>/` (`ledgers.json`, `risks-1.json`, `risks-2.json` …, `jira_cache.json`). Then run `node <skill-dir>/scripts/query_risks.ts --ledgers <WORK>/ledgers.json --risks <WORK>/risks-1.json [--risks … for each block] --jira-cache <WORK>/jira_cache.json --app-url "<APP_URL>" <SCOPE AND FILTERS>`. Answer with the script's output unchanged, then one line: `Risks rows: <received> of <row count>`. Do not quote any email address.

## Without sub-agents or a shell

Where the host cannot start a sub-agent, do the brief's steps yourself. Where there is no shell (Claude chat), read the tabs yourself and compute Priority, update due, no next step, raised to L1 and the order exactly as `computed_rules.md` says, with today in America/Chicago.
