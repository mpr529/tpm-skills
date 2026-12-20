# tpm-initiative-review-deck — process reference

> For the agent skill, see [SKILL.md](../SKILL.md). Slide order, naming and brand rules: `deck_contract.md`. Builder input: `review_data_format.md`. Writing guidance for each judgment field: `authoring_guide.md`.

**Version:** 1.8.4

---

## Purpose

Under the P&T operating cadence, each initiative holds an Initiative Review every two weeks to a month. Initiative leads present and pillar leads attend; the review covers milestones, health, risks and decisions needed, and it rolls up into the Pillar Review. For any TPMO initiative this skill produces the deck for that meeting from live Jira, so every initiative reads in the same format and the 30 minutes go to the conversation rather than to decoding a new layout.

The deck serves five parts of the meeting, in this order:

1. A status everyone shares, in under a minute.
2. What the leads will focus on in the next two weeks, and whether last review's focus happened.
3. Deliverables coming up, including demos and product decisions.
4. The leads' biggest concerns, the questions they can't answer yet, and what they need from pillar leads.
5. What pillar leads should know even if they take no action.

Jira answers the first three. Only the leads can answer the last two, so the deck pre-fills drafts from Jira and leaves each lead's own answer as a bracketed placeholder.

The deliverable is a Google Slides file named `<KEY> Initiative Review <YYYY-MM-DD>` in the Drive folder the user names, which the leads edit together before the review. The same name format lets the next run find this deck and read what the leads committed to.

## When to use this skill

- An initiative lead or TPM is preparing the next Initiative Review and can name the initiative's Jira key (TPMO-XXXX) and the Google Drive folder the deck should go in.
- The leads will fill in the deck together in Google Slides before the meeting.
- A pillar lead wants a consistent view of progress, risks and decisions across the pillar's initiatives.

Do not use it for several initiatives in one deck (no skill in this library covers that), the standing TPMO portfolio deck (`tpm-initiative-report`), or a written status report with RAG by dimension (`tpm-status-report`).

## How the last-review check works

The first deck for an initiative has no last-review slide. After the leads edit it, the Google Slides file holds their real commitments on the "next 2 weeks" slide. On the next run the skill finds the newest earlier deck for the same key in the Drive folder, reads it through the Slides MCP, and reads that slide's rows with `scripts/prior_review.ts`. For each row it looks for evidence in Jira after the previous deck's date. A row Jira can confirm gets an outcome and a "Jira:" note; anything Jira cannot show (decisions, check-ins, customer calls) is marked `[Confirm]`. The leads set the final outcomes before the review. A row that is Not done carries into the new next-2-weeks slide with a count, so repeat slips are visible.

## How the deck is built

The agent reads Jira and writes two JSON files: `extract.json` (the Jira facts, from `scripts/extract_jira.ts`) and `review.json` (the judgment). The committed builder, `scripts/slides_requests.ts`, turns them into Google Slides `batchUpdate` requests, one batch file per slide, using `scripts/slides_api.ts` for the geometry. The agent creates an empty deck in the Drive folder the user named through the Google Drive MCP; sub-agents, three slides each and in parallel, send each batch through the Google Slides MCP unchanged, compare the slide read back with its batch (`scripts/verify_slide.ts`), and check its thumbnail (`slides_flow.md`). Before the build, a separate sub-agent with a fresh context checks every drafted sentence against the Jira facts (`trace_check.md`). When the initiative's L1 lists `Review Deck Groups`, the extractor sorts each L2 into a group by its Jira label, so the grouping is the initiative's choice, kept in Jira and the same on every run, rather than the agent's; initiatives that do not opt in keep one undivided list. Layout, slide order, health pills, and the lead placeholders live in the script, so they do not change from run to run, and `tests/slides_requests.test.ts` checks them in CI. Nothing is vendored or installed, and no script calls the network.

With the optional cross-team asks slide, the agent also reads the `Asks` tab of the P&T Pillar to Pillar Asks List through the Google Sheets MCP and the dependency tickets through Jira, and `scripts/extract_asks.ts` writes `asks.json`: which asks touch the initiative, in which direction, and which are slipping or no longer committed. The rules are in `cross_team_asks.md`.

## Why the work is split across sub-agents

