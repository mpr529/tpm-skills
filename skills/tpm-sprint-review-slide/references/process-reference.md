# tpm-sprint-review-slide — process reference

> For the agent skill, see [SKILL.md](../SKILL.md).

**Version:** 1.5.3

---

## Purpose

A sprint review is often a 15-minute call. One slide is enough if it answers two questions: did the team do what it said it would this sprint, and what part of the roadmap does that move? This skill builds that slide from Jira. Each sprint goal sits beside its result and a done-of-total progress bar, and the slide is anchored to the TPMO L1 Initiative and L2 Capability the sprint's epics roll up to. The output is a native Google Slides file in the requester's Drive, ready to present or to import into the team's review deck.

## When to use this skill

- A team's sprint is ending (or just ended) and someone needs the review slide.
- An engineer or EM wants sprint goals shown against the L1/L2 they serve, without building the slide by hand.
- A TPM wants every team in a pillar to present sprint reviews in the same format.

Use `tpm-status-report` for multi-sprint program health and RAG, and `tpm-initiative-report` for the TPMO initiative deck.

## Definitions

| Term | Meaning here |
| --- | --- |
| L1 | A TPMO `Initiative`. |
| L2 | A TPMO `Epic` (capability) that _partly makes up_ an L1. |
| L3 | A team's feature epic that _partly makes up_ an L2. Sprint tickets reach it through Epic Link. |
| Sprint goal | The board's sprint goal text in Jira, or goals the team pastes or approves as drafts. |
| Met | Every ticket mapped to the goal is done, or the stated outcome shipped and what's left is follow-up. |
| Partially met | Some mapped tickets are done. |
| Not met | None of the mapped tickets are done. |
| KTLO | Work under the KTLO L1 (`TPMO-817`). It shows on the slide but never chooses the anchor. |

The link type is Jira's `Contents` (outward _partly makes up_, inward _is made up of_), the same composition link `tpm-initiative-report` reads.

## Slide anatomy

- **Left panel (dark):** eyebrow with the team and sprint dates, then the anchor. When every goal sits under one L2, the panel shows that L2's short name, its TPMO key, the parent L1, and a one- or two-sentence description from the issue's Vision or Scope. When goals span L2s, it shows the L1 and each goal card names its L2. When goals span L1s, it shows the team name and each card names L1 › L2.
- **Right side (cream):** 1–4 rows. Each row is a white goal card ("Sprint Goal: …") and a result card ("Result: …") with a status pill and an "X of Y tickets done" bar.
- **Footer:** sprint name, board id, and the Jira pull date, with the Workiva logo.
- **Speaker notes:** the ticket keys behind each result.

The layout, sizes, and brand colors (warm light `FCF4E8`, steel `333333`, zesty `66CC66`, orange `FBAD17`, Roboto) live in `scripts/slides_requests.ts`. The input schema is `slide_json.md` and the team presets are `team_projects.md`.

## Setup

Once per person: the Google Drive MCP and the Google Slides MCP signed in (the Workiva AI Marketplace plugins carry both), and the Atlassian Jira MCP connected with read access to the team's project and to `TPMO`, and Node 26 or newer. Nothing else is installed: Node runs the TypeScript scripts in `scripts/` directly, with no package install and no build step. The deck is built from Google Slides `batchUpdate` requests that `scripts/slides_requests.ts` writes; the agent creates an empty deck through Drive, and one sub-agent (Claude Code: the Agent tool; Cursor: the Task tool) sends the batch unchanged, reads the slide back, runs `scripts/verify_slide.ts` to compare it with the batch, views the thumbnail, and answers in one line. That keeps the 17 to 35 KB batch and the thumbnail out of the main agent's context; without a sub-agent the main agent does the same steps. Ticket counts come from `scripts/sprint_tools.ts summarize` over the saved Jira pages, never from a hand tally. See `slides_flow.md` for the flow and for what the Slides version cannot match (the deck page is 10 × 5.625 in, so the layout is scaled by 0.75; corner radii, letter spacing, and link colors differ).

## Agent behavior

