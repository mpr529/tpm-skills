# tpm-pillar-review-deck — process reference

> For the agent skill, see [SKILL.md](SKILL.md).

**Version:** 1.3.0

---

## Purpose

A Pillar Review is the recurring session where a product pillar's leads (PM, Eng, UX, TPM) meet senior P&T leadership. This skill builds the deck for it in Google Slides by copying a clean template and filling it from the previous review's deck, Jira, the Product Review Sign-Up Sheet, and the TPM's own input.

The deck puts recent launches first and asks for evidence on each one. Every milestone row carries data, metrics, or customer feedback, or it says **Data/feedback pending** in amber so the gap is visible in the room. The goal is a habit of reviewing what shipped, not just what is planned.

## When to use this skill

- A TPM is preparing the next Pillar Review for their pillar.
- A pillar is holding its first review and needs the standard deck.

Use a different skill for a named-initiative stakeholder share-out (`tpm-initiative-review`), the curated TPMO portfolio deck (`tpm-initiative-report`), a written status report (`tpm-status-report`), or one team's sprint review slide (`tpm-sprint-review-slide`).

## Deck anatomy

The order and look come from the Sustainability Pillar Review of Nov 4, 2026. The template is a clean copy of that deck: the same layout and theme, with every Sustainability-specific value replaced by a `{{TOKEN}}` or a placeholder row.

| #       | Slide                                       | Filled from                                                                                                                           |
| ------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| 1       | Title                                       | Pillar, review date, pillar leads, senior leadership, session id                                                                      |
| 2       | Agenda                                      | Fixed items with times; a key topic titles prompt; appendix slide range                                                               |
| 3       | Milestones achieved since previous review   | Jira C0 / EAP / GA dates in the review window, plus TPM-supplied evidence                                                             |
| 4       | Action items from previous review           | The previous deck's "Actions & Next Steps" table, with a status per item                                                              |
| 5–7     | Key topics (3)                              | Placeholders only; the TPM writes them in the deck                                                                                    |
| 8       | Product review rollup                       | The pillar's tab of the Product Review Sign-Up Sheet, in the review window                                                            |
| 9       | Demo candidates for All P&T Product Reveals | Proposed from milestones and product reviews; the TPM confirms                                                                        |
| 10      | Actions & next steps from current review    | Left blank; captured live in the meeting                                                                                              |
| 11      | Appendix divider                            | Jira as-of date                                                                                                                       |
| 12 to N | One slide per L1 initiative                 | Pillar L1s: every L2. Another pillar's L1: every pillar-labeled L2 that rolls up to it. Allocation is —% on the L1 and each listed L2 |

Slide 10 is intentionally blank. The next review's slide 4 is read from it, so the loop closes from one review to the next.

The key topic slides are always built with bracketed prompts such as `[Owner]`, and the agent suggests no topics. The TPM writes them in the deck after it is built: they are the most pressing items for the pillar to raise with senior leadership, and choosing them is the TPM's call.

The appendix starts with the TPMO Initiatives carrying the pillar's Jira label (Intelligence `pxf`, Platform `platform`, GRC `grc`, Sustainability `sm`; the table is in [references/data_sources.md](references/data_sources.md#pillar--jira-label)). It then adds an L1 owned by another pillar when an L2 carries this pillar's label and rolls up to that L1. The slide lists every such L2, including one that also sits under a pillar L1, and the tagline names the owning pillar. An L2's Customer Zero date comes from the `Customer Zero Date` heading in its Jira description; EAP and GA come from their date fields.

## How the deck is built

1. The agent collects inputs and shows a summary for approval.
2. It writes one `review.json` ([references/review_json.md](references/review_json.md)).
3. `scripts/build_requests.js` validates the file and writes ordered batch files of Slides API requests.
4. The agent copies the template with Drive `copy_file`, sends the batches, and views every slide's thumbnail.

The script exists because the tables and appendix lists need exact character ranges for styling, which is error-prone by hand. It duplicates the prototype appendix slide once per L1, adds table rows, replaces tokens page by page, and styles each cell from the template's theme colors. The template's ids and tokens are listed in [references/template_contract.md](references/template_contract.md).

## Setup

