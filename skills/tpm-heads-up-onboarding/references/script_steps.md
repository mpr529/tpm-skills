# Reading with scripts (steps 2 and 4)

The steps are in [SKILL.md](../SKILL.md#instructions). The `Jira cache` tab and the Jira tickets' full descriptions are large, and the main agent needs only a few lines of them. So the reads are saved to files and two scripts pick out what the steps need: `scripts/ledger_state.ts` for the state (step 2) and `scripts/elevated_risks.ts` for the Elevated Risks & Issues items (step 4). The rules they apply are the ones in `onboarding_paths.md` (Reading the state, Path F) and `moving_a_raid_log.md` (Elevated risks in Jira); this file says how to run them.

`$WORK` is a new folder for this run (for example from `mktemp -d`). `<skill-dir>` is this skill's folder. `run_script` means running the file with `node` in the host shell (Claude Code: `Bash`; Cursor: `Shell`).

## Step 2: the state

Start one read-only sub-agent (Claude Code: the Agent tool, general-purpose; Cursor: the Task tool) with the brief below, the values filled in, and wait for its answer. It only reads; give it no other work.

> Read the Heads Up spreadsheet `<SPREADSHEET_ID>` with the Google Sheets MCP `get_values`, whole tabs by name: `Ledgers` and `Jira cache`. Never call a tool that changes a spreadsheet. Save each result unchanged as JSON: `<WORK>/ledgers.json` and `<WORK>/jira_cache.json` (if the tool saved a large result to a file for you, copy that file). Then run `node <skill-dir>/scripts/ledger_state.ts --ledgers <WORK>/ledgers.json --jira-cache <WORK>/jira_cache.json <WHO>`, where `<WHO>` is `--key <KEY>`, or for path F `--assignee "<the user's full name>"`. Answer with the script's output unchanged. Do not quote any email address.

The answer, for `--key`, is one line per key, `key · type · name · Jira assignee · state`: the key, its initiative (for a capability), each capability of the initiative with its ledger state, and `Tickets for the elevated-risks check: …` (the initiative and its capabilities not Done in Jira). `(no assignee in Jira)` means it cannot be enrolled until someone is assigned in Jira. For `--assignee`, it is one line per initiative, `key · name · state · missing a ledger: …`, found by the exact name, else through the person's capabilities (say so), else by a partial name; when a partial name matches several people it asks which, and when nothing matches it says to ask for the keys. Exit 2 means a tab is not a `get_values` result or a column is missing: read it again once, then report the error.

## Step 4: elevated risks in Jira

Start one read-only sub-agent with the brief below, after the structure is confirmed. `<KEYS>` is the `Tickets for the elevated-risks check` line from step 2.

> Read these Jira tickets with `jira_batch_get_issues` (Claude Code: `mcp__atlassian__jira_batch_get_issues`; Cursor: the same name on the Atlassian MCP server), asking only for the fields `summary` and `description`, a few dozen keys per call: `<KEYS>`. Never call a tool that changes a ticket. Save each result unchanged as JSON (`<WORK>/jira-1.json`, `<WORK>/jira-2.json`, …; if the tool saved a large result to a file for you, copy that file). Then run `node <skill-dir>/scripts/elevated_risks.ts --app-url "<APP_URL>" --issues <WORK>/jira-1.json [--issues <WORK>/jira-2.json …]`. Answer with the script's output unchanged.

Fill in `<APP_URL>` from `heads_up_config.md`. The answer is JSON: `summary` (`total_items`, `tickets_with_items`, `unreadable`), then one line per ticket with `key`, `summary`, `link` (built from the issue's `self` URL, else the `JIRA_BASE_URL` environment variable, else `null`: give the key alone, and never ask for a URL), `has_section`, `unreadable` (the description is not text, such as an Atlassian Document Format object: say Jira could not be checked for that ticket, never that it has no elevated risks), `items` (the item texts, markup dropped, mentions as names), `sent_by_heads_up` (Risk IDs of lines linking to `APP_URL?risk=`, which Heads Up sent; never import them, name the Risk ID) and `link_only` (links to a register kept elsewhere; offer to read it as a RAID log). Still read each item yourself and leave out pasted overview text or status notes that are not risks, and say so. Exit 2 with an `--app-url` message means `<APP_URL>` was not filled in: fill it in from `heads_up_config.md` and run again without fetching. Any other exit 2 means a file holds no issues: fetch again once, then say Jira could not be checked.

## Without sub-agents or a shell

Where the host cannot start a sub-agent, do the brief's steps yourself and read only the script's output. Where there is no shell either (Claude chat), read the two tabs and the tickets yourself and apply the rules in `onboarding_paths.md` and `moving_a_raid_log.md` by hand.
