# review.json

The one data file [`scripts/build_requests.js`](../scripts/build_requests.js) reads. A complete sample is [example_review.json](example_review.json). The script reports every problem as `build_requests: <path>: <problem>` and exits 1; fix the file and rerun.

Dates are `YYYY-MM-DD`. Text is plain: no markdown, no ticket links.

## Top level

| Field                  | Required | Notes                                                                 |
| ---------------------- | -------- | --------------------------------------------------------------------- |
| `pillar`               | yes      | As said in the room, for example `Sustainability`. Used in the title. |
| `review_date`          | yes      | The meeting date.                                                     |
| `previous_review_date` | yes      | Before `review_date`. Opens the review window.                        |
| `jira_as_of`           | yes      | The day the Jira data was read.                                       |
| `quarter`              | yes      | Appendix column header, for example `Q4`.                             |
| `leads`                | yes      | `{ "pm", "eng", "ux", "tpm" }`, one name each, ≤ 80 characters.       |
| `leadership`           | yes      | Senior P&T leadership attending, as one line, ≤ 100 characters.       |
| `milestones`           | yes      | 0–6 rows. Empty gives a "No stage gates reached" row.                 |
| `previous_actions`     | yes      | 0–6 rows.                                                             |
| `product_reviews`      | yes      | 0–6 rows.                                                             |
| `demo_candidates`      | yes      | 0–6 rows.                                                             |
| `initiatives`          | yes      | At least one entry. Pillar L1s first, then other pillars' L1s.        |

## Rows

**`milestones[]`**: `l2` (≤ 60 characters), `key` (the L2's Jira key), `gate` (≤ 28 characters; `GA`, `EAP`, `Customer Zero`, or another stage name), `date` (after `previous_review_date`, on or before `review_date`), `remarks` (what shipped), `evidence` (metrics, adoption, or customer feedback; `""` when none yet). `remarks` and `evidence` together are at most 220 characters and at least one is non-empty.

**`previous_actions[]`**: `action` (≤ 160), `owner` (≤ 36), `due` (≤ 28, as written in the previous deck), `status`: one of `Done`, `In progress`, `Blocked`, `Dropped`.

There is no `key_topics` field, and the script rejects one. Slides 5–7 and the agenda's key topic titles always get the template's bracketed prompts, which the TPM replaces in the deck.

**`product_reviews[]`**: `l2` (≤ 60), `gate` (≤ 28 characters; the PDLC stage gate), `presenter` (≤ 40), `outcome` (decision and outcome in one line, ≤ 160), `date` (after `previous_review_date`, on or before `review_date`).

**`demo_candidates[]`**: `l2` (≤ 60), `milestone` (≤ 28 characters; gate reached or next), `presenter` (≤ 40), `why` (≤ 160), `ready` (≤ 24 characters; `Now` or a date as text).

**`initiatives[]`**: `key`, `name` (≤ 80), `tagline` (≤ 90; `""` leaves it blank), `vision` (≤ 250; empty prints "Vision not documented in Jira."), `pm`, `eng`, `uxd`, `tpm` (each ≤ 80; empty prints `—`), `north_star` (≤ 120), `capabilities[]`. Confirmed pillar L1s come first. An L1 owned by another pillar follows when it has kept pillar L2s: `capabilities` lists those L2s, including an L2 that also appears under a pillar L1, and `tagline` names the owning pillar, for example `Platform L1. Only Sustainability L2s are listed.`

**`capabilities[]`**: `key`, `name` (≤ 32 characters on one line; use the short name the team uses in reviews), `status` (≤ 30 characters; short, such as `GA Jan 15` or `EAP Dec 3`), `health`: one of `on_track`, `at_risk`, `delayed`, `not_in_delivery`, `done`. Up to 11 show; more fold into a "+N more L2s in Jira" line.

Allocation is not a field. The builder prints `—%` on each L1 and on each listed L2.

## Output

`--out-dir` receives `plan.json` and `batch-01.json` to `batch-07.json`:

1. Structure: table rows, appendix slides, and deleting the prototype.
2. Tokens on every slide.
3. Milestones table.
4. Previous actions table.
5. Product review table.
6. Demo candidates table.
7. Appendix L2 lists.

`plan.json` holds the deck `title`, the `templatePages` to check, the final `slides` list (number, object id, label), and each batch's file, label, and request count.
