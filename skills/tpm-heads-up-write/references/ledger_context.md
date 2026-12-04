# Reading the ledger and the inbox (steps 4 and 5)

The steps are in [SKILL.md](../SKILL.md#instructions). The whole `Risks` tab and all of `Drafts!A:W` are large, and the main agent needs only the rows on the target ledgers. So a read-only sub-agent saves both tabs to files, and `scripts/ledger_context.ts` prints two short lists for those ledgers: the live risks and the pending drafts. The main agent still decides new or change, against those few rows.

`$WORK` is a new folder for this run (for example from `mktemp -d`). `<skill-dir>` is this skill's folder. `run_script` means running the file with `node` in the host shell (Claude Code: `Bash`; Cursor: `Shell`).

## Start the reader

After step 3, start one sub-agent (Claude Code: the Agent tool, general-purpose; Cursor: the Task tool) with the brief below, the values filled in. It only reads; give it no write tool and no other work. Wait for its answer.

> Read two tabs with the Google Sheets MCP `get_values` and save each result unchanged as JSON (if the tool saved a large result to a file for you, copy that file). Never call a tool that changes a spreadsheet.
>
> 1. Heads Up ledger `<SPREADSHEET_ID>`: call `get_spreadsheet` for the `Risks` sheet's row count, then `get_values` with the range `Risks` (the sheet name alone, never a fixed range). If you got fewer rows than the row count and the tab has more data, read the rest in blocks of 1,000 rows (`Risks!A1001:AZ2000`, and so on). Save the blocks as `<WORK>/risks-1.json`, `<WORK>/risks-2.json`, …
> 2. Agent inbox `<INBOX_SPREADSHEET_ID>`: `get_values` with the range `Drafts!A:W`. Save it as `<WORK>/drafts.json`.
> 3. Run `node <skill-dir>/scripts/ledger_context.ts --risks <WORK>/risks-1.json [--risks <WORK>/risks-2.json …] --drafts <WORK>/drafts.json <TARGETS> --me <PROPOSED_BY>`, where `<TARGETS>` is one `--ledger <KEY>` per target ledger and one `--risk <R-ID>` per bare risk ID the user named.
>
> Answer with the script's output unchanged, then one last line: `Risks rows: <received> of <row count>; complete: yes|no`. Do not quote any email address.

## Use the answer

- **Incomplete read:** if the last line says `complete: no`, say so in the plan: a missed risk means a duplicate draft.
- **A named risk ID** prints `R-0042 is on ledger TPMO-9002.`, or that it is not on the Risks tab or is deleted: then say so and stop, since Heads Up would refuse the draft. Check that ledger against your Ledgers read (step 3); an archived ledger stops the same way.
- **Decide new or change** (step 4) against `Live risks on the target ledger(s)`: one line per risk, `R-ID · ledger · status · title — description`.
- **Pending drafts** (step 5): one line per draft, anyone's, `draft_id · target (ledger) · who · proposed_at · new risk: …` or `change: field: value; …`. `yours` marks the user's own. Do not draft what is already pending.
- **A change that replaces a field** (`next_step_or_outcome`, `owners`, `links`, `description`) needs the risk's current value: run the script again with `--detail R-0042` (the sub-agent's files are still in `$WORK`), which prints every filled field of that risk, untrimmed. Owners there can be emails; never repeat one in chat.
- Exit 2 means a file is not a `get_values` result or a column is missing: re-read that tab once; if it fails again, stop and report the error.

## Without sub-agents or a shell

Where the host cannot start a sub-agent, do the brief's three steps yourself and read only the script's output. Where there is no shell either (Claude chat), read the tabs yourself and apply the same rules by hand: skip rows with `deleted_on` set, keep the target ledgers' rows, and treat a draft as pending when `resolved_on` is blank, `withdrawn` is not `TRUE` and `proposed_at` is within 14 days, mapping an `R-` target to its ledger through its risk's `tracker_key`.
