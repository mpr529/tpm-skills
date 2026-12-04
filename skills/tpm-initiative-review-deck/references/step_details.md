# Step details

The steps are in [SKILL.md](../SKILL.md#instructions); this file holds the long form of the steps that need it. Names such as `deck_contract.md#jira-fields` point to a section of that file in this folder.

## Step 1: Get the initiative key and the output folder

Both are required input. If either is missing, ask in one message "Which initiative ticket (TPMO-XXXX) should I build the review for, and which Google Drive folder (link) should the deck go in?" and stop until they answer. Take one key and check it matches `^TPMO-\d+$` before it goes into any Drive query; otherwise ask again. Do not pick it from a dashboard, a pillar, or a label. Take the folder id from the link (`https://drive.google.com/drive/folders/<FOLDER_ID>`, optionally ending in `?usp=...`); a link that is not a Drive folder link (a file, a Doc, a shortcut) is not accepted, so ask again. Confirm the folder with the Drive `get_file_metadata` tool: `mimeType` must be `application/vnd.google-apps.folder`, `trashed` false, and `capabilities.canAddChildren` true (a folder you can add to often has `canEdit` false, so do not test `canEdit`). If not, say so and stop. Never fall back to a default folder or My Drive root.

## Step 3: Resolve fields and the link type by name

Call `jira_get_fields` and `jira_get_link_types`. Use the fallback field ids in `deck_contract.md#jira-fields` only when a name is missing or ambiguous, say so in the delivery note, and pass changed ids to the extractor with `--fields`. The changelog moves match fields by display name (`EAP Date`, `GA Date`, `Program Status`, `status`); if the site names them differently, add `eap_name`, `ga_name`, `rag_names` (a list) or `status_name` to the same file. The extractor warns when no changelog entry matched. An L2 is a `Contents` link on the initiative whose inward issue is an Epic.

## Step 5: Set the dates and find the previous deck

`GENERATED` is today's date (`date +%F`). Search the output folder with the Drive search tool (`search_files` on the claude.ai Google Drive connector) for Google Slides files whose title contains `<KEY> Initiative Review` with `FOLDER_ID` as the parent. Decks are titled `<KEY> Initiative Review <YYYY-MM-DD>`; take the newest whose date is strictly before `GENERATED`, ignoring any other title.

- With none, there is no previous review (`PRIOR_DATE` empty).
- Otherwise `PRIOR_DATE` is that deck's date. Call `read_presentation` for it with `fields` `["slides.objectId","slides.pageElements.shape.text.textElements.textRun.content","slides.pageElements.table.tableRows.tableCells.text.textElements.textRun.content"]`, save the result unchanged to `$WORK/prior.json` (it is usually saved to a file for you; otherwise write it unchanged), and run `node <skill-dir>/scripts/prior_review.ts "$WORK/prior.json" > "$WORK/prior_rows.json"` to read the focus rows the leads committed to. Read that file (it is short): Step 7 fills `prior.rows` and the carried `next` rows from it, and the trace check reads it too. If that exits 4, treat the deck as having no focus slide, tell the user, and continue without a prior review.

## Step 6: Extract the Jira facts

```bash
node <skill-dir>/scripts/extract_jira.ts --initiative-key <KEY> --generated <GENERATED> [--prior-date <PRIOR_DATE>] [--fields fields.json] --out "$WORK/extract.json" <result files>
```

Exit 3 lists missing keys: fetch them and run again. Exit 2 means the input is not usable: fix it or stop. Read `extract.json`: capabilities, `baseline_date`, and `signals`. Keep each `extract_jira: warning:` line for the delivery note; a retired-heading warning names the ticket and the heading the TPM should rename in Jira.

**Cross-team asks (optional).** Do this when the user wants the asks slide or gives the asks list link. Read the `Asks` tab of the P&T Pillar to Pillar Asks List (`11qE_BugVS6ao2hIgr6GsItBhmIJwr4o7SHCq-uDUzd8`, or the sheet the user names) with `get_values` (Claude Code: `mcp__google-sheets__get_values`; Cursor: `get_values` on the Google Sheets MCP server) and the range `Asks`, and save the result unchanged to `$WORK/asks_tab.json`; if it came back inline, write it unchanged, never retyped. The initiative's pillar and the teams that work on it decide which asks are "asked of us": if the user has not named them, ask once, in one message, and ask in the same message whether their pillar tags its asks with a Jira label (for example `df-ask`). There is no default label. Then list the tickets to check:

**Heads Up risks (optional, after Step 6).** Follow `heads_up.md`: read the Heads Up `Ledgers` and `Risks` tabs with `get_values` (see Requirements for the tool names), save each unchanged (blocks of one tab as several files), and run `node <skill-dir>/scripts/heads_up.ts --l1-key <KEY> --app-url "<APP_URL>" --ledgers "$WORK/ledgers.json" --risks "$WORK/risks.json" --out "$WORK/heads_up.json"`. If the Sheets MCP is missing, a read fails, or the script exits 2, say so and continue without it. If it reports the initiative is not enrolled, keep `heads_up.json` anyway: the deck then says so. Never write to the ledger. In Step 7, set `heads_up` on every theme and every `why` entry from `open_risks` as `heads_up.md#writing-the-matches` says; ones with no match become yellow gaps, which the leads resolve.

```bash
node <skill-dir>/scripts/extract_asks.ts --extract "$WORK/extract.json" --asks "$WORK/asks_tab.json" --pillar "<PILLAR>" [--teams "<TEAM>,<TEAM>"] [--label <LABEL>] --list-tickets
```

Fetch the printed `keys` with `jira_batch_get_issues` (Claude Code: `mcp__atlassian__jira_batch_get_issues`; Cursor: the same name on the Atlassian MCP server; fields `summary`, `status`, `labels`, `issuelinks`) and, with a label, run the printed `jql` with `jira_search_issues` (Claude Code: `mcp__atlassian__jira_search_issues`; Cursor: the same name; same fields). Save each result unchanged, then run the same command without `--list-tickets`, adding `--jira <result files> --sheet-url <asks list link> --out "$WORK/asks.json"`. Exit 2 means the tab or an input is not usable: say why and build the deck without `--asks`. Keep each `extract_asks: warning:` line for the delivery note. What each flag means is in `cross_team_asks.md`.

## Step 7: Write the authored file

When `extract.json` has `groups`, the L1 sets the grouping. Leave `groups` out of `review.json`, write only the Slipped status bullet, write `group_status` (a Landing and a Watch for each group), and report each group warning from Step 6 so the TPM can fix the label or the L1 line in Jira.

When `review.json` is written, run the trace check in `trace_check.md`: `trace_items.ts` writes `trace.json`, one sub-agent checks every item against its facts, and you fix or delete what it reports, then check the changed items once more. Build in Step 8 only after that.

## Step 8: Build the Slides requests

```bash
node <skill-dir>/scripts/slides_requests.ts --extract "$WORK/extract.json" --authored "$WORK/review.json" [--asks "$WORK/asks.json"] --out-dir "$WORK/slides" [--heads-up "$WORK/heads_up.json"]
```

- If it exits 1, fix each `slides_requests:` line in `review.json` and run it again. A line that starts with `asks` (not `ask_points` or `ask_short`) means `asks.json` is wrong, not `review.json`: rerun `extract_asks.ts` for this initiative, or build without `--asks`. For a `heads_up.` line, the data is wrong, not `review.json`: rerun `heads_up.ts` for this initiative (a `heads_up.json` left from another one has the wrong `l1_key`), or build without `--heads-up`. Do not edit the script to get past a validation error.
- Do not write Slides requests by hand and do not build the deck from another library.
- Keep the slide list and the `warning` lines it prints for the delivery note.

## Step 9: Confirm, then create the deck

Tell the user the deck title (`title` in `$WORK/slides/plan.json`, `<KEY> Initiative Review <GENERATED>`) and its slide count. If the folder search showed a deck with that title, say so and that this run adds another file and never replaces it. Ask "Create this Google Slides deck in <folder name>?" (name the folder from the metadata in Step 1) and wait for a yes. Then follow `slides_flow.md` with `parentId` `FOLDER_ID`: create the empty deck, start one sub-agent per three slides to send and check the batches, record each answer in the checklist, redo any slide that failed, send `order.json`, add the speaker notes (step 7 of the flow, including the slide named in `$WORK/slides/speaker-notes.json`, with that file's `text`; these notes tell leads how to clear the template material), and delete the starting slide. Do not open the batch files in the main agent.

## Step 10: Report

Give the Google Slides link, one line per slide from the checklist (verified, thumbnail viewed, anything fixed), the trace check counts (items checked; fixed, deleted, kept), the key and date in the file name, whether a previous deck (with its date) was used, any health that is unset, whether Heads Up was read (open risks, how many raised to L1, and any not shown), stale status updates, each `extract_jira: warning:` line, each `extract_asks: warning:` line, with an asks slide each flag shown and its meaning (`flag_meanings` in `asks.json`) and the labelled tickets missing from the list, the Roboto-for-Adelle-Sans swap, and a reminder that every yellow item (bracketed boxes and the "draft from Jira" lines) is for the leads to resolve before the review, and that saying "finalize the deck" with its link clears the yellow and the template material afterwards. Say a slide was viewed only when its thumbnail was opened in this run.

## Finalize

For a deck whose leads say it is ready ("finalize the deck", "run cleanup"). The deck marks every open item with a pale yellow fill and a purple `TO DO` tag. Finalize clears all of it in one pass; the leads do not clear anything by hand. Asking for it is the go-ahead: no second confirmation.

1. **Read the deck.** Call `read_presentation` with the deck id and field mask `title,slides.objectId,slides.pageElements.objectId,slides.pageElements.shape.shapeProperties,slides.pageElements.shape.text.textElements.textRun.content,slides.pageElements.table.tableRows.tableCells.tableCellProperties,slides.pageElements.table.tableRows.tableCells.text.textElements.textRun.content`. Save the result to `$WORK/deck.json` unchanged.
2. **Build the cleanup.** Run `node <skill-dir>/scripts/finalize_deck.ts --deck "$WORK/deck.json" --out "$WORK/cleanup.json"`. It first checks the deck is an initiative review deck (title `<KEY> Initiative Review <date>` and the footer marker); if not it exits 4 and changes nothing, so stop and tell the user. Otherwise it clears the yellow on drafted boxes and cells (white fill, no dashed outline), drops every `TO DO` tag and the "confirm or delete" line while leaving the text, deletes the intro "Before you send" note, and replaces the template wording (the footer clause, the "· draft" column labels). Bracketed text is never cleared or deleted, and its box stays yellow so an unanswered placeholder does not look finished. Say in one line what it is about to change (its first output line) before step 3; this is a heads-up, not a question.
3. **Apply.** Send `$WORK/cleanup.json` as one `update_presentation` call to that deck.
4. **Report what was uncertain, in your reply, not in the deck.** Read the script's output and give the user two short lists: what was cleared without a sign-off (drafts that still carried the "confirm or delete" tag, and drafted table cells), and what is left for a lead (bracketed text, still yellow). Run the script again with `--strict` on a fresh read; exit 3 means bracketed text remains. Report the link, and say a slide was viewed only when its thumbnail was opened in this run.