A deck of eight to twelve slides is about 200 KB of Slides requests. When one agent sends them, it reads each batch and then writes it out again as the tool call, so the requests pass through its context twice, along with a thumbnail image per slide. That filled the context on large initiatives and made the send the slowest part of the run. Sub-agents each hold three slides, so the main agent keeps only the plan, the checklist and one line per slide, and the groups run at the same time. Because Slides adds each new slide at the end, `order.json` puts the slides in plan order once every group is done.

A batch is copied into the tool call by a model, so a copy can drift. `verify_slide.ts` reads the slide back and compares its elements, text and fonts with the batch, so a dropped request or a changed character is caught by a script rather than only by eye on the thumbnail. `compact_requests.ts` makes the batches about 7% smaller without changing what Slides draws (three-decimal colors, neighbouring cell fills joined), which shortens each copy.

The writer of `review.json` has the whole run in its context and tends to read its own sentences as right. The trace check gives a second reader only the sentences and the facts (`trace_items.ts` puts them side by side), so a wrong date, a fact joined from two issues, or an invented owner is caught before the deck is built.

Where a host cannot start sub-agents, the trace check still runs: the main agent works through `trace.json` item by item against its facts and writes the findings to a file as it goes. A writer checking its own sentences is weaker than a fresh reader, so the delivery note says which one ran, but comparing each sentence with the record instead of with memory still catches most wrong dates and joined facts.

Large reads go to sub-agents too. The Jira batch with changelog, the `Asks` tab and the Heads Up tabs must reach the scripts byte for byte; when a result comes back inline, the main agent used to write it out again, which put it through its context twice and risked a retyped value. A fetch sub-agent now makes those calls, saves each result, checks it parses, and answers with the path and any failed keys. Finalize reads every shape's and cell's fill properties, far more than the text; one sub-agent reads the deck, runs `finalize_deck.ts`, sends `cleanup.json`, reads the deck again and runs `--strict`, so the main agent sees only the summary and the two lists, and a cleanup that did not fully land is caught by that second read.

Because the batches arrive in any order, `order.json` puts the slides in plan order, and `check_order.ts` confirms it from one small `read_presentation` of the slide ids after the starting slide is deleted: a slide out of place, missing, or left over is named, not just noticed on a thumbnail.

To change how a slide looks, edit `deck_contract.md`, the slide's builder (`scripts/slides_intro.ts`, `slides_health.ts`, `slides_risks.ts` or `slides_voice.ts`; shared helpers are in `scripts/deck_context.ts`), and the tests in the same change. `scripts/slides_api.ts` is an identical copy in each Slides skill; a change there goes into every copy.

## Why each part is shaped this way

- **Reason tags on At Risk and Critical rows.** A pillar lead should see why a row is not green at a glance. Six fixed tags keep the vocabulary the same across initiatives. On Track rows carry no reason.
- **One column grid for the two health slides.** The capability table on slide 3 uses the same columns as slide 2, with unused columns left as dashes, so the eye does not re-learn the table.
- **Themes slide.** Some concerns never appear on a single epic, such as one manager owning most of the work or half the roadmap landing in one quarter. The extractor computes the counts; the agent writes the theme.
- **Leads' words slide.** The leads answer the questions only they can. Drafts sit to the side in italics, so the answer box stays theirs.
- **Cross-team asks slide.** Asks between pillars are agreed in quarterly planning and then drift: a committed ask whose ticket never starts, an ask the other pillar declines. The slide puts the asks that touch this initiative in front of pillar leads before the review, flags the ones slipping or no longer committed by fixed rules, and has the leads bring a talking point for each, so the review spends its time on the decision, not on finding the problem.

## Quality standards

