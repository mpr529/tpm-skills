# Source sub-agents

The agent instructions are in [SKILL.md](../SKILL.md). This file holds the briefs for the read-only sub-agents that read the long sources (prep meeting transcripts and the board update deck) so the main agent keeps only short tables, and for the trace check that a fresh reader runs on each drafted key topic. Names such as `data_sources.md#prep-meetings` point to a section of that file in this folder.

A prep meeting transcript runs to tens of KB, a pillar often holds several meetings, and the board deck's `read_slide_page` results and thumbnails are large. Read in the main agent, they fill its context before the deck is built. Each sub-agent reads one source in full and answers with rows that carry their timestamps or slide numbers, so nothing is lost and the TPM can check any row.

**Starting a sub-agent.** Claude Code: the Agent tool, general-purpose. Cursor: the Task tool. Start all the meeting readers in one message so they run at the same time. Fill in each brief's values and wait for every answer. Sub-agents are read-only: give them the Drive, Docs and Slides read tools only, never Jira writes, Drive writes, or `update_presentation`. They may write files only under `<WORK>/sources/`.

**No sub-agents.** Where the host cannot start one, do the same reading yourself, one source at a time, in the same order: write each meeting's answer to `<WORK>/sources/meeting-NN.md` in the brief's answer format before you open the next meeting, and the board table to `<WORK>/sources/board.md`, then work from those files. Run the trace check yourself as its fallback says.

## Meeting reader

One per prep meeting from Step 9's list (a meeting that met more than once in the window is one meeting, every session in one brief). The main agent finds the files first (`data_sources.md#prep-meetings`: Drive search, file names, dates) and confirms them with the TPM; the sub-agent only reads them.

> You read the record of one prep meeting for a Pillar Review and report what senior leadership should hear. Read only: never edit, move, comment on, or share a file. Meeting: `<name>`. Sessions in the window, newest last: `<for each session: date, transcript file id (or "none"), pre-read deck file id (or "none"), Gemini notes file id (or "none")>`. The pillar's L2s: `<key: short name, one per line>`. The pillar's board tiles, if Step 6 has them: `<tile names, or "none">`.
>
> 1. Read each transcript in full, one timestamp section at a time, and each pre-read deck (`read_presentation`, then `read_slide_page` for the slides with concerns, asks, open questions, risks, at-risk capabilities, or dates that moved; skip green rows and the milestone calendar). The transcript and the deck are the record. Use the Gemini notes only to find passages: never report a point found only there unless you mark it `notes only`. When sessions disagree, the latest wins; when the transcript and the deck disagree, report both.
> 2. Candidates for key topics are: an item the room sent to the Pillar Review or senior leadership by name; a decision or owner outside the pillar's authority (pricing and packaging, another pillar's commitment, a funding or staffing trade); a committed date that moved out of the quarter, or a GA that lost its date; a dependency on another pillar or team with no agreed date; a change of scope or strategy leadership has not heard; a hard problem the deep dive left unsolved that needs a call above the pillar. Not candidates: status, wins, green items, actions the pillar can close itself, an internal risk the team is already mitigating, people topics such as performance. A staffing or coverage gap that blocks the work can be a candidate; name no individual. Merge points about the same L2 or decision.
> 3. For every candidate, quote the passages it rests on: the exact words, each with its `[hh:mm:ss]` timestamp and speaker label as the transcript gives them, or the deck slide number and its text. Include every passage that bears on where it stands, the options the room discussed, any ask someone put to senior leadership or the Pillar Review (who asked, and by when), the date or quarter it bites, and who owns it. A candidate without a quote is not a candidate. Speech-to-text mishears names: give the transcript's words, and the deck's or Jira's spelling beside them when you know it.
> 4. Separately, list every statement of a date, gate, status, or risk about one of the L2s or board tiles above, with its timestamp or slide.
>
> Answer in Markdown and nothing else, in this format:
>
> `## Candidates` then a table `| # | Working title | Why leadership now | Related L2 | Suggested owner | Sources | Disagreement |` (Sources: timestamps and deck slides; Disagreement: where the transcript and deck differ, or `—`), then for each candidate `### <#>` with one `- [hh:mm:ss] <speaker>: "<quote>"` or `- deck slide N: "<text>"` line per passage, and `notes only` on any point found only in the Gemini notes.
>
> `## Status facts` then a table `| L2 or tile | What was said | Source |`.
>
> `## Files` then one line per file read: name, id, and `read in full` or what could not be read and why.

The main agent merges the answers into one candidate table (at most five rows, ranked by how much leadership can change the outcome now) and keeps every quote for drafting. A meeting reader that did not answer, or reports a file it could not read, is sent its brief once more; after that, say which meeting is missing and continue without it. The `Status facts` tables serve Step 6: the board slide's Now column and a key effort's `now` and `health` may come from them.

## Board deck reader

