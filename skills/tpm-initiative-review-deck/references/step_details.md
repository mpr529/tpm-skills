# Step details

The steps are in [SKILL.md](../SKILL.md#instructions); this file holds the long form of every step, the fetch sub-agent, finalize mode, the full quality rules, and troubleshooting. Names such as `deck_contract.md#jira-fields` point to a section of that file in this folder.

## Step 1: Get the initiative key and the output folder

Both are required input. If either is missing, ask in one message "Which initiative ticket (TPMO-XXXX) should I build the review for, and which Google Drive folder (link) should the deck go in?" and stop until they answer. Take one key and check it matches `^TPMO-\d+$` before it goes into any Drive query; otherwise ask again. Do not pick it from a dashboard, a pillar, or a label. Take the folder id from the link (`https://drive.google.com/drive/folders/<FOLDER_ID>`, optionally ending in `?usp=...`); a link that is not a Drive folder link (a file, a Doc, a shortcut) is not accepted, so ask again. Confirm the folder with the Drive `get_file_metadata` tool: `mimeType` must be `application/vnd.google-apps.folder`, `trashed` false, and `capabilities.canAddChildren` true (a folder you can add to often has `canEdit` false, so do not test `canEdit`). If not, say so and stop. Never fall back to a default folder or My Drive root.

## Step 2: Confirm it is an Initiative

Fetch the key with `jira_batch_get_issues`. If it is not an Initiative, say what it is and stop; do not walk up or down.

## Step 3: Resolve fields and the link type by name

Call `jira_get_fields` and `jira_get_link_types`. Use the fallback field ids in `deck_contract.md#jira-fields` only when a name is missing or ambiguous, say so in the delivery note, and pass changed ids to the extractor with `--fields`. The changelog moves match fields by display name (`EAP Date`, `GA Date`, `Program Status`, `status`); if the site names them differently, add `eap_name`, `ga_name`, `rag_names` (a list) or `status_name` to the same file. The extractor warns when no changelog entry matched. An L2 is a `Contents` link on the initiative whose inward issue is an Epic.

## Step 4: Fetch the initiative and its L2 epics together

Call `jira_batch_get_issues` once with the initiative key plus every L2 key, `expand: "changelog"`, and the fields in `deck_contract.md#jira-fields`. With the changelog this result is large, so the fetch sub-agent ([Fetch sub-agent](#fetch-sub-agent)) makes the call and saves the result to `$WORK/jira-01.json`; it answers with the path and any failed keys, and the issues never enter this context. Never retype Jira data. Check the failed keys (see Troubleshooting): fetch just those again, in smaller batches, through the same sub-agent, and pass every result file to the extractor in Step 6.

## Fetch sub-agent

Steps 4 and 6 each read something whose result must reach a script byte for byte: the Jira batch with changelog (and any retry for failed keys), the `Asks` tab and its dependency tickets, and the Heads Up `Ledgers` and `Risks` tabs. The host often saves a large result to a file, but when it comes back inline the main agent has to write it out unchanged, which puts the whole result through its context twice and invites a retyped value. A fetch sub-agent makes the call, saves the result, and answers with one line per file, so the main agent only passes paths to the scripts. Step 5's previous deck read may go through it too.

Start one sub-agent (Claude Code: the Agent tool, general-purpose; Cursor: the Task tool) per step, with every call for that step in one brief; the asks reads and the Heads Up reads have no order between them, so they may run as two sub-agents at once. Wait for the answers.

> You fetch data for the initiative review skill and save each result to a file unchanged. Read only: never call a tool that creates, edits, moves, or deletes anything in Jira, Drive, Sheets or Slides. Your calls, in order: `<one line per call: tool, arguments, and the file path to save to>`. For each call:
>
> 1. Make the call. If the host saved the result to a file for you, copy that file to the path (`cp`). Otherwise write the result text to the path exactly as it was returned, with the host's file-write tool: do not retype, reformat, summarize, trim or wrap it.
> 2. Check the file parses: `node -e 'JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"))' <path>`. If it does not, make the call once more and save it again.
> 3. For a Jira call, note every key the result lists under `failed`, or that the error names.
>
> Never read OAuth tokens, the Keychain, `state.vscdb` or the `.google_workspace_mcp` folder, or call a REST API yourself. Answer with one line per call and nothing else: `<path>: saved; <bytes> bytes; failed: <keys or none>`, or `<path>: not saved: <error>`.

Record each line. A `not saved` line means that source failed: for the Jira batch, make the call yourself once (below), and stop as Troubleshooting says if it still fails; for the asks or Heads Up part, continue without it and say so. A `failed:` list for Jira: send the sub-agent a brief for just those keys, in smaller batches, once; keys still failing go in the delivery note. The extractor's exit 3 lists any key still missing.

**No sub-agents.** Make each call yourself. Use the saved result file; if the result came back inline, write it unchanged to the path, never retyped, and check it parses as above.

## Step 5: Set the dates and find the previous deck

`GENERATED` is today's date (`date +%F`). Search the output folder with the Drive search tool (`search_files` on the claude.ai Google Drive connector) for Google Slides files whose title contains `<KEY> Initiative Review` with `FOLDER_ID` as the parent. Decks are titled `<KEY> Initiative Review <YYYY-MM-DD>`; take the newest whose date is strictly before `GENERATED`, ignoring any other title.

- With none, there is no previous review (`PRIOR_DATE` empty).
- Otherwise `PRIOR_DATE` is that deck's date. Call `read_presentation` for it with `fields` `["slides.objectId","slides.pageElements.shape.text.textElements.textRun.content","slides.pageElements.table.tableRows.tableCells.text.textElements.textRun.content"]`, save the result unchanged to `$WORK/prior.json` (it is usually saved to a file for you; otherwise write it unchanged, or have the fetch sub-agent save it), and run `node <skill-dir>/scripts/prior_review.ts "$WORK/prior.json" > "$WORK/prior_rows.json"` to read the focus rows the leads committed to. Read that file (it is short): Step 7 fills `prior.rows` and the carried `next` rows from it, and the trace check reads it too. If that exits 4, treat the deck as having no focus slide, tell the user, and continue without a prior review.

## Step 6: Extract the Jira facts

```bash
node <skill-dir>/scripts/extract_jira.ts --initiative-key <KEY> --generated <GENERATED> [--prior-date <PRIOR_DATE>] [--fields fields.json] --out "$WORK/extract.json" <result files>
```

Exit 3 lists missing keys: fetch them and run again. Exit 2 means the input is not usable: fix it or stop. Read `extract.json`: capabilities, `baseline_date`, and `signals`. Keep each `extract_jira: warning:` line for the delivery note; a retired-heading warning names the ticket and the heading the TPM should rename in Jira. Two optional parts follow. Never write to the asks list or the Heads Up ledger.

**Cross-team asks (optional).** Do this when the user wants the asks slide or gives the asks list link. The initiative's pillar and the teams that work on it decide which asks are "asked of us": if the user has not named them, ask once, in one message, and ask in the same message whether their pillar tags its asks with a Jira label (for example `df-ask`). There is no default label. Have the fetch sub-agent read the `Asks` tab of the P&T Pillar to Pillar Asks List (`11qE_BugVS6ao2hIgr6GsItBhmIJwr4o7SHCq-uDUzd8`, or the sheet the user names) with `get_values` (Claude Code: `mcp__google-sheets__get_values`; Cursor: `get_values` on the Google Sheets MCP server) and the range `Asks`, saved to `$WORK/asks_tab.json`. Then list the tickets to check:

```bash
node <skill-dir>/scripts/extract_asks.ts --extract "$WORK/extract.json" --asks "$WORK/asks_tab.json" --pillar "<PILLAR>" [--teams "<TEAM>,<TEAM>"] [--label <LABEL>] --list-tickets
```

Have the fetch sub-agent fetch the printed `keys` with `jira_batch_get_issues` (Claude Code: `mcp__atlassian__jira_batch_get_issues`; Cursor: the same name on the Atlassian MCP server; fields `summary`, `status`, `labels`, `issuelinks`) and, with a label, run the printed `jql` with `jira_search_issues` (Claude Code: `mcp__atlassian__jira_search_issues`; Cursor: the same name; same fields), each saved to its own file. Then run the same command without `--list-tickets`, adding `--jira <result files> --sheet-url <asks list link> --out "$WORK/asks.json"`. Exit 2 means the tab or an input is not usable: say why and build the deck without `--asks`. Keep each `extract_asks: warning:` line for the delivery note. What each flag means is in `cross_team_asks.md`.

**Heads Up risks (optional).** Follow `heads_up.md`: have the fetch sub-agent read the Heads Up `Ledgers` and `Risks` tabs with `get_values` (tool names as above) and save each to a file (blocks of one tab as several files), then run `node <skill-dir>/scripts/heads_up.ts --l1-key <KEY> --app-url "<APP_URL>" --ledgers "$WORK/ledgers.json" --risks "$WORK/risks.json" --out "$WORK/heads_up.json"`. If the Sheets MCP is missing, a read fails, or the script exits 2, say so and continue without it. If it reports the initiative is not enrolled, keep `heads_up.json` anyway: the deck then says so. In Step 7, set `heads_up` on every theme and every `why` entry from `open_risks` as `heads_up.md#writing-the-matches` says; ones with no match become yellow gaps, which the leads resolve.

## Step 7: Write the authored file

Write `$WORK/review.json` in the shape of `review_data_format.md`, following `authoring_guide.md`. Every sentence must trace to Jira content or `signals`. Leave the leads' own answers as placeholders.

When `extract.json` has `groups`, the L1 sets the grouping. Leave `groups` out of `review.json`, write only the Slipped status bullet, write `group_status` (a Landing and a Watch for each group), and report each group warning from Step 6 so the TPM can fix the label or the L1 line in Jira.

If a prior review exists, fill `prior.rows` from `$WORK/prior_rows.json` and set each `outcome` from Jira evidence only; use `[Confirm]` when Jira shows none. With `asks.json`, also write `ask_points` as the guide says.

When `review.json` is written, run the trace check in `trace_check.md`: `trace_items.ts` writes `trace.json`, one sub-agent checks every item against its facts, and you fix or delete what it reports, then check the changed items once more. Where the host has no sub-agents, run the in-context check that file describes instead. Build in Step 8 only after that.

## Step 8: Build the Slides requests

```bash
node <skill-dir>/scripts/slides_requests.ts --extract "$WORK/extract.json" --authored "$WORK/review.json" [--asks "$WORK/asks.json"] --out-dir "$WORK/slides" [--heads-up "$WORK/heads_up.json"]
```

- If it exits 1, fix each `slides_requests:` line in `review.json` and run it again. A line that starts with `asks` (not `ask_points` or `ask_short`) means `asks.json` is wrong, not `review.json`: rerun `extract_asks.ts` for this initiative, or build without `--asks`. For a `heads_up.` line, the data is wrong, not `review.json`: rerun `heads_up.ts` for this initiative (a `heads_up.json` left from another one has the wrong `l1_key`), or build without `--heads-up`. Do not edit the script to get past a validation error.
- Do not write Slides requests by hand and do not build the deck from another library.
- Keep the slide list and the `warning` lines it prints for the delivery note.

## Step 9: Confirm, then create the deck

Tell the user the deck title (`title` in `$WORK/slides/plan.json`, `<KEY> Initiative Review <GENERATED>`) and its slide count. If the folder search showed a deck with that title, say so and that this run adds another file and never replaces it. Ask "Create this Google Slides deck in <folder name>?" (name the folder from the metadata in Step 1) and wait for a yes. Then follow `slides_flow.md` with `parentId` `FOLDER_ID`: create the empty deck, start one sub-agent per three slides to send and check the batches, record each answer in the checklist, redo any slide that failed, send `order.json`, add the speaker notes (step 7 of the flow, including the slide named in `$WORK/slides/speaker-notes.json`, with that file's `text`; these notes tell leads how to clear the template material), delete the starting slide, and confirm the final order with `check_order.ts` (step 9 of the flow). Do not open the batch files in the main agent.

## Step 10: Report

Give the Google Slides link, one line per slide from the checklist (verified, thumbnail viewed, anything fixed), the order check result, the trace check counts (items checked; fixed, deleted, kept; and whether it ran in a sub-agent or in this context), the key and date in the file name, whether a previous deck (with its date) was used, any health that is unset, whether Heads Up was read (open risks, how many raised to L1, and any not shown), stale status updates, each `extract_jira: warning:` line, each `extract_asks: warning:` line, with an asks slide each flag shown and its meaning (`flag_meanings` in `asks.json`) and the labelled tickets missing from the list, the Roboto-for-Adelle-Sans swap, and a reminder that every yellow item (bracketed boxes and the "draft from Jira" lines) is for the leads to resolve before the review, and that saying "finalize the deck" with its link clears the yellow and the template material afterwards. Say a slide was viewed only when its thumbnail was opened in this run.

## Checking the slide order

Step 9 of the Main agent steps in `slides_flow.md`, after the starting slide is deleted.

One `read_presentation` with `fields` `["slides.objectId"]`, saved unchanged to `$WORK/order_read.json`, then `node <skill-dir>/scripts/check_order.ts --plan "$WORK/slides/plan.json" --deck "$WORK/order_read.json"`. Exit 0 means the deck holds exactly the slides in the plan, in plan order; put its line in the checklist. On exit 3, act on each line it prints, then read and check once more:

- **`is where slide N belongs`:** send `order.json` again, unchanged (or the trimmed list from step 6); it is safe to send again.
- **`missing slide`:** a slide step 5 gave up on; report it, and do not send `order.json` with its entry.
- **`extra slide`:** a starting slide step 8 missed is deleted as in step 8; any other extra slide is not from this run, so report it and leave it.

If the second check still fails, report its lines. Exit 2 means the read was not saved as returned: read again.

## Finalize

For a deck whose leads say it is ready ("finalize the deck", "run cleanup"). The deck marks every open item with a pale yellow fill and a purple `TO DO` tag. Finalize clears all of it in one pass; the leads do not clear anything by hand. Asking for it is the go-ahead: no second confirmation. It edits only the deck the user named, and only with the requests `finalize_deck.ts` writes.

`finalize_deck.ts` first checks the deck is an initiative review deck (title `<KEY> Initiative Review <date>` and the footer marker); if not it exits 4 and changes nothing. Otherwise it clears the yellow on drafted boxes and cells (white fill, no dashed outline), drops every `TO DO` tag and the "confirm or delete" line while leaving the text, deletes the intro "Before you send" note, and replaces the template wording (the footer clause, the "· draft" column labels). Bracketed text is never cleared or deleted, and its box stays yellow so an unanswered placeholder does not look finished.

The read finalize needs carries every shape's `shapeProperties` and every cell's `tableCellProperties`, so it is far larger than the text alone. One sub-agent reads, cleans up, and checks, and the main agent sees only its answer.

1. **Say what will change**, in one line, before starting: the yellow fill and `TO DO` tags go, the intro note is deleted, the template wording is replaced, and bracketed text stays yellow. This is a heads-up, not a question.
2. **Start one sub-agent** (Claude Code: the Agent tool, general-purpose; Cursor: the Task tool) with the brief below, and wait for its answer.
3. **Report what was uncertain, in your reply, not in the deck**, from the answer: what was cleared without a sign-off (drafts that still carried the "confirm or delete" tag, and drafted table cells), and what is left for a lead (bracketed text, still yellow). A `recheck` line whose counts are not 0 item(s) and 0 intro note(s) means part of the cleanup did not land: say which, and that asking to finalize again is safe (it builds from a fresh read); never resend the old `cleanup.json`. Recheck exit 3 means bracketed text remains, which the leads may intend. On `not a review deck`, stop and tell the user. Report the link, and say a slide was viewed only when its thumbnail was opened in this run.

> You finalize Google Slides deck `<presentationId>` for the initiative review skill. The script is `<skill-dir>/scripts/finalize_deck.ts`; write your files in `<WORK>/finalize/`.
>
> 1. Call `read_presentation` with the deck id and `fields` `title,slides.objectId,slides.pageElements.objectId,slides.pageElements.shape.shapeProperties,slides.pageElements.shape.text.textElements.textRun.content,slides.pageElements.table.tableRows.tableCells.tableCellProperties,slides.pageElements.table.tableRows.tableCells.text.textElements.textRun.content`. Save the result unchanged to `<WORK>/finalize/deck.json` (if it was saved to a file for you, copy that file).
> 2. Run `node <script> --deck <WORK>/finalize/deck.json --out <WORK>/finalize/cleanup.json`. On exit 4, send nothing and answer `not a review deck: <its error line>`. On exit 2, send nothing and answer `bad read: <its error line>`.
> 3. Call `update_presentation` once with the deck id and the JSON array in `cleanup.json` as `requests`, exactly as written: do not edit, reformat, split, reorder or retype it, and do not write a request yourself. If the call fails, quote the error and do not send it again. If you did not see the result, go on to step 4 and do not send it again.
> 4. Read the deck again with the same fields into `<WORK>/finalize/deck-after.json` and run `node <script> --deck <WORK>/finalize/deck-after.json --strict`.
>
> Never read OAuth tokens, the Keychain, `state.vscdb` or the `.google_workspace_mcp` folder, call Google's REST API yourself, or change the deck except by sending `cleanup.json`. Answer with these lines and nothing else: `summary: <first output line of step 2>`; `sent: yes` or `sent: no: <error>`; `cleared without a sign-off:` followed by the step 2 lines under that heading, or `none`; `left for a lead:` followed by the step 4 lines under "Left for a lead", or `none`; `recheck: exit <code>; <first output line of step 4>`.

**No sub-agents.** Do the brief's steps 1 to 4 yourself: read the deck to `$WORK/deck.json`, run `finalize_deck.ts` with `--out "$WORK/cleanup.json"`, send `cleanup.json` as one `update_presentation` call, read the deck again and run the script with `--strict` on that read, then report as in step 3.

## Quality rule details

The full text of the quality rules that [SKILL.md](../SKILL.md#quality-rules) states in short, numbered the same way.

1. No Jira key, output folder link, Jira access, or Drive and Slides MCP means no deck.
2. Every request sent to Slides comes from a file `scripts/slides_requests.ts` wrote (`batch-NN.json`, `order.json`), sent unchanged; every slide passes `verify_slide.ts`, and the final order passes `check_order.ts`. No hand-written requests, no hand edits to the deck.
3. The file name and the Drive title are `<KEY> Initiative Review <YYYY-MM-DD>` (the generation date), and every slide footer shows the key and that date.
4. Health text is the stored Program Status RAG; unset shows "–". The initiative pill is its own RAG, else the worst in-progress capability, marked "(computed)".
5. Every Critical or At Risk capability has a `why` with tags from the fixed list and text drawn from its status update, blockers or risks. On Track and other capabilities get no `why`.
6. Every Jira key on a slide links to its issue when the extract has a `jira_base_url`, including short-list numbers that are tickets in this deck and the theme reference lines. Each drafted sentence restates one Jira source and never joins facts from two issues.
7. Slide 1 is the fixed "How to use this deck" slide and is never edited per initiative. "Moved since" starts at the previous deck's date, or 14 days before the generation date.
8. The last-review slide appears only when a previous deck was found. A prior outcome other than `[Confirm]` cites Jira evidence in `happened`; `Dropped` is never inferred.
9. A row that is Not done carries into the next-2-weeks rows with its `carried` count increased by one.
10. Draft content is labeled "draft from Jira"; placeholders for the leads stay in brackets. Do not invent a risk, theme, owner or date.
11. The deck uses only the Workiva palette; `scripts/slides_requests.ts` enforces it.
12. The asks slide shows only what `scripts/extract_asks.ts` read from the asks list and Jira; every red or orange ask has an `ask_points` talking point.
13. Jira, sheet and deck results reach the scripts as saved files, never retyped; finalize sends only the `cleanup.json` that `finalize_deck.ts` wrote and re-checks the deck afterwards.

## Troubleshooting

- **The Atlassian, Drive or Slides MCP is missing, or a Jira call fails:** stop and tell the user; there is no PPTX fallback. Do not build a deck from `tests/fixtures/` or data left over from an earlier run.
- **The key or the folder is missing:** ask for both in one message and stop until they answer (Step 1).
- **A sub-agent reports a `verify_slide` problem or a bad thumbnail:** for a copy mistake, delete the slide and resend the unchanged batch; for a wrong batch, fix the data and rebuild, and stop if any other batch changes (`slides_flow.md#main-agent` step 5); never patch elements.
- **`check_order.ts` exits 3:** follow `slides_flow.md#main-agent` step 9.
- **`failed` in the Jira result lists an issue** (for example "Jira authentication failed"): fetch just those keys again in smaller batches and pass every result file to the extractor in Step 6.
- **The fetch sub-agent answers `not saved`, or no sub-agent is available:** for the Jira batch, make the call yourself as [Fetch sub-agent](#fetch-sub-agent) says, and stop if it still fails; for the asks or Heads Up part, continue without it and say so.
- **A script exits non-zero** (`extract_jira.ts` 2 or 3, `extract_asks.ts` 2, `heads_up.ts` 2, `slides_requests.ts` 1): the fix is in Step 6 and Step 8 above. For a failed asks or Heads Up part, continue without it and say so.
- **`finalize_deck.ts` exits 4:** the file is not an initiative review deck; stop.
- **A tool call returns an error:** report it; never build on invalid data.