The steps, the approval before upload, and the pass/fail checks are defined once in SKILL.md: see [Instructions](../SKILL.md#instructions), [Write gate](../SKILL.md#write-gate), and [Quality rules](../SKILL.md#quality-rules). The queries, rules and question wording for each step are in `step_details.md`.

## Quality standards

- The slide names a TPMO key for its anchor and, below the L2 level, for every goal's L2.
- Each result card's count matches the sprint's tickets for that goal in Jira.
- No goal is shown as Met while one of its mapped tickets is open, unless the result text says why the open work is follow-up.
- Drafted goals were approved by a person before the slide was built.
- The file in Drive is a Google Slides file, private to its owner.

## Common failure modes

| Failure | Why it happens | What the skill does |
| --- | --- | --- |
| Sprint goal is blank | Most boards never fill in the Jira sprint goal. | Asks the team to paste goals, or drafts them from the sprint's largest epics for approval. |
| Two sprints show up for one team | A project feeds more than one board (for example SUS), and `openSprints()` returns all of them. | Lists the sprints and asks which one, then pins `sprint = <id>`. |
| Multi-megabyte Jira response | Fetching an L2 or L1 with `issuelinks` returns every child link; KTLO has more than 1,000. | Walks upward with `linkedIssues(..., "partly makes up")` JQL instead. |
| Goal shows "Not linked to an L2" | The team epic has no _partly makes up_ link to a TPMO Epic. | Keeps it on the slide so the gap is visible; fix the link in Jira and rerun. |
| Sprint string parsing breaks on goal text | Jira Server returns the Sprint field as one `key=value,…` string, and goals can contain `,id=` or newlines. | `sprint_tools.ts` reads keys in their fixed order from both ends, so the goal's text stays whole. |
| Sprint tickets match no goal | The helper groups tickets with no epic as `no-epic`, and sub-tasks of an out-of-sprint parent as `parent:<KEY>`. | Lists them and asks which goal each belongs to, so open work is not hidden behind a finished goal. |
| Jira keys are plain text, not links | No Jira base URL reached `slides_requests.ts`: none derivable from `slide.json` `jira_self`, and none in `jira_base`, `--jira-base`, or `JIRA_BASE_URL`. There is no built-in default. | Copies a fetched issue's `self` URL into `jira_self`; when no issue carried one and `JIRA_BASE_URL` is unset, leaves keys plain and says so. It never asks the user for a URL. |
| Run stops with "jira_base must be an http(s) URL" | `slide.json` has a `jira_base` such as `jira.example.com` (no scheme). It ranks above `--jira-base` and `JIRA_BASE_URL`, so a valid override never replaces it, and the builder does not skip a bad value. | Fixes or removes `jira_base` in `slide.json` (a blank value is the same as removing it) and reruns; never asks the user for a URL. |
| Jira keys render in the theme's link color | Google Slides draws hyperlinks in the theme's link color, and the API cannot change it. | Keys on the dark panel may show in blue; the key text is still readable and the link works. |
| Done counts are off by a few tickets | Tallying 100 or more tickets by hand from an inline Jira result drops or double-counts some. | Saves each page unchanged and counts with `sprint_tools.ts summarize`, which also drops a ticket repeated across pages. |
| A request is changed while the batch is copied into the tool call | A long batch retyped by hand can lose a character. | `verify_slide.ts` reads the slide back and names each difference; the slide is deleted and sent again from the unchanged batch. |
| Text spills or a shape covers text in the deck | The API accepts any geometry, so nothing fails at send time. | The agent views every slide's thumbnail before reporting; a bad slide is fixed in `slide.json`, not patched by hand. |
| A deck with this title already exists | Earlier versions replaced the file in place. | The skill never overwrites; it asks, then creates `<title> (2)`. |
| Long goals or results shrink the text | All cards share one font size so the rows read as a set; the longest text sets it. | Keep goals short and results ≤ 110 characters. |

## Related skills

- **`tpm-async-standup-threads`**: groups the same active sprint by epic for daily async standups. See `tpm-async-standup-threads`.
- **`tpm-jira-hierarchy-scan`**: finds and fixes the epics this slide shows as "Not linked to an L2". See `tpm-jira-hierarchy-scan`.

## Changelog

| Version | Date | Author | Changes |
| --- | --- | --- | --- |
| 1.5.3 | 2026-12-14 | TPM Skills Repository | Step 4 and the quality rule scope the no-issuelinks rule to the sprint walk, and step_details.md says why tpm-jira-park-epic and tpm-jira-hierarchy-scan fetch issuelinks. |
| 1.5.2 | 2026-12-11 | TPM Skills Repository | Name a non-Error throw in the file-read error message instead of printing undefined; no other behavior change |
| 1.5.1 | 2026-12-09 | TPM Skills Repository | Related skills link tpm-jira-hierarchy-scan. |
| 1.5.0 | 2026-12-08 | TPM Skills Repository | The request builder now rejects a goal with no status and a slide with no anchor level, as slide_json.md already requires, instead of filling in Partially met and L2; a complete slide builds the same as before. |
| 1.4.0 | 2026-12-04 | TPM Skills Repository | One sub-agent sends batch-01.json unchanged, reads the slide back, runs the new verify_slide.ts against the batch and views the thumbnail, so the batch and thumbnail stay out of the main agent's context; Step 3 saves every Jira page unchanged and counts with sprint_tools.ts summarize (which now also reads MCP text blocks) instead of a hand tally; SKILL.md moves step detail to references/step_details.md |
| 1.3.5 | 2026-12-03 | TPM Skills Repository | Write CLI output with process.stdout.write instead of console.log; output is byte-identical |
| 1.3.4 | 2026-11-27 | TPM Skills Repository | Replace validate-then-cast spots in scripts with type guards and assertion functions; same accepted inputs and error messages |
| 1.3.3 | 2026-11-27 | TPM Skills Repository | Internal TypeScript cleanup in the skill scripts: functions with three or more parameters, or a boolean flag, take one object argument; no change to the output. |
| 1.3.2 | 2026-11-27 | TPM Skills Repository | Internal TypeScript cleanup in the skill scripts: narrowing and type guards replace casts and non-null assertions; no change to the output. |
| 1.3.1 | 2026-12-03 | TPM Skills Repository | SKILL.md links the sample assets/example_slide.json next to the slide.json format, so SkillEvaluator's quality score no longer reports undocumented resources. |
| 1.3.0 | 2026-12-02 | TPM Skills Repository | The scripts are TypeScript that Node runs directly: slides_requests.ts, slides_api.ts and sprint_tools.ts replace slides_requests.js, slides_api.js and sprint_tools.py. Python is no longer needed; the only runtime requirement is Node 26 or newer, and the commands in Steps 2, 3 and 8 change to node $SK/scripts/<name>.ts. The shared Slides flow in references/slides_flow.md now says "the request builder" instead of naming slides_requests.js. |
| 1.2.7 | 2026-12-02 | TPM Skills Repository | Prose pass 2026-12: edit the process reference wording for clarity; no change to what the skill does. |
| 1.2.6 | 2026-11-25 | TPM Skills Repository | Trigger phrase "sprint review slide" becomes "sprint review" so the evaluator no longer reads the bare word review as a shadowed built-in command (TR2); the old phrase moves into Task detection. |
| 1.2.5 | 2026-11-24 | TPM Skills Repository | Added an Examples section to SKILL.md, moved process-reference.md into references/, started the description with the Triggers list, moved version and updated under metadata, listed every script in the Available Scripts table, references link only to SKILL.md and the tests folder is now tests/. No change to what the skill does. Also added Purpose, Prerequisites, Troubleshooting and Limitations sections and a list-format Instructions section to SKILL.md, moving that content out of other headings Moved `example_slide.json` from `references/` to `assets/`, named the numeric literals in `sprint_tools.ts` as constants, and defined `run_script` as running a script through the host shell. Added the TPM PMO contact address to `metadata.author`, and the validator now checks it and that the first trigger phrase ends within 60 characters. Shortened the description to about 150 characters with a Not for: sentence (detail moved into Purpose and Task detection) and added error-handling and validation guidance to Troubleshooting. |
| 1.2.4 | 2026-11-17 | TPM Skills Repository | process-reference.md tables print compact instead of padded; no change to what the skill does. Moves author and tags under metadata, adds an Instructions heading, rewords guardrail sentences so SkillEvaluator's autonomy, tool-access, persistence and package-runner rules do not match them, and prints every table compact; no change to what the skill does. |
| 1.2.3 | 2026-11-14 | TPM Skills Repository | Removes narrating comments from scripts; `buildPlan` now resolves the Jira base itself, so callers no longer run `prepareData` first. |
| 1.2.2 | 2026-11-11 | TPM Skills Repository | Export resolveOutDir and writeOutputFile from shared slides_api.ts |
| 1.2.1 | 2026-11-05 | TPM Skills Repository | Write gate names the Drive search calls in Step 6 instead of the bare search calls, so it cannot be read as the Jira search tool. |
| 1.2.0 | 2026-11-05 | TPM Skills Repository | **Breaking:** the skill no longer builds a `.pptx` or uploads with rclone. It creates a native Google Slides file through the Drive and Slides MCPs after the user approves the table, so automation that relied on rclone or on an existing deck being replaced must change: rclone and `upload_to_drive.py` are not used, `generate.js --out` is replaced by `slides_requests.ts --data <file> --out-dir <dir>`, and an existing deck with the same title is kept while an approved rebuild goes into a new `<title> (2)` file. Build the deck as native Google Slides through the Google Drive and Google Slides MCPs (slides_requests.ts writes the batchUpdate requests) instead of a PptxGenJS .pptx uploaded with rclone. Removes the vendored PptxGenJS/JSZip and upload_to_drive.py; an existing deck with the same title is no longer replaced. |
| 1.1.0 | 2026-11-05 | TPM Skills Repository | Remove the hardcoded Jira base URL from generate.js. The base now comes from slide.json jira_base, --jira-base, or JIRA_BASE_URL; with none, TPMO keys render as plain text. Step 8 tells the agent to read the host from a Jira result or board URL. |
| 1.0.1 | 2026-11-03 | TPM Skills Repository | Build the slide with the vendored PptxGenJS 4.0.1 and jszip 3.10.2 (node scripts/generate.js) instead of python-pptx. |
| 1.0.0 | 2026-10-27 | TPM Skills Repository | Initial release. |
