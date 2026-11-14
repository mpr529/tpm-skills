# tpm-sprint-review-slide — process reference

> For the agent skill, see [SKILL.md](SKILL.md).

**Version:** 1.2.3

---

## Purpose

A sprint review is often a 15-minute call. One slide is enough if it answers two
questions: did the team do what it said it would this sprint, and what part of the
roadmap does that move? This skill builds that slide from Jira. Each sprint goal sits
beside its result and a done-of-total progress bar, and the slide is anchored to the
TPMO L1 Initiative and L2 Capability the sprint's epics roll up to. The output is a
native Google Slides file in the requester's Drive, ready to present or to import into
the team's review deck.

## When to use this skill

- A team's sprint is ending (or just ended) and someone needs the review slide.
- An engineer or EM wants sprint goals shown against the L1/L2 they serve, without
  building the slide by hand.
- A TPM wants every team in a pillar to present sprint reviews in the same format.

Use `tpm-status-report` for multi-sprint program health and RAG, and
`tpm-initiative-report` for the TPMO initiative deck.

## Definitions

| Term          | Meaning here                                                                                         |
| ------------- | ---------------------------------------------------------------------------------------------------- |
| L1            | A TPMO `Initiative`.                                                                                 |
| L2            | A TPMO `Epic` (capability) that _partly makes up_ an L1.                                             |
| L3            | A team's feature epic that _partly makes up_ an L2. Sprint tickets reach it through Epic Link.       |
| Sprint goal   | The board's sprint goal text in Jira, or goals the team pastes or approves as drafts.                |
| Met           | Every ticket mapped to the goal is done, or the stated outcome shipped and what's left is follow-up. |
| Partially met | Some mapped tickets are done.                                                                        |
| Not met       | None of the mapped tickets are done.                                                                 |
| KTLO          | Work under the KTLO L1 (`TPMO-817`). It shows on the slide but never chooses the anchor.             |

The link type is Jira's `Contents` (outward _partly makes up_, inward _is made up of_), the
same composition link `tpm-initiative-report` reads.

## Slide anatomy

- **Left panel (dark):** eyebrow with the team and sprint dates, then the anchor. When
  every goal sits under one L2, the panel shows that L2's short name, its TPMO key, the
  parent L1, and a one- or two-sentence description from the issue's Vision or Scope.
  When goals span L2s, it shows the L1 and each goal card names its L2. When goals span
  L1s, it shows the team name and each card names L1 › L2.
- **Right side (cream):** 1–4 rows. Each row is a white goal card ("Sprint Goal: …") and
  a result card ("Result: …") with a status pill and an "X of Y tickets done" bar.
- **Footer:** sprint name, board id, and the Jira pull date, with the Workiva logo.
- **Speaker notes:** the ticket keys behind each result.

The layout, sizes, and brand colors (warm light `FCF4E8`, steel `333333`, zesty
`66CC66`, orange `FBAD17`, Roboto) live in `scripts/slides_requests.js`. The input schema is
[references/slide_json.md](references/slide_json.md) and the team presets are
[references/team_projects.md](references/team_projects.md).

## Setup

Once per person: the Google Drive MCP and the Google Slides MCP signed in (the Workiva AI
Marketplace plugins carry both), and the Atlassian Jira MCP connected with read access to
the team's project and to `TPMO`. Nothing else is installed. The deck is built from
Google Slides `batchUpdate` requests that `scripts/slides_requests.js` writes; the agent
creates an empty deck through Drive, sends the requests, and checks each slide's
thumbnail. See [references/slides_flow.md](references/slides_flow.md) for the flow and for
what the Slides version cannot match (the deck page is 10 × 5.625 in, so the layout is
scaled by 0.75; corner radii, letter spacing, and link colors differ).

## Agent behavior