Pass/fail rules for a finished deck are in [SKILL.md — Quality rules](../SKILL.md#quality-rules). State each rule once, there.

## Common failure modes

| Failure mode | What it looks like | What to do |
| --- | --- | --- |
| Keys were guessed | The deck covers an initiative the user never named, often one read from a dashboard | Stop and ask for the key |
| Jira data was retyped | A capability's date or health differs from Jira because the agent copied it by hand | Re-run the extractor on the saved Jira result; never hand-write capabilities |
| Health was inferred | A capability with no Program Status RAG shows as On Track | Show a dash; only the initiative pill may be computed, and it says "(computed)" |
| A previous deck was edited into a new shape | `prior_review.ts` exits 4 because the focus slide was deleted or renamed, or its table was replaced by loose text | Continue without a last-review slide and tell the user; ask the leads to keep the slide title and the table |
| A slide spills or a shape covers text | The API accepts any geometry, so nothing fails at send time | View every thumbnail before reporting; shorten the text in `review.json` and rebuild instead of patching elements |
| A sub-agent's slide does not match its batch | `verify_slide.ts` reports a missing or extra element, a text difference or a stray font | For a copy mistake, delete the slide and have it sent again from the unchanged batch. If the batch is wrong, fix the data and rebuild into a new folder, and use the new batch only when the other batches and `order.json` are unchanged; otherwise stop and report the slide |
| The slides are out of order | A sub-agent's slide landed after its neighbour, or a starting slide was left behind | `check_order.ts` names each one; send `order.json` again, delete a leftover starting slide, and report a slide that never arrived |
| Finalize left yellow behind | The recheck after `cleanup.json` still counts items or an intro note | Ask to finalize again: it builds from a fresh read. Never resend the old `cleanup.json` |
| The trace check reports a sentence | A draft adds a cause, date or owner Jira does not state, or joins two issues | Fix it from the named source or delete it; a finding that is wrong is kept and listed in the delivery note |
| A same-day re-run made a second file | Two files share a title in the folder | The skill never overwrites. Say so before creating, and remove the extra in Drive if it was not wanted |
| Drafts were presented as findings | A theme or "likely focus" row appears with no source in Jira | Every line traces to a Jira field or a `signals` value; delete anything that does not |
| A prior outcome was guessed | A decision row shows Done with no Jira change after the previous deck's date | Use `[Confirm]`; only Jira evidence may set an outcome, and Dropped is never inferred |
| Text overflows a box | A long status update runs past its row or card | Shorten the text in `review.json` (45 words for a why, 12 for a draft line) and rebuild |
| The L1 milestones text is stale | The initiative description lists dates that differ from its capabilities | Note it in the FYI draft; do not edit Jira |
| A lead is missing from the People column | The ticket names the person under a retired heading (`PMO Lead`, `UX Lead`, L1 `Product Manager`, L2 `Product Lead`) | The extractor prints a warning naming the ticket and the heading; ask the TPM to rename it in Jira and re-run |
| An ask lands on the wrong initiative | Asks made of the pillar show on an initiative whose teams do not do the work | Re-run `extract_asks.ts` with the right `--teams`; dependency tickets link to the asking pillar's L2, so the teams decide which initiative is asked |
| The asks list and Jira disagree | DONE IN JIRA, NOT LINKED, OWNER UNCLEAR or NOT ON LIST flags | Report them in the delivery note so the TPM can fix the list; never edit the list or Jira |

## Related skills

- `tpm-pillar-review-deck`: the Pillar Review deck that rolls initiatives up to leadership.
- `tpm-initiative-report`: the curated TPMO portfolio deck.
- `tpm-status-report`: a written program status report with RAG by dimension.
- `tpm-heads-up-read`: reads and summarizes the Heads Up risk ledger; this skill reuses its selection rules.

## Changelog

| Version | Date | Author | Changes |
| --- | --- | --- | --- |
| 1.8.4 | 2026-12-20 | TPM Skills Repository | Split slides_requests.ts into modules (review model, validation, input merge, drawing adapter, and one builder per slide group over a shared context); the deck output is unchanged. |
| 1.8.3 | 2026-12-11 | TPM Skills Repository | Tighten the TypeScript return type of trace_items.ts and name a non-Error throw in the file-read error message instead of printing undefined; no other behavior change |
| 1.8.2 | 2026-12-07 | TPM Skills Repository | Wraps the Slides Tools paragraph in the shared google-slides-tools block |
| 1.8.1 | 2026-12-04 | TPM Skills Repository | The Slides flow intro no longer says this skill differs from the other Slides skills, and the report step reads correctly. |
| 1.8.0 | 2026-12-04 | TPM Skills Repository | Large reads leave the main agent's context. A fetch sub-agent saves the Jira batch with changelog, the Asks tab and the Heads Up tabs to files unchanged and answers with each path and any failed keys (Steps 4 and 6), so main no longer retypes an inline result. Finalize runs in one sub-agent that reads the deck with its fill properties, runs finalize_deck.ts, sends cleanup.json once, reads the deck again and runs --strict, then answers with the summary and what is left; without sub-agents main does the same steps. New check_order.ts confirms the finished deck's slide order against plan.json from one read_presentation of the slide ids after order.json is sent and the starting slide is deleted. Without sub-agents the trace check now runs in context, item by item from trace.json, instead of being skipped. SKILL.md is shorter: each step's detail, the full quality rules and troubleshooting moved to references/step_details.md. |
| 1.7.1 | 2026-12-04 | TPM Skills Repository | Internal TypeScript cleanup in the skill scripts, merged with 1.7.0: narrowing, type guards and assertion functions replace casts; functions with three or more parameters, or a boolean flag, take one object argument; validate reads unknown input through assertReviewData; CLI output uses process.stdout.write. No change to the output or to what validate accepts. |
| 1.7.0 | 2026-12-03 | TPM Skills Repository | The run fits in context and finishes faster. Sub-agents send and check the slides, three each in parallel, so the batch JSON and the thumbnails stay out of the main agent's context; references/slides_flow.md is now this skill's own flow, not the shared block. New verify_slide.ts compares each slide read back from Slides with its batch (elements, text, fonts). New order.json from slides_requests.ts puts the slides in plan order after a parallel send. New compact_requests.ts, run by the builder, makes the batches about 7% smaller with three-decimal colors and joined cell fills; the deck looks the same. New trace check (references/trace_check.md, trace_items.ts): a fresh sub-agent checks every drafted sentence in review.json against the Jira facts before the build. Step 5 saves the prior focus rows to prior_rows.json for that check. The status slide with L1 groups plans its group and Moved rows at the heights Slides draws (they were planned shorter, so four or five groups pushed the Moved table over the footer), and the builder refuses more moves than fit under the group table. The trace check skips Heads Up ids and prior outcomes (fixed labels), Step 5 reads prior_rows.json for Step 7, the sub-agent steps name Cursor's Task tool, and the ordering step leaves out a slide that is still missing. A slide with a copy mistake is resent from its unchanged batch; a rebuilt batch is used only when the other batches and order.json come out identical. Too many groups for the Moved table is an error even with no moves. trace.json carries the L1 groups, the second trace pass names items by path, and verify_slide applies each insert at its insertionIndex. |
| 1.6.0 | 2026-12-02 | TPM Skills Repository | The scripts are TypeScript that Node runs directly: extract_jira.ts, extract_asks.ts, heads_up.ts, prior_review.ts and finalize_deck.ts replace the Python helpers, and slides_requests.ts and slides_api.ts replace slides_requests.js and slides_api.js. scripts/package.json keeps them ES modules under any host package.json. Python is no longer needed; the only runtime requirement is Node 26 or newer, and the commands in Steps 5, 6, 8 and Finalize change to node <skill-dir>/scripts/<name>.ts. Flags, exit codes and output files are unchanged, and tests replay outputs recorded from the old scripts; validation messages now name the .ts scripts. The shared Slides flow in references/slides_flow.md now says "the request builder" instead of naming slides_requests.js. |
| 1.5.3 | 2026-12-02 | TPM Skills Repository | The subtitle example in authoring_guide.md now uses invented people (Pat Morgan, Dana Cho, Riley Park, Sam Ortiz) in place of real names. No change to what the skill does. |
| 1.5.2 | 2026-12-02 | TPM Skills Repository | Prose pass 2026-12: edit the process reference wording for clarity; no change to what the skill does. |
| 1.5.1 | 2026-11-30 | TPM Skills Repository | Merged master (1.5.0) into the evaluator cleanup. Includes the cleanup changes: Examples section, process-reference.md in references/, the Triggers list first with the first phrase "initiative review" (the old phrase "initiative review deck" moves into Task detection) and a short Not for sentence, version and updated under metadata, SKILL.md under 15,000 characters with detail in references/ (step_details.md), every script in the Available Scripts table, Purpose, Prerequisites, Troubleshooting and Limitations sections with a list-format Instructions section, references linking only SKILL.md, the tests folder named tests/, named constants in the five Python scripts, `run_script` defined as running a script through the host shell, the TPM PMO contact address in `metadata.author`, and heads_up.ts dating Heads Up risks with Chicago daylight time (UTC-5) from March to November, with Unrated on its own update-due threshold. No change to what the skill does. |
| 1.5.0 | 2026-11-30 | TPM Skills Repository | Corrects the capability-health contract to what the deck builds: up to five rows per slide, spread evenly across the slides, with a group label row counting toward the five. A committed ask past its need-by date whose ticket is still in To Do now shows NOT STARTED as well as PAST NEED-BY on the Cross-team asks slide, as the flag rules say; before, PAST NEED-BY hid it. |
| 1.4.0 | 2026-11-25 | TPM Skills Repository | Grouping is opt-in per initiative from the L1: a `Review Deck Groups` section lists a Jira label, a heading and a one-line description per group, and each L2 joins the group whose label it carries. With it, each group gets its own capability health slides under its heading, and the status slide replaces the three bullets and the health card with a Slipped line and a group table: health counts per group in fixed columns plus a Landing and a Watch for each group (`group_status`). Capability health and group tables stripe every other row gray. The extractor reads the heading at any level or as a panel; caps headings at 40 characters and descriptions at 120; and skips repeated headings and "Other". It warns once when the fetch has no `labels`. The group table adds a No health column when needed, and the grouped Slipped line is length-checked. The bare numbers in a key list (`TPMO-1322, 1323 and 1419`) and the theme reference lines now link to their issues; a number links only when TPMO-<number> is an L2 in the review or a `short_names` key, so years and counts stay plain. The extractor reads `labels` and warns about unreadable lines, repeated labels, L2s in two groups and empty groups. Without the section the deck is unchanged, and authored `groups` still work. |
| 1.3.1 | 2026-11-20 | TPM Skills Repository | Show a blank Dependency cell as the ticket's Jira summary, or a yellow `[Dependency not written on the list]` box the leads resolve, so one blank row no longer stops the whole deck. Step 8 says an `asks` validation line means rerunning `extract_asks.ts` or building without `--asks`, not editing `review.json`. |
| 1.3.0 | 2026-11-18 | TPM Skills Repository | Reads the Heads Up risk ledger: a pre-read "Risks in Heads Up" slide for risks raised to L1 and the initiative's own risks, and a linked open-risk count on each capability, and each cross-capability theme and each Critical or At Risk reason is matched to the ledger (already logged, or a yellow gap for the leads). Read-only; built without it when the initiative is not enrolled or the Sheets MCP is missing. |
| 1.2.0 | 2026-11-18 | TPM Skills Repository | Adds an optional Cross-team asks pre-read slide from the P&T Pillar to Pillar Asks List. `scripts/extract_asks.ts` matches the asks that touch the initiative (asked by it, or of it by L2, dependency ticket or named team), checks each dependency ticket in Jira and an optional ask label, and flags asks that are slipping or no longer committed. Each flagged ask on the slide needs a drafted talking point, which finalize clears like other drafts. Without `--asks` the deck is unchanged. |
| 1.1.2 | 2026-11-17 | TPM Skills Repository | process-reference.md tables print compact instead of padded; no change to what the skill does. Moves author and tags under metadata, adds an Instructions heading, rewords guardrail sentences so SkillEvaluator's autonomy, tool-access, persistence and package-runner rules do not match them, and prints every table compact; no change to what the skill does. |
| 1.1.1 | 2026-11-16 | TPM Skills Repository | Fixes an empty description section that read the next heading's text: a missing EAP or GA date no longer takes the GA date or a Blockers line, and an empty Blockers section no longer takes the Risks text. A description date with text after it, such as `2026-11-15 (moved from Oct)`, or on the heading line itself, is now read. Struck-through old dates are dropped, and a line that holds two dates is skipped rather than read as the first. The extractor warns when a retired heading (PMO Lead, UX Lead, L1 Product Manager, or L2 Product Lead, which 1.1.0 also stopped reading) holds a name and that role is blank, so the TPM knows which heading to rename. |
| 1.1.0 | 2026-11-16 | TPM Skills Repository | The TPM is the Jira assignee, with the TPM Lead heading as the fallback, on the L1 and each L2. EAP and GA fall back to a full date (with a year) written under the description heading or panel when the Jira field is empty or not a date. The UXR Lead heading fills UX when the UX fields are empty, and the retired UX Lead, PMO Lead and L1 Product Manager headings are no longer read. |
| 1.0.3 | 2026-11-16 | TPM Skills Repository | Adds "initiative review deck" as a trigger, so that phrase reaches this skill now that the share-out skill is removed. |
| 1.0.2 | 2026-11-16 | TPM Skills Repository | Stops sending a multi-initiative share-out to a removed skill, and says no skill in this library covers one. |
| 1.0.1 | 2026-11-14 | TPM Skills Repository | Removes narrating comments from scripts and code blocks; no change to behavior. |
| 1.0.0 | 2026-11-12 | TPM Skills Repository | Initial release. Builds one initiative review deck from Jira for any TPMO initiative, in the Google Drive folder the user gives; checks last review's focus against Jira; finalize mode clears the yellow and TO DO tags. |
