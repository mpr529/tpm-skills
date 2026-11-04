# tpm-generate-frameworks-initiative-review — process reference

> For the agent skill, see [SKILL.md](SKILL.md).
> Slide order, naming and brand rules: [references/deck_contract.md](references/deck_contract.md).
> Generator input: [references/review_data_format.md](references/review_data_format.md).
> Writing guidance for each judgment field: [references/authoring_guide.md](references/authoring_guide.md).

**Version:** 1.0.0

---

## Purpose

Under the P&T operating cadence, each initiative holds an Initiative Review every two weeks to a month. Initiative leads present and pillar leads attend; the review covers milestones, health, risks and decisions needed, and it rolls up into the Pillar Review. For the Frameworks pillar's initiatives this skill produces the deck for that meeting from live Jira, so every initiative reads in the same format and the 30 minutes go to the conversation rather than to decoding a new layout.

The deck serves five parts of the meeting, in this order:

1. A status everyone shares, in under a minute.
2. What the leads will focus on in the next two weeks, and whether last review's focus happened.
3. Deliverables coming up, including demos and product decisions.
4. The leads' biggest concerns, the hard questions senior leaders might ask, and how pillar leads can help.
5. What pillar leads should know even if they take no action.

Jira answers the first three. Only the leads can answer the last two, so the deck pre-fills drafts from Jira and leaves each lead's own answer as a bracketed placeholder.

The deliverable is a Google Slides file named `<KEY> Initiative Review <YYYY-MM-DD>` in the Frameworks review folder, which the leads edit together before the review. The same name format lets the next run find this deck and read what the leads committed to.

## When to use this skill

- A Frameworks initiative lead or TPM is preparing the next Initiative Review and can name the initiative's Jira key.
- The leads will fill in the deck together in Google Slides before the meeting.
- A pillar lead wants a consistent view of progress, risks and decisions across the pillar's initiatives.

Do not use it for several initiatives in one deck (`tpm-initiative-review`), the standing TPMO portfolio deck (`tpm-initiative-report`), or a written status report with RAG by dimension (`tpm-status-report`).

## How the last-review check works

The first deck for an initiative has no last-review slide. After the leads edit it, the Google Slides file holds their real commitments on the "next 2 weeks" slide. On the next run the skill finds the newest earlier deck for the same key in the Drive folder, exports it, and reads that slide's rows. For each row it looks for evidence in Jira after the previous deck's date. A row Jira can confirm gets an outcome and a "Jira:" note; anything Jira cannot show (decisions, check-ins, customer calls) is marked `[Confirm]`. The leads set the final outcomes before the review. A row that is Not done carries into the new next-2-weeks slide with a count, so repeat slips are visible.

## Why each part is shaped this way

- **Reason tags on At Risk and Critical rows.** A pillar lead should see why a row is not green at a glance. Six fixed tags keep the vocabulary the same across initiatives. On Track rows carry no reason.
- **One column grid for the two health slides.** The capability table on slide 3 uses the same columns as slide 2, with unused columns left as dashes, so the eye does not re-learn the table.
- **Themes slide.** Some concerns never appear on a single epic, such as one manager owning most of the work or half the roadmap landing in one quarter. The extractor computes the counts; the agent writes the theme.
- **Leads' words slide.** The leads answer the questions only they can. Drafts sit to the side in italics, so the answer box stays theirs.

## Quality standards

Pass/fail rules for a finished deck are in [SKILL.md — Quality rules](SKILL.md#quality-rules). State each rule once, there.

## Common failure modes

| Failure mode                                | What it looks like                                                                                                                                                          | What to do                                                                                         |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Keys were guessed                           | The deck covers an initiative the user never named, often one read from a dashboard                                                                                         | Stop and ask for the key                                                                           |
| Jira data was retyped                       | A capability's date or health differs from Jira because the agent copied it by hand                                                                                         | Re-run the extractor on the saved Jira result; never hand-write capabilities                       |
| Health was inferred                         | A capability with no Program Status RAG shows as On Track                                                                                                                   | Show a dash; only the initiative pill may be computed, and it says "(computed)"                    |
| The rclone remote cannot see the folder     | `drive_folder.py` exits 4 saying the remote has `drive.file` scope (such a remote lists the shared folder as empty, so a missing previous deck would look like a first run) | Create a full-scope remote: `rclone config create gdrive-full drive scope=drive`                   |
| The upload was not converted                | Drive holds a plain .pptx, so the next run cannot read it and the leads cannot co-edit                                                                                      | The script exits 5; re-run the upload and check the import format flag in the script               |
| A previous deck was edited into a new shape | `prior_review.py` exits 4 because the focus slide was deleted or renamed                                                                                                    | Continue without a last-review slide and tell the user; ask the leads to keep the slide title      |
| A same-day re-run left a duplicate          | Two files share a title in the folder                                                                                                                                       | The script refuses and exits 5 when it finds duplicates; remove the extras in Drive and re-run     |
| Drafts were presented as findings           | A theme or "likely focus" row appears with no source in Jira                                                                                                                | Every line traces to a Jira field or a `signals` value; delete anything that does not              |
| A prior outcome was guessed                 | A decision row shows Done with no Jira change after the previous deck's date                                                                                                | Use `[Confirm]`; only Jira evidence may set an outcome, and Dropped is never inferred              |
| Keynote reports a missing font              | The deck opens with a warning about Roboto                                                                                                                                  | Install Roboto (`brew install --cask font-roboto`) or open the deck in Google Slides, which has it |
| Text overflows a box                        | A long status update runs past its row or card                                                                                                                              | Shorten the text in `review.json` (45 words for a why, 12 for a draft line) and rebuild            |
| The L1 milestones text is stale             | The initiative description lists dates that differ from its capabilities                                                                                                    | Note it in the FYI draft; do not edit Jira                                                         |

## Related skills

- `tpm-initiative-review`: a share-out deck for several named initiatives, one slide per capability. Use that when the audience wants every capability and the initiatives span pillars.
- `tpm-initiative-report`: the curated TPMO portfolio deck.
- `tpm-status-report`: a written program status report with RAG by dimension.
- `tpm-sprint-review-slide`: a one-slide sprint review that uploads to Google Drive through the same rclone approach.

## Changelog

| Version | Date       | Author                | Changes                                                                                                                                                                                  |
| ------- | ---------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.0.0   | 2026-11-03 | TPM Skills Repository | Initial release. Builds one Frameworks initiative review deck from Jira, checks last review's focus against Jira, and uploads it to the Frameworks Google Drive folder as Google Slides. |