The steps, the approval before upload, and the pass/fail checks are defined once in
SKILL.md: see [Steps](SKILL.md#steps), [Write gate](SKILL.md#write-gate), and
[Quality rules](SKILL.md#quality-rules).

## Quality standards

- The slide names a TPMO key for its anchor and, below the L2 level, for every goal's L2.
- Each result card's count matches the sprint's tickets for that goal in Jira.
- No goal is shown as Met while one of its mapped tickets is open, unless the result
  text says why the open work is follow-up.
- Drafted goals were approved by a person before the slide was built.
- The file in Drive is a Google Slides file, private to its owner.

## Common failure modes

| Failure                                           | Why it happens                                                                                                                                                                                             | What the skill does                                                                                                                                                            |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Sprint goal is blank                              | Most boards never fill in the Jira sprint goal.                                                                                                                                                            | Asks the team to paste goals, or drafts them from the sprint's largest epics for approval.                                                                                     |
| Two sprints show up for one team                  | A project feeds more than one board (for example SUS), and `openSprints()` returns all of them.                                                                                                            | Lists the sprints and asks which one, then pins `sprint = <id>`.                                                                                                               |
| Multi-megabyte Jira response                      | Fetching an L2 or L1 with `issuelinks` returns every child link; KTLO has more than 1,000.                                                                                                                 | Walks upward with `linkedIssues(..., "partly makes up")` JQL instead.                                                                                                          |
| Goal shows "Not linked to an L2"                  | The team epic has no _partly makes up_ link to a TPMO Epic.                                                                                                                                                | Keeps it on the slide so the gap is visible; fix the link in Jira and rerun.                                                                                                   |
| Sprint string parsing breaks on goal text         | Jira Server returns the Sprint field as one `key=value,…` string, and goals can contain `,id=` or newlines.                                                                                                | `sprint_tools.py` reads keys in their fixed order from both ends, so the goal's text stays whole.                                                                              |
| Sprint tickets match no goal                      | The helper groups tickets with no epic as `no-epic`, and sub-tasks of an out-of-sprint parent as `parent:<KEY>`.                                                                                           | Lists them and asks which goal each belongs to, so open work is not hidden behind a finished goal.                                                                             |
| Jira keys are plain text, not links               | No Jira base URL reached `slides_requests.js`: none derivable from `slide.json` `jira_self`, and none in `jira_base`, `--jira-base`, or `JIRA_BASE_URL`. There is no built-in default.                     | Copies a fetched issue's `self` URL into `jira_self`; when no issue carried one and `JIRA_BASE_URL` is unset, leaves keys plain and says so. It never asks the user for a URL. |
| Run stops with "jira_base must be an http(s) URL" | `slide.json` has a `jira_base` such as `jira.example.com` (no scheme). It ranks above `--jira-base` and `JIRA_BASE_URL`, so a valid override never replaces it, and the builder does not skip a bad value. | Fixes or removes `jira_base` in `slide.json` (a blank value is the same as removing it) and reruns; never asks the user for a URL.                                             |
| Jira keys render in the theme's link color        | Google Slides draws hyperlinks in the theme's link color, and the API cannot change it.                                                                                                                    | Keys on the dark panel may show in blue; the key text is still readable and the link works.                                                                                    |
| Text spills or a shape covers text in the deck    | The API accepts any geometry, so nothing fails at send time.                                                                                                                                               | The agent views every slide's thumbnail before reporting; a bad slide is fixed in `slide.json`, not patched by hand.                                                           |
| A deck with this title already exists             | Earlier versions replaced the file in place.                                                                                                                                                               | The skill never overwrites; it asks, then creates `<title> (2)`.                                                                                                               |
| Long goals or results shrink the text             | All cards share one font size so the rows read as a set; the longest text sets it.                                                                                                                         | Keep goals short and results ≤ 110 characters.                                                                                                                                 |

## Related skills

- **`tpm-async-standup-threads`** — groups the same active sprint by epic for daily async
  standups. See [`../tpm-async-standup-threads/SKILL.md`](../tpm-async-standup-threads/SKILL.md).

## Changelog

| Version | Date       | Author                | Changes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------- | ---------- | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.2.3   | 2026-11-14 | TPM Skills Repository | Removes narrating comments from scripts; `buildPlan` now resolves the Jira base itself, so callers no longer run `prepareData` first.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 1.2.2   | 2026-11-11 | TPM Skills Repository | Export resolveOutDir and writeOutputFile from shared slides_api.js                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 1.2.1   | 2026-11-05 | TPM Skills Repository | Write gate names the Drive search calls in Step 6 instead of the bare search calls, so it cannot be read as the Jira search tool.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 1.2.0   | 2026-11-05 | TPM Skills Repository | **Breaking:** the skill no longer builds a `.pptx` or uploads with rclone. It creates a native Google Slides file through the Drive and Slides MCPs after the user approves the table, so automation that relied on rclone or on an existing deck being replaced must change: rclone and `upload_to_drive.py` are not used, `generate.js --out` is replaced by `slides_requests.js --data <file> --out-dir <dir>`, and an existing deck with the same title is kept while an approved rebuild goes into a new `<title> (2)` file. Build the deck as native Google Slides through the Google Drive and Google Slides MCPs (slides_requests.js writes the batchUpdate requests) instead of a PptxGenJS .pptx uploaded with rclone. Removes the vendored PptxGenJS/JSZip and upload_to_drive.py; an existing deck with the same title is no longer replaced. |
| 1.1.0   | 2026-11-05 | TPM Skills Repository | Remove the hardcoded Jira base URL from generate.js. The base now comes from slide.json jira_base, --jira-base, or JIRA_BASE_URL; with none, TPMO keys render as plain text. Step 8 tells the agent to read the host from a Jira result or board URL.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 1.0.1   | 2026-11-03 | TPM Skills Repository | Build the slide with the vendored PptxGenJS 4.0.1 and jszip 3.10.2 (node scripts/generate.js) instead of python-pptx.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 1.0.0   | 2026-10-27 | TPM Skills Repository | Initial release.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
