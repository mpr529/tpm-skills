# tpm-pillar-review-deck — process reference

> For the agent skill, see [SKILL.md](SKILL.md).

**Version:** 1.3.0

---

## Purpose

A Pillar Review is the recurring session where a product pillar's leads (PM, Eng, UX, TPM) meet senior P&T leadership. This skill builds the deck for it in Google Slides by copying a clean template and filling it from the previous review's deck, Jira, the Product Review Sign-Up Sheet, and the TPM's own input.

The deck puts recent launches first and asks for evidence on each one. Every milestone row carries data, metrics, or customer feedback where the TPM has it; a launch without any shows its remarks alone, and the slide's speaker notes list it as still owing data or feedback so the presenter can speak to the gap. The goal is a habit of reviewing what shipped, not just what is planned.

The Pillar Review is not a status walk-through: its middle is three key topics, the things senior leadership should decide, unblock, or hear about now. When a pillar holds prep meetings first (Initiative Reviews or deep dives, on whatever day and cadence it chooses), those meetings already surfaced the candidates. The skill treats each meeting's transcript and pre-read deck as the record, because the real conversation happens in the deep dive and Gemini's summary loses most of it. It proposes candidates with the timestamps or slides they came from, and drafts the ones the TPM picks. The TPM approves every word before it reaches the deck.

## When to use this skill

- A TPM is preparing the next Pillar Review for their pillar.
- A pillar is holding its first review and needs the standard deck.

Use a different skill for a named-initiative stakeholder share-out (`tpm-initiative-review`), the curated TPMO portfolio deck (`tpm-initiative-report`), a written status report (`tpm-status-report`), or one team's sprint review slide (`tpm-sprint-review-slide`).

## Deck anatomy

The order and look come from the Sustainability Pillar Review of Nov 4, 2026. The template is a clean copy of that deck: the same layout and theme, with every Sustainability-specific value replaced by a `{{TOKEN}}` or a placeholder row.

| #       | Slide                                             | Filled from                                                                                                                           |
| ------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| 1       | Title                                             | Pillar, review date, pillar leads, senior leadership, session id                                                                      |
| 2       | Agenda                                            | Short item names, times, and slide numbers, rewritten from the slide list                                                             |
| 3       | Shipped since last review                         | Jira C0 / EAP / GA dates in the review window, plus TPM-supplied evidence                                                             |
| 4       | Board roadmap check (when a board deck is given)  | The latest BoD update's items for the pillar against Jira and prep meetings                                                           |
| 5       | Key efforts by solution (when the TPM names them) | The pillar's other capabilities and asks, most urgent first                                                                           |
| 6       | Last review's actions                             | The previous deck's actions table, with a status per item                                                                             |
| 7–9     | Key topics (3)                                    | Topics the TPM approved from prep meetings; else prompts for the TPM                                                                  |
| 10      | Product reviews                                   | Product Review Sign-Up Sheet rows for the pillar's L1s, any tab, in window                                                            |
| 11      | Demo candidates                                   | Proposed from milestones and product reviews; the TPM confirms                                                                        |
| 12      | Today's actions                                   | Left blank; captured live in the meeting                                                                                              |
| 13      | Appendix divider                                  | Jira as-of date                                                                                                                       |
| 14 to N | One slide per L1 initiative                       | Pillar L1s: every L2. Another pillar's L1: every pillar-labeled L2 that rolls up to it. Allocation is —% on the L1 and each listed L2 |

Without a board deck or key efforts, slides 4 or 5 are left out and the slides after them move up.

Today's actions slide is intentionally blank. The next review's "Last review's actions" slide is read from it, so the loop closes from one review to the next.

The deck is written for executives who scan. Slide titles are short and state the point, template subtitles are cut to one line, and key topic cards hold short phrases, one point per line. No slide prints a Jira key or a gray source note: each slide's keys and sources are in its speaker notes, under a `Reference` line, where the presenter can find them. The aim is a deck that starts conversations, not one that walks through status.

