# Step details

The steps are in [SKILL.md](../SKILL.md#instructions); this file holds the long form of every step, the full quality rules, and troubleshooting. Names such as `data_sources.md#jira` point to a section of that file in this folder; `source_agents.md` holds the sub-agent briefs.

## Step 1: Ask for the pillar and the review date

Ask unless the request names both. The review date defaults to the next meeting the user names; do not guess one. If the TPM already has this review's deck and wants it changed, follow [Update an existing deck](../SKILL.md#update-an-existing-deck) instead: never build a copy to change a deck.

## Step 2: Find the previous review

Resolve the pillar's Drive folder and search it first (`data_sources.md#pillar-folder`, `data_sources.md#previous-pillar-review-deck`), and confirm the deck with the user. Read `previous_review_date`, the previous actions, the leads, and leadership from it. With no previous deck, ask for the window start.

## Step 3: Find the pillar's L1s

Look the pillar up in the Pillar → Jira label table (`data_sources.md#pillar--jira-label`) and search TPMO Initiatives with that label. Show the list (key, name, status) and let the user drop initiatives or add keys. A pillar not in the table needs its label or explicit L1 keys from the user; never guess either. Ask for the pillar's team projects now if the table lists none (Step 4 uses them).

## Step 4: Read Jira

Resolve fields by name, then fetch the confirmed L1s and their L2s as in `data_sources.md#jira`. Also fetch pillar-labeled L2s that roll up to an L1 the pillar does not own, as in `data_sources.md#l2s-under-another-pillars-l1`. Show that second list (parent L1, owning pillar, L2 key, name, status). Preselect every L2 that is not Done, plus any Done L2 with a C0, EAP, or GA date in the review window, and let the user drop L2s or add keys. Each L2 name must fit one appendix line, 32 characters or fewer. When a Jira name is longer, propose a shorter name and use the confirmed short name in `review.json`. Each L2's Customer Zero date is in its description, under the `Customer Zero Date` heading. Note today's date as `jira_as_of`. Read each L2's scope (child epics and their status, the `Capability Group` and scope headings in its description and its L1's) as in `data_sources.md#jira`; every Now, Next, and remark later must match it. An L2 from either list whose child epics sit mostly in another pillar's team projects is not this pillar's work, whatever its label: show it to the TPM and, once confirmed, move it to its L1's `excluded` (`data_sources.md#pillar--jira-label`). Build the appendix `capabilities` and the milestone candidates for the review window from both lists. An L2 listed on two slides is still one milestone row per gate.

## Step 5: Confirm milestones and collect evidence

Show the candidate milestones (L2, gate, date). Ask the TPM to add or drop rows, then, for each launch, ask for data, metrics, or customer feedback. This step matters most: press for evidence, and leave `evidence` empty only when the TPM has none yet. Never invent a number or a quote.

## Step 6: Group the work, then the board, key efforts, and asks slides

The TPM approves each of these, in this order: groups, board, asks, key efforts. Both the board and key efforts slides use the approved groups.