- Google Drive and Google Slides MCPs, signed in. The Atlassian MCP for Jira. The Google Sheets MCP for the Product Review Sign-Up Sheet.
- Node.js (the repo's `.nvmrc` major or newer). Nothing to install.
- View access to the template deck (`1Z3m1_leBdJw4NPmSxaabJ5eFQyhdv2SDpTRqPulVNGo`, "Pillar Review Template (1.2.0)"). It is shared with all of Workiva as Viewer. Copying needs view access only. Skill 1.1.1 and earlier copied `1W6Gjt9HpxmOq0QvKJh_6_HnwIWKCQ8g0Qn-J5-fTtXc`; that file is unchanged for those versions.
- Read access to the Product Review Sign-Up Sheet and to the previous review's deck.

## Changing the template

Edit the template only through a copy you control, and keep every object id and token in [references/template_contract.md](references/template_contract.md). If you add, remove, or rename an id or token, change the contract, `scripts/build_requests.js`, and its tests together. The skill checks the copied deck's slide ids before sending a batch and stops if they differ.

## Quality standards

Pass/fail rules for a finished output are in [SKILL.md — Quality rules](SKILL.md#quality-rules). State each rule once, there.

## Common failure modes

- **Launches without evidence.** A milestone row with only "GA shipped" tells leadership nothing. Ask the TPM for adoption, usage, support volume, or customer quotes for each launch. If none exists yet, leave `evidence` empty so the row says Data/feedback pending. Never invent a metric.
- **Wrong review window.** Milestones and product reviews must fall after the previous review and on or before this one. Using the quarter instead double-counts launches already shown last time.
- **Stale previous actions.** Read the previous deck's actions table and ask the TPM for the current status of each. Do not mark an item Done because its due date passed.
- **Filling in key topics.** The agent must not draft or suggest key topics, even from at-risk L2s. Leave the prompts for the TPM.
- **Missing L1s.** A TPMO Initiative without the pillar's label is not found by the L1 search. When the TPM expects an initiative that is missing, add it by key and suggest fixing the label in Jira.
- **L2s under another pillar's L1 left out.** Walking down from the pillar's L1s misses an L2 that carries the pillar label and rolls up to an L1 without it. Those L2s go on a slide for that other L1, including an L2 that also appears under a pillar L1. The rest of that L1's children stay off the slide.
- **Missing Customer Zero dates.** A C0 written under a different heading or as `MM/DD/YY` is not read. Show the raw text to the TPM rather than guessing the date.
- **Editing the template or the previous deck.** The skill copies the template and only reads the previous deck. A write to either one changes every future review or rewrites history.
- **Sending a batch twice.** Row inserts and text inserts are not idempotent. If a batch result was not seen, read the slide before resending.
- **A failed fill mid-run.** A copy that stops partway through batches is still titled like a real review deck. Ask the TPM to trash or rename it before rebuilding; never leave it for the next run's "previous review" search to pick up. That search accepts the ` (N)` suffix and prefers the highest one for a date, so a good rebuild is found even when an older copy with the same date is left behind.
- **Overflowing slides.** Each table holds six rows, and the appendix lists eleven L2s per initiative. The script rejects more rows and folds extra L2s into a "+N more" line. An L2 name over 32 characters is rejected so the allocation and status columns stay aligned. Merge rows or move detail to speaker notes instead of shrinking fonts.
- **Allocation.** Every appendix L1 and listed L2 prints —%. The TPM types over it in the deck when they have a percent.
- **Template not shared.** `copy_file` fails with not found or permission denied when the template has not been shared with the TPM running the skill.

## Related skills

- `tpm-initiative-review`: a stakeholder share-out deck for named TPMO initiatives. It reads the same L1/L2 hierarchy and Jira fields.
- `tpm-initiative-report`: the curated TPMO portfolio deck.
- `tpm-status-report`: a written program status report with RAG health.
- `tpm-sprint-review-slide`: one slide for a team's sprint review.

## Changelog

| Version | Date       | Author                | Changes                                                                                                                                                                               |
| ------- | ---------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.3.0   | 2026-11-16 | TPM Skills Repository | Reads the L1 TPM from the Jira assignee, then the TPM Lead heading, instead of the retired PMO Lead heading, and reads the North Star Metric heading whatever date its title carries. |
| 1.2.1   | 2026-11-14 | TPM Skills Repository | Removes narrating comments from scripts and code blocks; no change to behavior.                                                                                                       |
| 1.2.0   | 2026-11-13 | TPM Skills Repository | New template file `1Z3m1_leBdJw4NPmSxaabJ5eFQyhdv2SDpTRqPulVNGo` (1.2.0) with allocation column; appendix shows —% on each L1 and L2; L2 names capped at 32 characters.               |
| 1.1.1   | 2026-11-13 | TPM Skills Repository | Address review: keep in-window Done L2s, read the other L1's description, and limit the cross-pillar epic search to TPMO.                                                             |
| 1.1.0   | 2026-11-12 | TPM Skills Repository | The appendix lists pillar L2s that roll up to an L1 owned by another pillar, on that L1's slide.                                                                                      |
| 1.0.1   | 2026-11-10 | TPM Skills Repository | Address PR #318 review: appendix limits, validation, retry flow, shared slides_api guard; previous-review search accepts `(N)` copy suffixes                                          |
| 1.0.0   | 2026-11-10 | TPM Skills Repository | Initial release.                                                                                                                                                                      |