The board roadmap check keeps the pillar honest with what the Board of Directors was told. P&T's monthly BoD update shows a roadmap by month with a status per item. The slide takes the pillar's items on it and calls each one: ships this month, redirect (the date, gate, or status no longer holds, or the item quietly left the roadmap), move up (it now lands earlier than the board was told), hold (the board's date stands until an open question settles), dependency, add (a launch the board deck misses), shipped, or on plan. Each row sits under the group of work it belongs to: Current representation shows the item as the board deck does today, Status says what is true now, and Action holds the call with a short line for the next board update under it, which the TPM approves. Now and Next are phrases, not sentences, so an executive reads a row at a glance. The slide prints no Jira keys and stays close to the board deck's own view.

The board deck is a hand-picked cross-section, so a lot of a pillar's work, some of it large and strategic, never appears there. The key efforts slide follows it and gives that work a place to show wins and risks. Rows are organized by what the work drives, since that is how leadership ties work to solutions and use cases, and each effort combines L2s and asks (one line for the activity data work, one for the BYOK asks) rather than listing Jira tickets. The groups come first: an L2 that also makes up an outcome outside the pillar, such as Agentic Multi-Entity Reporting, groups under that outcome; other work groups by capability family (Data products, BI, Builder Data Hub); and asks other teams logged with the pillar join the group they serve. The TPM approves the groups, and the plan lists every key neither slide shows. The two slides are a pair: the same groups under an Initiative/Use Case (L1) column, the same columns and widths, and a wider gap where each group starts. The key efforts slide reads from the top down by urgency, at risk first, then on track, then not started, so leadership sees the risks before the routine. Board items sit on the board slide and everything else on the key efforts slide, so nothing shows twice. This came from the first Data Foundation review's prep, where the leads found the board view too thin to cover the pillar's work, asked for the two slides to read as one, and then for groups that show leadership the solutions and use cases the work drives.

The key topic slides are the most pressing items for the pillar to raise with senior leadership, and choosing them is the TPM's call. With prep meetings in the window, the agent proposes up to five candidates, each with the transcript timestamps or deck slide it came from; the TPM picks up to three and approves each draft. Each slide has Where we are, Options, and Ask of leadership cards plus a time horizon, owner, and the solution or launch it supports. The agent writes a field only from what the meetings said; anything else, and any slide without a topic, keeps its bracketed prompt (such as `[Owner]`) for the TPM to write in the deck. With no prep meetings, all three slides are prompts.

The appendix starts with the TPMO Initiatives carrying the pillar's Jira label (Intelligence `pxf`, Platform `platform`, GRC `grc`, Sustainability `sm`, Data Foundation `data_foundation`; the table is in [references/data_sources.md](references/data_sources.md#pillar--jira-label)). It then adds an L1 owned by another pillar when an L2 carries this pillar's label and rolls up to that L1. The slide lists every such L2, including one that also sits under a pillar L1, and the tagline names the owning pillar. An L2's Customer Zero date comes from the `Customer Zero Date` heading in its Jira description; EAP and GA come from their date fields.

## How the deck is built

1. The agent collects inputs and shows a summary for approval.
2. It writes one `review.json` ([references/review_json.md](references/review_json.md)).
3. `scripts/build_requests.js` validates the file and writes ordered batch files of Slides API requests.
4. The agent copies the template with Drive `copy_file`, sends the batches, fills the speaker notes with a notes-only update, and views every slide's thumbnail.

### Updating a deck in place

TPMs edit the deck between the build and the meeting: rewording a board row, fixing a lead's name, adding detail to a key topic card. When the data changes after that (new Jira dates, evidence for a launch, an approved key topic, a board slide), the skill updates that deck rather than building a new one, so those edits survive and the link people already have keeps working.

The agent reads the deck with `read_presentation` and passes it to the script with `--deck`. The script compares the deck's text with `review.json` and writes only what differs: table cells, the short titles, the agenda, the appendix L2 lists, the speaker notes below their `Reference` line, and key topic fields that still show their prompt. It deletes the gray notes an older deck still has. It never rewrites key topic text, the title slide, or today's actions. Every overwrite is listed with the deck's current text and the new text. The TPM picks the ones that are their own edits, the agent rebuilds with `--keep`, and nothing is written until the TPM approves the final list. The first write is tied to the deck's revision, so an edit made between the read and the write stops the update instead of being overwritten.

The script exists because the tables and appendix lists need exact character ranges for styling, which is error-prone by hand. It duplicates the prototype appendix slide once per L1, adds table rows, replaces tokens page by page, and styles each cell from the template's theme colors. The template's ids and tokens are listed in [references/template_contract.md](references/template_contract.md).

## Setup

- Google Drive and Google Slides MCPs, signed in. The Atlassian MCP for Jira. The Google Sheets MCP for the Product Review Sign-Up Sheet.
- Node.js (the repo's `.nvmrc` major or newer). Nothing to install.
- View access to the template deck (`1Z3m1_leBdJw4NPmSxaabJ5eFQyhdv2SDpTRqPulVNGo`, "Pillar Review Template (1.2.0)"). It is shared with all of Workiva as Viewer. Copying needs view access only. Skill 1.1.1 and earlier copied `1W6Gjt9HpxmOq0QvKJh_6_HnwIWKCQ8g0Qn-J5-fTtXc`; that file is unchanged for those versions.
- Read access to the Product Review Sign-Up Sheet and to the previous review's deck.
- For drafted key topics: read access to each prep meeting's Gemini notes (with transcript) and pre-read deck. Gemini saves notes in the meeting organizer's Drive and shares them with invitees; the transcript is only there when transcription was on, so ask organizers to turn it on.

## Changing the template

Edit the template only through a copy you control, and keep every object id and token in [references/template_contract.md](references/template_contract.md). If you add, remove, or rename an id or token, change the contract, `scripts/build_requests.js`, and its tests together. The skill checks the copied deck's slide ids before sending a batch and stops if they differ.

## Quality standards

Pass/fail rules for a finished output are in [SKILL.md — Quality rules](SKILL.md#quality-rules). State each rule once, there.

## Common failure modes

- **Jira keys and L2 lists on executive slides.** Leadership cannot make sense of ticket numbers. Name the board item, the effort, or the solution; keep keys in `review.json` and the speaker notes.
- **Work that is not on the board deck.** It still needs a place to report wins and risks. Put it on the key efforts slide under its solution instead of stretching the board slide.
- **A key topic with no "who is it for".** Tie each topic to the solution or launch it serves; without that, leadership cannot judge how much it matters.
- **Repeating a demo.** An L2 already shown at a P&T Product Reveal is not a candidate again until it changes enough. Label a demo of unfinished work as a prototype.
- **Building a new deck to change one.** A rebuild loses the TPM's edits and breaks the link people already have. When the deck exists, update it in place.
- **Overwriting the TPM's edits.** An update lists every cell it would change with the deck's current text. Text the skill did not write is the TPM's: ask before replacing it, and pass the ones to keep with `--keep`.
- **A stale snapshot.** The deck read goes stale as soon as anyone edits the deck. Read it again before every rebuild; the revision lock on the first batch catches the rest.
- **Board items matched by name only.** The board deck names capabilities in its own words. Confirm every match to an L2 with the TPM before comparing dates.
- **Repeating the board's status.** The board column says what the board was told; the Now column must come from Jira or a prep meeting. When the two disagree, that is the row's point.
- **Items that quietly leave the roadmap.** Compare with last month's slides in the board deck's appendix. An item the board heard about that is now gone needs a Redirect row.
- **Walls of text.** A card that runs past about nine one-line phrases is two topics or a pre-read. Cut it rather than shrink the font.

- **Long L2 names in the appendix.** A name longer than one line wraps, and every status below it then sits next to the wrong L2. The builder rejects names over 32 characters; write the short name the team uses.
- **Launches without evidence.** A milestone row with only "GA shipped" tells leadership nothing. Ask the TPM for adoption, usage, support volume, or customer quotes for each launch. If none exists yet, leave `evidence` empty; the speaker notes then list the launch as owing it. Never invent a metric.
- **Wrong review window.** Milestones and product reviews must fall after the previous review and on or before this one. Using the quarter instead double-counts launches already shown last time.
- **Stale previous actions.** Read the previous deck's actions table and ask the TPM for the current status of each. Do not mark an item Done because its due date passed.
- **Status as a key topic.** An at-risk L2 is not a key topic by itself. A topic needs something leadership can decide, unblock, or must hear now; the rest is already in the pre-read and the appendix.
- **Filling gaps in a key topic.** When the reviews discussed no options or named no ask, leave that field empty so the prompt shows. Inventing options, asks, owners, or dates puts words in the leads' mouths in front of senior leadership.
- **Drafting from Gemini's summary.** The summary, decisions, and next steps are a paraphrase: they drop the hard parts of the deep dive, merge speakers, and can call a discussion a decision. Draft from the transcript and the deck, and use the summary only to find passages.
- **Hiding a disagreement.** The deck is written before the meeting and the meeting can change the plan. When the transcript and deck disagree, show both to the TPM.
- **Trusting speech-to-text spelling.** Transcripts mishear product names, acronyms, and people's names. Use the deck's or Jira's spelling, and paraphrase rather than quote.
- **Topics nobody picked.** Candidates go to the TPM as a list. Only the ones the TPM picks, in the order given, reach the deck.
- **Missing L1s.** A TPMO Initiative without the pillar's label is not found. When the TPM expects an initiative that is missing, add it by key and suggest fixing the label in Jira.
- **L2s under another pillar's L1 left out.** Walking down from the pillar's L1s misses an L2 that carries the pillar label and rolls up to an L1 without it. Those L2s go on a slide for that other L1, including an L2 that also appears under a pillar L1. The rest of that L1's children stay off the slide.
- **Missing Customer Zero dates.** A C0 written under a different heading or as `MM/DD/YY` is not read. Show the raw text to the TPM rather than guessing the date.
- **Editing the template or the previous deck.** The skill copies the template and only reads the previous deck. A write to either one changes every future review or rewrites history.
- **Sending a batch twice.** Row inserts and text inserts are not idempotent. If a batch result was not seen, read the slide before resending.
- **A failed fill mid-run.** A copy that stops partway through batches is still titled like a real review deck. Ask the TPM to trash or rename it before rebuilding; never leave it for the next run's "previous review" search to pick up. That search accepts the ` (N)` suffix and prefers the highest one for a date, so a good rebuild is found even when an older copy with the same date is left behind.
- **Overflowing slides.** Each table holds six rows (milestones and the board seven, key efforts eight), and the appendix lists eleven L2s per initiative. The script rejects more rows and folds extra L2s into a "+N more" line. An L2 name over 32 characters is rejected so the allocation and status columns stay aligned. Merge rows or move detail to speaker notes instead of shrinking fonts.
- **Allocation.** Every appendix L1 and listed L2 prints —%. The TPM types over it in the deck when they have a percent. An update keeps the percents typed there; when a slide's L2 list changes length it resets that slide's column to —% and lists the change with the percents it replaces.
- **Template not shared.** `copy_file` fails with not found or permission denied when the template has not been shared with the TPM running the skill.

## Related skills

- `tpm-initiative-review`: a stakeholder share-out deck for named TPMO initiatives. It reads the same L1/L2 hierarchy and Jira fields.
- `tpm-initiative-report`: the curated TPMO portfolio deck.
- `tpm-status-report`: a written program status report with RAG health.
- `tpm-sprint-review-slide`: one slide for a team's sprint review.

## Changelog

| Version | Date       | Author                | Changes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------- | ---------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.3.0   | 2026-11-16 | TPM Skills Repository | Drafts the three key topic slides from prep meeting transcripts and pre-read decks when the TPM picks topics, with every fact sourced and unsupported fields left as prompts. Adds an optional board roadmap check against the monthly BoD update and an optional key efforts slide, both grouped by what the work drives. Adds an update mode that edits a built deck in place: it lists every change for approval, keeps the edits the TPM names, keeps typed allocation percents, and ties the first write to the deck's revision. Moves Jira keys and source notes from every slide into the speaker notes, shortens slide titles, and rewrites the agenda from the slide list. Leaves L2s another pillar's teams build off the slides, reads product reviews from every sheet tab, counts gates on the previous review's day, and adds the Data Foundation label. |
| 1.2.1   | 2026-11-14 | TPM Skills Repository | Removes narrating comments from scripts and code blocks; no change to behavior.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 1.2.0   | 2026-11-13 | TPM Skills Repository | New template file `1Z3m1_leBdJw4NPmSxaabJ5eFQyhdv2SDpTRqPulVNGo` (1.2.0) with allocation column; appendix shows —% on each L1 and L2; L2 names capped at 32 characters.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 1.1.1   | 2026-11-13 | TPM Skills Repository | Address review: keep in-window Done L2s, read the other L1's description, and limit the cross-pillar epic search to TPMO.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 1.1.0   | 2026-11-12 | TPM Skills Repository | The appendix lists pillar L2s that roll up to an L1 owned by another pillar, on that L1's slide.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 1.0.1   | 2026-11-10 | TPM Skills Repository | Address PR #318 review: appendix limits, validation, retry flow, shared slides_api guard; previous-review search accepts `(N)` copy suffixes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 1.0.0   | 2026-11-10 | TPM Skills Repository | Initial release.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