- **Groups.** Group the pillar's work as in `data_sources.md#grouping-the-work`: every in-flight L2, plus the asks other teams logged with the pillar, under a few groups named for what they drive (the L2's `Capability Group`, the outside L1 it also makes up, or, for an ask, the group of the L2 it unblocks). Show the groups with their keys; the TPM renames, merges, or moves keys, and approves them as `groups`. Both slides use these groups, in this order.
- **Board (optional).** Ask for the latest board (BoD) update deck, or find it as in `data_sources.md#board-update-deck`, and confirm it with the TPM. Start the board deck reader (`source_agents.md#board-deck-reader`): one read-only sub-agent reads the deck's roadmap and delivery slides, and last month's slides in its appendix, and returns a tile table (area, month, tile, gate, status color), so its page reads and thumbnails stay out of this context. Without sub-agents, read the deck yourself as that section's fallback says. Ask the TPM which areas are the pillar's, then show every pillar tile from the table with the L2 it maps to; the TPM confirms every mapping. Compare what the board deck says (month, gate, status) with Jira and the prep meetings (when the TPM has prep meetings, run Step 9's meeting readers first; their `Status facts` serve this step), and propose a row with a call for every tile (up to seven), plus `Add` rows for launches or gates in the next two months the board deck lacks, as in `data_sources.md#board-roadmap-rows`. Each row's Now is a short phrase, and its next board update a few words under the call; the TPM approves both. With no board deck, leave `board` out: the deck has no board slide.
- **Asks of the pillar (optional).** Read the asks other pillars made of this one and say how each is doing against its need-by day, as in `data_sources.md#asks-of-the-pillar`: the committed asks from the Asks sheet whose Dependent Pillar is this pillar, leaving out intra-pillar rows. Show them in one table (ask, asking pillar, need-by day, dependency ticket or "missing") and let the TPM drop or rename rows. Run the cone for every ask that has a ticket (`data_sources.md#cone-forecast`) and show its verdict: on track means the cone's average day is on or before the need-by day, and at risk means it is not (amber when only the optimistic day reaches it, red when even that misses, and Overdue when the day has already passed). Call out each ask with no dependency ticket yet and offer candidate tickets from Jira for the TPM to confirm; the sheet is never written, so list the confirmed tickets for the TPM to add to it. Asks logged but not committed go in `not_committed` by name only. With no asks for the pillar, leave `asks` out.
- **Key efforts (optional).** Propose the key efforts slide, as in `data_sources.md#key-efforts-by-solution`: one or a few capabilities per group, up to eight rows, never an L2 a board tile shows. `plan.json` `groups` lists the keys neither slide shows; the TPM confirms leaving each one off. The TPM confirms every row; with none, leave `solutions` out.

## Step 7: Previous actions and product reviews

Ask the status of each previous action (Done, In progress, Blocked, Dropped). Read the Product Review Sign-Up Sheet rows for the pillar's L1s in the review window, from every tab, as in `data_sources.md#product-review-sign-up-sheet`.

## Step 8: Propose demo candidates

Offer a list with a one-line reason each, as in `data_sources.md#demo-candidates`. The TPM confirms each row, the presenter, and the ready date. Label a demo of unfinished work `Prototype`.

## Step 9: Key topics from prep meetings

Ask which meetings the pillar held since the previous review to prepare for this one (Initiative Reviews, deep dives, or similar, on any day and cadence), and what they are called or where their files are. If there were none, or the TPM would rather write the topics in the deck, set `key_topics` to `[]`: the key topic slides keep their prompts. Otherwise:

1.  Find each meeting's transcript, pre-read deck, and Gemini notes in the review window as in `data_sources.md#prep-meetings`. Show what was found per meeting (files, dates) and ask for anything missing. Read them only.
2.  Start one meeting reader per meeting, all at once (`source_agents.md#meeting-reader`). Each reads its transcripts in full and its decks (they are the record; Gemini's summary only finds passages, as in `data_sources.md#which-source-to-trust`) and answers with candidate rows, the timestamped quotes each rests on, the deck slides they relate to, any place the transcript and deck disagree, and `notes only` marks. Do not read the transcripts here as well. Without sub-agents, read each meeting yourself as that section's fallback says, writing each answer to a file before the next meeting.
3.  Merge the answers and propose up to five candidates in one table: working title, why it needs senior leadership now, related L2, suggested owner, and source (transcript timestamps or deck slide), plus any place the transcript and deck disagree. Use the candidate rules in `data_sources.md#key-topics`. Status, wins, green items, and internal risks the team is already mitigating are not candidates. Tie each candidate to the solution or launch it serves.
4.  The TPM picks up to three, orders them, and may add their own. For each pick, draft `horizon`, `context`, `options`, and `ask` only from the quoted passages, as in `data_sources.md#drafting-a-picked-topic`, citing a timestamp or deck slide for every line. A field the quotes do not support stays `""`, so its slide keeps the bracketed prompt. When a quote is too thin to draft from, send that meeting's reader a follow-up for the passage around its timestamp rather than reading the transcript here.
5.  Run the key topic trace check (`source_agents.md#key-topic-trace-check`): write `topic_drafts.json` with every field's cites, a fresh read-only sub-agent checks each `context`, `options`, and `ask` (and `horizon` and `owner`) against its cited passages, and you fix the field or set it to `""` for each finding, then check the changed fields once more.
6.  Show each draft with the trace check counts and apply the TPM's edits; a topic goes into `review.json` only after the TPM approves its text.

## Step 10: Summary and approval

Write `review.json` as in `review_json.md`, then run:

```bash
node <skill-dir>/scripts/build_requests.ts --data review.json --out-dir work/slides
```

If it exits non-zero, fix each `build_requests:` line in `review.json` and rerun; do not edit the script. Then search the target folder for the `plan.json` title. Show one table per section (milestones with evidence or "pending", board rows with their call, previous actions with status, key topics with their source and the fields left as prompts from `plan.json` `keyTopics`, the groups with their rows and the keys neither slide shows (`plan.json` `groups`), key efforts, the asks with their verdict and the missing tickets and uncommitted asks from `plan.json` `asks`, product reviews, demo candidates, pillar L1s with their L2 counts, and any other-pillar L1s with the pillar L2s on each) plus the deck title, slide count, and folder (the pillar folder and year). When the year folder is missing, ask whether to create it as part of the same question. Ask: "Create this deck in <folder>?" If the title exists, ask instead whether to update that deck ([Update an existing deck](../SKILL.md#update-an-existing-deck)) or create `<title> (2)`. Apply the edits, rebuild, and do not continue without a yes.

## Step 11: Create and fill the deck

Follow `slides_flow.md`: copy the template, check its slide ids, have one sub-agent send every batch in `plan.json` order and check the thumbnails, fill the speaker notes (`plan.json` `followUp`: read the new deck into `deck.json` and run update mode with `--only notes`), and act on the thumbnail check.

Then check for leftovers once the speaker notes are in: read the deck again with the fields in `slides_flow.md#update-an-existing-deck` into `deck-after.json` (the `deck.json` the notes step read was taken before its batch went in), and run:

```bash
node <skill-dir>/scripts/check_deck.ts --deck deck-after.json
```

It flags every `{{TOKEN}}` (speaker notes included) and every bracketed template placeholder, such as `[L2 capability]`, on a slide this skill writes, by slide and element. It counts the key topic prompts the builder leaves on purpose instead of flagging them, and skips today's actions table (left for the meeting) and slides the TPM added. Exit 0 means nothing is left over; keep its prompt counts for the report. Exit 3 lists the leftovers: fix `review.json` for each slide named and update the deck in place as in [Update an existing deck](#update-an-existing-deck); do not patch elements by hand. Exit 2 means `deck-after.json` is not a saved `read_presentation` result: read the deck again with the fields in `slides_flow.md#update-an-existing-deck`. This replaces looking for tokens and placeholders by eye; the thumbnails still catch spills, order, and color.

## Step 12: Report

The deck link, the pre-read: the deck is the pre-read, so give the send-by day from `plan.json` `preRead` and a short Slack message for the TPM to send (the deck link, the review date, and one line each on the asks that need attention from `plan.json` `asks`); never post it. Then one line per slide from the check, the `check_deck.ts` result (and its key topic prompt counts), the key topic trace check counts (fields checked; fixed, emptied, kept) and whether it ran in a sub-agent or in this context, any meeting or board deck a sub-agent could not read, the milestones still without evidence (the slide shows their remarks alone; their speaker notes list them), each key topic's source and any of its fields still showing a prompt, the key topic slides left as prompts for the TPM (delete one in the deck if the pillar has fewer topics, then run an update with `--only agenda`, which renumbers the agenda from the slides that remain), and that today's actions slide is captured live and becomes the next review's action check.

## Step 13: Allocation percents

Only when the TPM asks. The steps, the dashboard export and the fallbacks are in `data_sources.md`, Allocation. The skill reads the export and hands the TPM the percents to type; it does not write them into the deck.

## Update an existing deck

Use this when the TPM wants a deck this skill built brought up to date: fresh Jira data, new evidence, action statuses, a board slide, or a key topic approved after the build. Edit their deck; the TPM may have changed it by hand since the build.

1. **Get the deck and the data.** Ask for the deck link. Start from the `review.json` the deck was built from when this session has it; otherwise collect it again with Steps 2–9, as far as the TPM wants to refresh. Sections the TPM leaves alone still need valid data, and `--only` keeps them from being written.
2. **Read the deck.** `read_presentation` with the fields in `slides_flow.md#update-an-existing-deck`, saved unchanged as `deck.json`. Read only.
3. **Build the change list.**

   ```bash
   node <skill-dir>/scripts/build_requests.ts --data review.json --deck deck.json --out-dir work/update
   ```

   Add `--only <section,...>` to refresh part of the deck (`review_json.md#update-mode` lists the sections). Fix each `build_requests:` line in `review.json` and rerun. A `deck:` error means the deck is not one this skill built, or its L1 list or order changed: say so and stop.

4. **Approve the changes.** Show `plan.json` `changes` as one table (slide, where, now in the deck, after the update), then `skipped` with each reason. A change whose current text is not what the skill wrote is probably the TPM's own edit. Ask which changes to leave as they are, rerun with `--keep <ref,...>`, and show the table again. A row the update would remove has its own ref (`<table>:<row>`), so a row the TPM added can be kept. Ask: "Apply these N changes to <deck title>?" Do not continue without a yes.
5. **Send and check.** Follow `slides_flow.md#update-an-existing-deck`: the first batch carries the snapshot's revision id, and every changed slide's thumbnail is viewed. Then read the deck again with the same fields into `deck-after.json` and run `node <skill-dir>/scripts/check_deck.ts --deck deck-after.json`; fix any leftover it prints as in Step 11.
6. **Report.** The deck link, the changes made, what was kept or skipped and why, and one line per slide viewed.

## Partial fills

After a fill that stopped partway, the copy is not a deck an update can repair: ask the TPM to trash or rename it, fix `review.json`, rerun Step 10, and then copy into `<title> (2)` or the next free suffix.

## Quality rule details

The full text of the quality rules that [SKILL.md](../SKILL.md#quality-rules) states in short, numbered the same way.

1. Nothing is copied into Drive before the user says yes to the Step 10 summary, and the template, previous deck, board update deck, and prep meeting files receive no writes.

2. Every request sent to Slides comes from a `batch-NN.json` that `scripts/build_requests.ts` wrote. None is hand-written or edited.

3. Every milestone falls inside the review window and was confirmed by the TPM. Each one has evidence from the TPM, or its speaker notes list it as still owed; the slide never marks it. No metric or feedback is invented.

4. Every previous action comes from the previous deck, with a status the TPM gave.

5. Product review rows come from the sign-up sheet, for the pillar's confirmed L1s, within the review window.

6. The deck has exactly three key topic slides. Each filled one holds a topic the TPM picked or wrote and approved in Step 9, after the key topic trace check (`source_agents.md#key-topic-trace-check`) found nothing left unresolved or the TPM saw what it still reports. Every drafted fact traces to a transcript timestamp or a deck slide, not to Gemini's summary alone; every field those sources did not support, and every unused slide, keeps the template's bracketed prompt. No option, ask, date, or owner is invented, and no person is quoted unless the TPM asks. Each names the solution or launch it supports, with no Jira key; an ask may be "No ask" when the room agreed there is none. A staffing topic is drafted with the lead who owns that function and names no individual.

7. Every board row maps to an L2 the TPM confirmed, or is another team's tile that waits on the pillar (`key` `""`). Its board column repeats what the board deck says; its Now column comes from Jira or a prep meeting and describes work in the L2's scope (its child epics), never work Jira does not hold; its next board update is a draft the TPM approved. No row calls an item shipped unless Jira or the TPM says so. Every board and key effort row sits under a group the TPM approved (the first column, Initiative/Use Case (L1)). Board rows follow the order of `groups`; key effort rows run from at risk to on track to not started, each use case's rows together, as the builder orders them. No board item appears on the key efforts slide.

8. The appendix has one slide per confirmed pillar L1, with that L1's L2s, then one slide per other L1 that a kept pillar-labeled L2 rolls up to. That later slide lists every kept pillar L2 that rolls up to it, including an L2 that also appears on a pillar L1 slide, and no other children of that L1. Each slide shows allocation as —% on that L1 and on each listed L2. The percent is the share of the pillar's completed work days in the review quarter, read from the KPI dashboard's export (`data_sources.md`, Allocation); the TPM types it over the placeholder (Step 13 hands them the numbers; the skill does not edit them in), and an update keeps each typed percent beside its L2 by name, resets the column only when it no longer has one line per name, and puts —% beside an L2 new to the list.

9. The actions slide for the current review is left for the meeting.

10. No Jira key or source note is printed on a slide, the appendix included: each slide's keys and sources are in its speaker notes, under the `Reference` line, and text the TPM writes above that line is kept.

11. The report says a slide was viewed only when its thumbnail was opened in this run.

12. An update writes only to the deck the TPM named, only after they approve its change list, and only the changes in that list; every change the TPM chose to keep is passed with `--keep`. It never rewrites key topic text that is not a prompt, the title slide, footers, or today's actions table, and never deletes a slide; the only shapes it deletes are the gray notes and appendix source lines.

13. Every row on the asks slide is a committed ask from the Asks sheet whose Dependent Pillar is this pillar, never an intra-pillar row. Its ticket is the one the sheet names or one the TPM confirmed. Its verdict compares the cone's average day with the sheet's need-by day (on track when the average day is on or before it), and the day comes from the cone, never from a hand-typed date. An ask with no ticket shows Ticket missing, and with no cone run every verdict is Unknown. Asks that are not committed are named in one line and in the speaker notes, never given rows. No Jira key is printed on the slide, and the sheet is never written.

14. The deck is the pre-read. The report gives its send-by day and a draft message; nothing is posted or sent, and the deck goes in the pillar's folder under the review's year.

15. The filled deck passes `scripts/check_deck.ts` (Step 11, and after every update): no `{{TOKEN}}` is left anywhere, speaker notes included, and no bracketed template placeholder is left on a slide this skill writes, other than the key topic prompts for fields the sources did not support and today's actions table.

## Troubleshooting

- **Drive or Slides is missing:** stop; there is no PPTX fallback.
- **Jira or Sheets is missing:** say which slides will need manual input and ask whether to continue.
- **`copy_file` says not found or permission denied:** ask the user to get the template shared with them.
- **`build_requests.ts` exits non-zero:** fix each `build_requests:` line in `review.json` and rerun; do not edit the script.
- **`check_deck.ts` exits 3:** fix `review.json` for each slide it names and update the deck in place; never patch elements by hand. Exit 2: read the deck again and save the result unchanged.
- **A sub-agent does not answer, or reports a file it could not read:** send its brief once more; after that, say which meeting or deck is missing and continue without it (`source_agents.md`). Where the host has no sub-agents, use each brief's fallback.
- **A fill stopped part way, or the title already exists:** see [Partial fills](#partial-fills) and Step 10.
- **The `initiative` tool, the Jira MCP, or the cone read is unavailable:** the asks slide still builds with every verdict Unknown (`data_sources.md#cone-forecast`).
- **A source read fails or the data fails validation:** name the failing source (Jira, a sheet or the last deck), validate the rows before the TPM approves them, and mark the section as unavailable instead of inventing content.
