# tpm-initiative-report — process reference

> For the agent skill (steps, quality rules, and what the agent may change), see [SKILL.md](../SKILL.md). It runs in Claude Code and Cursor.

**Version:** 2.6.3

---

## Purpose

The TPMO runs 20+ active initiatives across GRC, Sustainability, Platform & Infrastructure, Product Experience, and AI & Intelligence. Manually assembling a status deck from Jira every week is slow and error-prone: data goes stale, epics get missed, and formatting is inconsistent.

This skill automates the full pipeline: fetch live status updates and epic data from Jira, extract them into a JSON file with a script, build a Workiva-branded Google Slides deck from that file plus the curated initiative list, and hand back the Slides link. A run never edits the builder.

The slides the deck contains are in [SKILL.md — Purpose](../SKILL.md#purpose); the design decisions behind them are in `run_details.md#design-decisions`.

---

## When to use this skill

- Before a **TPMO SteerCo or leadership review** that needs a current initiative status deck
- When **initiative statuses or epics have changed** and the deck needs to reflect live Jira data
- When **onboarding a new stakeholder** who needs a structured view of the initiative portfolio
- When you need a **shareable snapshot** of the program portfolio at a point in time (a Google Slides deck, which can be exported to PDF from Slides)

Trigger phrases are in the `description` in [SKILL.md](../SKILL.md); requests that belong to another skill are in [SKILL.md — Task detection](../SKILL.md#task-detection).

---

## Definitions

| Term | Meaning |
| --- | --- |
| **Initiative** | A TPMO Jira ticket of type `Initiative` representing a major program investment |
| **Epic** | A Jira Epic that is a child of the Initiative: a `Contents` link where the Epic is the `inwardIssue` ("is made up of") |
| **Status Update** | The Jira custom field named `Status Update` (resolved by name each run; `customfield_24320` is the fallback) |
| **Group** | A thematic cluster of initiatives: GRC, Sustainability, Platform & Infrastructure, Product Experience, AI & Intelligence |
| **Details and epics keys** | The Jira keys an initiative reads its status and its epics from. Usually its own key; the exceptions are in `live_data_format.md`. |

---

## What gets refreshed vs. what stays stable

| Field | Refreshed from Jira each run | Stable (hand-curated) |
| --- | --- | --- |
| `status` | ✅ |  |
| `statusUpdate` | ✅ |  |
| `epics` array | ✅ |  |
| `name`, `owner` |  | ✅ |
| `overview` |  | ✅ |
| `tableSummary` |  | ✅ |
| Groupings, colors, layout |  | ✅ |

Live values reach the builder as a JSON file that `scripts/extract_live_data.ts` writes from the saved Jira results (`node scripts/slides_requests.ts --data <file> --out-dir <dir>`). Its shape, the Jira source of each field, and the validation rules are in `live_data_format.md`. Hand-curated fields live in `assets/initiatives.json`; how to change them is in `run_details.md#data-refresh-vs-full-rebuild`.

To change layout or design, edit `scripts/slides_requests.ts` and the design decisions in `run_details.md` in the same PR. `scripts/slides_api.ts` is an identical copy in each Slides skill; a change there goes into every copy.

---

## Dependencies

- **Atlassian MCP server (Jira tools)**: Workiva org access to fetch live initiative and epic data.
- **Google Drive MCP and Google Slides MCP**: create the deck and send the Slides requests. The flow, and what the Slides version cannot match, are in `slides_flow.md`.
- **Brand image URLs** (optional): a small JSON file mapping image names to public `https` URLs, passed as `--assets`. Slides cannot load a local file.
- **Node 26 or newer**: runs the TypeScript scripts in `scripts/` directly, with no package install and no build step. `scripts/package.json` keeps the scripts ES modules under any host project's `package.json`. Nothing is vendored.
- **Sub-agents** (Claude Code: the Agent tool; Cursor: the Task tool): send and check the slides, three each, so the batch JSON (about 440 KB for the full set) and 32 thumbnails stay out of the main agent's context. Without them the main agent does the same steps slide by slide.

## Files

- `SKILL.md`: the agent instructions.
- `scripts/extract_live_data.ts`: prints the Jira keys to fetch, and writes the live data file from the saved `jira_batch_get_issues` results (the epics rule lives here).
- `scripts/slides_requests.ts`: deck builder; reads the curated data plus `--data <file>` and writes `plan.json`, one `batch-NN.json` per slide, and `order.json`.
- `scripts/compact_requests.ts`: run by the builder; rounds colors to three decimals and joins neighbouring table cell fills, so batches are about 8% smaller and Slides draws the same thing.
- `scripts/verify_slide.ts`: compares a slide read back from Slides with its batch (element ids, every text, fonts); a copy mistake shows up as a line per difference.
- `scripts/check_order.ts`: compares one `read_presentation` of the finished deck (`slides.objectId`) with `plan.json`, after `order.json` is sent and the starting slide deleted; it names each slide that is missing, extra or out of place (an identical copy in `tpm-initiative-review-deck`, checked by the repo's `scripts/skill-packages.test.ts`).
- `scripts/slides_api.ts`: the drawing helper the builder uses (an identical copy in each Slides skill, checked by the repo's `scripts/skill-packages.test.ts`).
- `scripts/package.json`: marks the scripts as ES modules, so they run the same under any host project's `package.json`.
- `references/run_details.md`: detail for Steps 1 to 5, the design decisions, and data refresh versus a curated change.
- `references/slides_flow.md`: create, send, and check the deck through the Google MCPs, with the sub-agent brief.
- `references/live_data_format.md`: live data file shape, the extract command, and validation rules.
- `assets/initiatives.json`: curated groups, initiative keys, owners, overviews, and table summaries.
- `tests/fixtures/live_data_sample.json`: sample live data (May 2026 snapshot) for tests only; `tests/fixtures/jira_batch_part*.json` are the same data as saved Jira results.

What the agent does when one of these is missing is in [SKILL.md — Instructions](../SKILL.md#instructions).

---

## Quality standards

The pass/fail checks for a delivered deck are in [SKILL.md — Quality rules](../SKILL.md#quality-rules).

---

## Common failure modes

- **No `Status Update` field, or more than one.** The run falls back to `customfield_24320`. On a site where that ID is a different field, every detail slide reads "No Status Update in Jira." and the builder prints a `slides_requests: warning` for each initiative. Many warnings in one run usually mean the field was not resolved, not that every owner skipped their update.
- **`slides_requests.ts` exits non-zero.** Nothing is written. The printed list names each problem, most often an initiative key missing from the data file (for example a new initiative added to `initiatives.json` but not fetched) or an epic without a name or status. Fix the data file and re-run; editing the script to get past it hides the gap in the deck.
- **Brand images missing.** Without an `--assets` file the deck has no logos, backgrounds, or section art, and the script only warns. Say so before the user shares it.
- **A slide spills or a table runs long.** The API accepts any geometry, so nothing fails at send time. The agent views every thumbnail; a table that passes the bottom margin is named in a warning and in the delivery note.
- **Slides requests written by hand.** A hand-composed request fails on a malformed field mask or leaves a slide half built. Send only the `batch-NN.json` and `order.json` files the script wrote.
- **Batches retyped instead of sent as written.** A sub-agent that copies a long batch can drop or change a character. `verify_slide.ts` reads the slide back and names the difference; the main agent deletes that slide and has it sent again from the unchanged batch.
- **Slides out of order.** Sub-agents send the batches in parallel, so each new slide lands at the end, and `order.json` moves each one to its place. A starting slide left behind, or a slide a sub-agent never sent, would shift the rest. `check_order.ts` reads the deck once and names each one; resend `order.json` for a slide out of place, report a missing slide, delete a starting slide the delete missed.
- **The main agent runs out of context.** Sending 32 batches and viewing 32 thumbnails in one context is about 1 MB of JSON plus the images. The sub-agent flow keeps only `plan.json`, the checklist, and one line per slide in the main context.
- **Live data typed by hand.** Retyping a megabyte of `issuelinks` loses epics or invents statuses. `extract_live_data.ts` reads the saved results and lists any key that was not fetched.
- **Parents counted as epics.** Counting every `Contents` link, or `outwardIssue` entries, puts the initiative's parent program into its epics table. Only child links whose `inwardIssue` is an Epic belong there.
- **Composition link renamed.** If the PMO link type is no longer `Contents` and the run keeps the default, every epics table comes out empty.
- **Deck built from the sample fixture.** `tests/fixtures/live_data_sample.json` is a May 2026 snapshot for tests. A deck built from it looks real but is months out of date.

---

## Related skills

- `tpm-status-report`: a written program status report. Use that when the output is a document rather than the portfolio deck.

## Changelog

| Version | Date | Author | Changes |
| --- | --- | --- | --- |
| 2.6.3 | 2026-12-11 | TPM Skills Repository | Name a non-Error throw in the file-read error message instead of printing undefined; no other behavior change |
| 2.6.2 | 2026-12-07 | TPM Skills Repository | Stops before fetching Jira when the Google Drive or Google Slides MCP is missing or not signed in (Prerequisites and Troubleshooting) |
| 2.6.1 | 2026-12-04 | TPM Skills Repository | A missing initiative stops the build and is named, as extract_live_data.ts requires, instead of a mark in the deck. The redo rule passes every earlier Jira result file plus the new one last. |
| 2.6.0 | 2026-12-04 | TPM Skills Repository | Sub-agents send and check the slides (three each, in parallel) so the batch JSON and thumbnails stay out of the main agent's context; verify_slide.ts compares each slide with its batch; check_order.ts confirms the finished deck's slide order against plan.json; the builder compacts batches (about 8% smaller) and writes order.json so batches can arrive in any order; extract_live_data.ts lists the Jira keys and writes the live data file from the saved batch-get results instead of the agent typing it; SKILL.md moves step detail and design decisions to references/run_details.md |
| 2.5.4 | 2026-12-02 | TPM Skills Repository | Write CLI output with process.stdout.write instead of console.log; output is byte-identical |
| 2.5.3 | 2026-11-27 | TPM Skills Repository | Replace validate-then-cast spots in scripts with type guards and assertion functions; same accepted inputs and error messages |
| 2.5.2 | 2026-11-27 | TPM Skills Repository | Internal TypeScript cleanup in the skill scripts: functions with three or more parameters, or a boolean flag, take one object argument; no change to the output. |
| 2.5.1 | 2026-11-27 | TPM Skills Repository | Internal TypeScript cleanup in the skill scripts: narrowing and type guards replace casts and non-null assertions; no change to the output. |
| 2.5.0 | 2026-12-02 | TPM Skills Repository | The scripts are TypeScript that Node runs directly: slides_requests.ts and slides_api.ts replace slides_requests.js and slides_api.js, and scripts/package.json keeps them ES modules under any host package.json. The only runtime requirement is Node 26 or newer; the Step 5 command and the test command change to .ts, and the output is unchanged. The shared Slides flow in references/slides_flow.md now says "the request builder" instead of naming slides_requests.js. SKILL.md describes the epic name size as it is built: one size per section, the largest from 7 to 15pt that fits the section's longest name, instead of a fixed 7pt. |
| 2.4.9 | 2026-12-02 | TPM Skills Repository | Prose pass 2026-12: edit the process reference wording for clarity; no change to what the skill does. |
| 2.4.8 | 2026-12-02 | TPM Skills Repository | Fixed the process-reference link to a What it produces section that no longer exists; it now points at Purpose, which lists the slides |
| 2.4.7 | 2026-11-30 | TPM Skills Repository | Added an Examples section to SKILL.md, moved process-reference.md into references/, started the description with the Triggers list, moved version and updated under metadata, listed every script in the Available Scripts table, references link only to SKILL.md and the tests folder is now tests/. No change to what the skill does. Also added Purpose, Prerequisites, Troubleshooting and Limitations sections and a list-format Instructions section to SKILL.md, moving that content out of other headings Moved `initiatives.json` from `references/` to `assets/`; the builder, tests and docs follow. Added the TPM PMO contact address to `metadata.author`, and the validator now checks it and that the first trigger phrase ends within 60 characters. Shortened the description to about 150 characters with a Not for: sentence (detail moved into Purpose and Task detection) and added error-handling and validation guidance to Troubleshooting. |
| 2.4.6 | 2026-11-27 | TPM Skills Repository | SKILL.md describes the epic name size as it is built: one size per section, the largest from 7 to 15pt that fits the section's longest name, instead of a fixed 7pt. |
| 2.4.5 | 2026-11-17 | TPM Skills Repository | process-reference.md tables print compact instead of padded; no change to what the skill does. Moves author and tags under metadata, adds an Instructions heading, rewords guardrail sentences so SkillEvaluator's autonomy, tool-access, persistence and package-runner rules do not match them, and prints every table compact; no change to what the skill does. |
| 2.4.4 | 2026-11-16 | TPM Skills Repository | Points a one-initiative share-out at tpm-initiative-review-deck, and says no skill covers a share-out of several. |
| 2.4.3 | 2026-11-14 | TPM Skills Repository | Removes narrating comments from scripts and code blocks; no change to behavior. |
| 2.4.2 | 2026-11-11 | TPM Skills Repository | Stop linking the sample fixture from live_data_format.md; the published plugin does not ship test/. |
| 2.4.1 | 2026-11-11 | TPM Skills Repository | Export resolveOutDir and writeOutputFile from shared slides_api.ts |
| 2.4.0 | 2026-11-05 | TPM Skills Repository | **Breaking:** the skill no longer writes a local `.pptx` or `.pdf`. It creates a Google Slides file in the requester's Drive and returns its link, only after a manual yes, so scheduled or unattended runs stop at that confirmation and need the Drive and Slides MCPs signed in. Saved prompts and automation that expect a local file must expect the link instead (File > Download in Slides gives a `.pptx` or `.pdf`); `generate.js`, `--out`, and the local brand-asset directory are gone, replaced by `slides_requests.ts --data <file> --out-dir <dir> [--assets <urls.json>]`. Build the deck as a Google Slides file through the Google Drive and Google Slides MCPs (slides_requests.ts writes the batchUpdate requests) instead of a PptxGenJS .pptx and PDF. Removes the vendored PptxGenJS/JSZip, smoke_generate.sh, and the local brand-asset directory; optional brand images come from an --assets file of public URLs. Adds a confirm-first Write gate for the Drive file. |
| 2.3.0 | 2026-10-29 | TPM Skills Repository | Adds Task detection and pass/fail Quality rules, stops when the Atlassian MCP server is missing, lists skill-specific failure modes, and keeps the BYOF key mapping in one place. |
| 2.2.2 | 2026-10-29 | TPM Skills Repository | Points a named-initiative stakeholder share-out at tpm-initiative-review. |
| 2.2.1 | 2026-10-06 | TPM Skills Repository | Description rewritten in third person so it reads correctly where hosts list skills. |
| 2.2.0 | 2026-09-29 | TPM Skills Repository | **Breaking:** `generate.js` now requires `--data <file>`. Automation or saved prompts that ran it bare or edited its inline data must write the live Jira JSON (see `references/live_data_format.md`) and pass it with `--data`. Runs no longer edit `generate.js`. Curated initiatives move to `references/initiatives.json`. Bad data and write failures exit 1. Status Update field resolved by name; epics limited to `Contents` child links; host-neutral PDF conversion |
| 2.1.0 | 2026-09-24 | TPM Skills Repository | Vendor PptxGenJS + JSZip so generate.js runs without NODE_PATH |
| 2.0.0 | 2026-09-22 | TPM Skills Repository | Skill id renamed from tpmo-initiative-report to tpm-initiative-report |
| 1.0.0 | 2026-05-21 | TPM Skills Repository | Initial TPMO initiative report generator |
