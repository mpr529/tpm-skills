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
| `leadership`           | yes      | Senior P&T leadership attending, as one line.                         |
| `milestones`           | yes      | 0–6 rows. Empty gives a "No stage gates reached" row.                 |
| `previous_actions`     | yes      | 0–6 rows.                                                             |
| `key_topics`           | no       | 0–3 topics. Omitted or `[]` leaves slides 5–7 as prompts.             |
| `product_reviews`      | yes      | 0–6 rows.                                                             |
| `demo_candidates`      | yes      | 0–6 rows.                                                             |
| `initiatives`          | yes      | At least 1 L1, in the order the appendix shows them.                  |

## Rows

**`milestones[]`**: `l2` (≤ 60 characters), `key` (the L2's Jira key), `gate` (`GA`, `EAP`, `Customer Zero`, or another stage name), `date` (after `previous_review_date`, on or before `review_date`), `remarks` (what shipped), `evidence` (metrics, adoption, or customer feedback; `""` when none yet). `remarks` and `evidence` together are at most 220 characters and at least one is non-empty.

**`previous_actions[]`**: `action` (≤ 160), `owner`, `due` (as written in the previous deck), `status`: one of `Done`, `In progress`, `Blocked`, `Dropped`.

**`key_topics[]`** (optional, 0–3, in slide order): `title` (≤ 42), `source` (≤ 160; the transcript timestamps and deck slides the topic came from, or `Written by the TPM`), and optional `horizon` (≤ 40), `owner` (≤ 60), `related` (≤ 70), `context`, `options`, `ask`. Each of the last three must fit its card: about 15 lines of 34 characters, counting each line break as a new line. Topic N fills slide 4 + N, and the titles, joined by `; `, fill the agenda. A missing or `""` field, and every slide past the last topic, keep the template's bracketed prompts. `source` is not printed; `plan.json` `keyTopics` lists it with the fields left as prompts. Where each field comes from: [data_sources.md](data_sources.md#drafting-a-picked-topic).

**`product_reviews[]`**: `l2` (≤ 60), `gate` (the PDLC stage gate), `presenter`, `outcome` (decision and outcome in one line, ≤ 160), `date` (after `previous_review_date`, on or before `review_date`).

**`demo_candidates[]`**: `l2` (≤ 60), `milestone` (gate reached or next), `presenter`, `why` (≤ 160), `ready` (`Now` or a date as text).

**`initiatives[]`**: `key`, `name`, `tagline` (≤ 90; `""` leaves it blank), `vision` (≤ 250; empty prints "Vision not documented in Jira."), `pm`, `eng`, `uxd`, `tpm` (each ≤ 80; empty prints `—`), `north_star` (≤ 120), `capabilities[]`.

**`capabilities[]`**: `key`, `name` (≤ 40, the short name the team uses, so each L2 fits one line and its status lines up), `status` (short, such as `GA Jan 15` or `EAP Dec 3`; cut at 30), `health`: one of `on_track`, `at_risk`, `delayed`, `not_in_delivery`, `done`. Up to 11 show; more fold into a "+N more L2s in Jira" line.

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