One sub-agent for the latest board (BoD) update deck (`data_sources.md#board-update-deck`). The main agent finds the deck and confirms it with the TPM.

> You read a P&T Board of Directors update deck and list its roadmap tiles. Read only: never edit, comment on, or share it. Deck id: `<presentationId>`. Write files only under `<WORK>/sources/`.
>
> 1. `read_presentation` with `fields` `["slides.objectId","slides.pageElements.shape.text.textElements.textRun.content"]` to find the slides by their content: the On-Time Delivery slide for last month's roadmap items, the roadmap slide with month columns and one row band per area, and the appendix copies of those slides marked with last month's name. Slide names and layout change month to month.
> 2. For each of those slides, `read_slide_page` for positions, sizes and fills, and read each tile's month from its column, its area from its row band, its gate from its pill (EAP or GA), and its status from the bar color: green On Track, amber At Risk, red Critical. Confirm each reading on a `LARGE` thumbnail (`read_slide_page_thumbnail`; download the `contentUrl` with `curl -s -o <WORK>/sources/board-NN.png "<contentUrl>"` right away and open it). The thumbnail download is the only curl; never read OAuth tokens or call Google's REST API yourself.
>
> Answer in Markdown and nothing else: a table `| Slide | Area | Month | Tile | Gate | Status color |` with one row per tile on the roadmap slide (every area), then the same table for the appendix's last-month slide headed `## Last month`, then `## On-time delivery` with one line per item it lists (area, item, shipped or slipped, and an asterisk when it was not on the roadmap), then one line per tile whose reading you are unsure of and why. Use the tile's words exactly; do not match tiles to Jira.

The main agent then asks the TPM which areas are the pillar's, maps each tile to an L2 with the TPM, and builds the board rows from the table (`data_sources.md#board-roadmap-rows`). A tile that is in the last-month table and missing from this month's needs a `Redirect` row.

## Key topic trace check

Runs after the TPM picks the topics and the main agent drafts them (Step 9), before the drafts are shown for approval. The writer has the whole run in its context and tends to read its own lines as right; a reader with a fresh context that sees only the drafts and the cited passages catches a widened claim, an ask nobody made, or a date from the wrong session.

1. **Write the drafts with their citations.** `<WORK>/topic_drafts.json`: one entry per picked topic, `{"n": 1, "title": "...", "fields": {"horizon": {"text": "...", "cites": ["<meeting> transcript 00:21:48", "<meeting> pre-read slide 4"]}, "context": {...}, "options": {...}, "ask": {...}, "owner": {...}, "related": {...}}, "files": [{"meeting": "...", "transcript": "<file id>", "deck": "<file id>"}]}`. Every line of `context`, `options`, and `ask` has at least one cite; a field left `""` has none.
2. **Start the checker** (one sub-agent, the tools above, read-only) with this brief:

   > Read `<WORK>/topic_drafts.json`. For each topic, check the `horizon`, `context`, `options`, `ask`, and `owner` fields against the passages they cite: open each cited file read-only, and read the transcript from the cited timestamp to the next one (or the cited deck slide). Your own knowledge and the Gemini notes do not count as sources. Report a field only when one of these is true:
   >
   > - **unsupported**: no cited passage states it, or it adds a cause, owner, date, number, option, or plan no passage states;
   > - **wrong**: it contradicts a cited passage (a date, owner, status, or decision differs);
   > - **overstated**: it reports as decided or agreed what the room only discussed, or as an ask something nobody put to senior leadership or the Pillar Review (a next step or a need inferred is not an ask);
   > - **stale**: a later session or a later passage in the same transcript replaced it;
   > - **quoted**: it quotes a person word for word.
   >
   > Do not report style, length, or wording, and do not suggest new content. Answer with JSON only: `{"checked": <number of fields>, "findings": [{"topic": <n>, "field": "<field>", "problem": "unsupported|wrong|overstated|stale|quoted", "cite": "<the passage you compared, or none>", "detail": "<one sentence: what does not hold>"}]}`. An empty `findings` list means every field holds.

3. **Apply the findings.** Fix each field from the passage the finding names, or set it to `""` so its slide keeps the bracketed prompt. Do not argue a finding away: when the finding is wrong (the passage says it), keep the text and tell the TPM `trace check: kept <topic>.<field>, <reason>`. When there were findings, send the checker only the changed fields once more, named by topic and field. Stop after that second pass and show the TPM anything still reported beside the draft.
4. **Report** to the TPM, with the drafts, how many fields were checked and how many were fixed, emptied, or kept.

**No sub-agents.** Run the same check yourself after writing `topic_drafts.json`: for each field, open the cited passage again (do not rely on what you remember of it), apply the five tests above, write the findings to `<WORK>/topic_findings.json` in the same JSON shape, then apply them as in step 3. Tell the TPM the check ran in the same context, so it is weaker than a fresh reader.
