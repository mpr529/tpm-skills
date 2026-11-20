# review.json

The one data file [`scripts/build_requests.js`](../scripts/build_requests.js) reads. A complete sample is [example_review.json](example_review.json). The script reports every problem as `build_requests: <path>: <problem>` and exits 1; fix the file and rerun.

Dates are `YYYY-MM-DD`. Text is plain: no markdown, no ticket links.

## Top level

| Field | Required | Notes |
| --- | --- | --- |
| `pillar` | yes | As said in the room, for example `Sustainability`. Used in the title. |
| `review_date` | yes | The meeting date. |
| `previous_review_date` | yes | Before `review_date`. Opens the review window. |
| `jira_as_of` | yes | The day the Jira data was read. |
| `quarter` | yes | Appendix column header, for example `Q4`. |
| `leads` | yes | `{ "pm", "eng", "ux", "tpm" }`, one name each, ≤ 80 characters. |
| `leadership` | yes | Senior P&T leadership attending, as one line, ≤ 100 characters. |
| `milestones` | yes | 0–7 rows. Empty gives a "No stage gates reached" row. |
| `previous_actions` | yes | 0–6 rows. |
| `key_topics` | no | 0–3 topics. Omitted or `[]` leaves the key topic slides as prompts. |
| `groups` | no | What the work drives, in slide order; both slides' rows use it. |
| `board` | no | Board roadmap check. Omitted means no board slide. |
| `solutions` | no | Key efforts by solution, 1–8 rows. Omitted means no key efforts slide. |
| `asks` | no | Asks of the pillar: `items` (1–8 committed asks) and optional `not_committed`. Omitted means no asks slide. |
| `product_reviews` | yes | 0–6 rows. |
| `demo_candidates` | yes | 0–6 rows. |
| `initiatives` | yes | At least one entry. Pillar L1s first, then other pillars' L1s. |

## Rows

**`milestones[]`**: optional `solution` (≤ 24; the Initiative/Use Case (L1) the launch belongs to; omitted, it is the group holding `key`, else the pillar L1 listing `key`, else empty, so give `solution` for a launch outside both), `l2` (≤ 60 characters), `key` (the L2's Jira key, in the speaker notes, not on the slide), `gate` (≤ 28 characters; `GA`, `EAP`, `Customer Zero`, or another stage name), `date` (on or after `previous_review_date`, on or before `review_date`), `remarks` (what shipped), `evidence` (metrics, adoption, or customer feedback; `""` when none yet). `remarks` and `evidence` together are at most 220 characters and at least one is non-empty. Empty `evidence` prints nothing; the speaker notes list the launch as still owing data or feedback. The table mirrors the board and key efforts slides: Initiative/Use Case (L1), Capability (L2), stage gate, date, and remarks, with each use case's launches together (use cases in the order of `groups`, newest launch first) and its name printed once.

**`previous_actions[]`**: `action` (≤ 160), `owner` (≤ 36), `due` (≤ 28, as written in the previous deck), `status`: one of `Done`, `In progress`, `Blocked`, `Dropped`.

**`key_topics[]`** (optional, 0–3, in slide order): `title` (≤ 48), `source` (≤ 160; the transcript timestamps and deck slides the topic came from, or `Written by the TPM`), and optional `horizon` (≤ 40), `owner` (≤ 60), `related` (≤ 70; the solution or launch it supports, printed after `Supports:`, never a Jira key), `context`, `options`, `ask`. Each of the last three must fit its card: about 9 lines of 40 characters, counting each line break as a new line, and no point may wrap more than once, so write one short phrase per line. Topic N fills key topic slide N; the agenda lists the key topic slides as one row with their slide range, not the titles. A missing or `""` field, and every slide past the last topic, keep the template's bracketed prompts. `source` is not printed; `plan.json` `keyTopics` lists it with the fields left as prompts. Where each field comes from: [data_sources.md](data_sources.md#drafting-a-picked-topic).

**`groups[]`** (optional, in slide order): `name` (≤ 24, no Jira key; the initiative or use case the work drives, such as `Agentic MER`, printed under Initiative/Use Case (L1)) and `l2s` (the Jira keys of every L2 and ask in the group; each key in one group only). With `groups`, every board and key effort row's `solution` is a group name, rows follow the order of `groups`, and a row's keys must be in its group. `plan.json` `groups` lists each group's board and key effort rows and `notShown`, its keys on neither slide. Where the groups come from: [data_sources.md](data_sources.md#grouping-the-work).

**`board`** (optional): `update` (≤ 40; the board deck's name as said in the room, such as `Oct BoD update`) and `items[]` (1–7; every pillar tile on the board deck, plus `Add` rows), each with `solution` (≤ 24; rows of one solution sit together, and the name prints on the first one), `item` (≤ 50; it may wrap once), `key` (an L2 key, or `""` for another team's item), optional `l2s` (the keys of other L2s the row covers), `said` (≤ 16, such as `EAP · Nov`; may be `""` only for `Add`, which leaves the cell empty), `status` (`On Track`, `At Risk`, `Critical`, or `""`), `now` (≤ 36, one line, printed under Status), `next` (≤ 18, printed under the call), and `call`: one of `Ships this month`, `Redirect`, `Move up`, `Hold`, `Dependency`, `Add`, `Shipped`, `On plan`. `key` is not printed. The header reads Initiative/Use Case (L1), Current representation (one merged cell over `item` and `said`, which together are how the board deck shows the work), Status (`now`), and Action (`call` and `next`). The board slide is a copy of the product review slide placed after the milestones; it moves every later slide down one.

**`solutions[]`** (optional, 1–8, any order): `solution` (≤ 24; the builder puts a use case's rows together, prints its name on the first one, and orders use cases and rows from most urgent down: delayed and at risk, on track, not started, shipped), `effort` (≤ 34; printed under Capability (L2)), `l2s` (the Jira keys of the L2s in the effort, not printed; none may be a board row's `key`), `health` (one of `on_track`, `at_risk`, `delayed`, `not_in_delivery`, `done`, printed as On track, At risk, Delayed, Not started, or Shipped), `now` (≤ 60, up to two lines), and optional `next` (≤ 40; `""` leaves the cell empty). No Jira key may appear in a printed field on either slide. Both slides use the same five column widths and leave a wider gap where the next solution starts. The key efforts slide is another copy of the product review slide, placed after the board slide (or after the milestones without one). Where each field comes from: [data_sources.md](data_sources.md#key-efforts-by-solution).

**`asks`** (optional): `items[]` (1–8 committed asks of the pillar, in any order; the builder groups them by the asking pillar and runs the most urgent pillar and ask first: out of reach even optimistically or overdue, delivered late, at risk, no ticket, unknown, on track, delivered) and `not_committed[]` (optional; the asks logged but not committed, by name). Each item has `ask` (≤ 44, no Jira key; printed under Ask), `from` (≤ 24; the asking pillar, printed on the first of its rows), `l2` (the asking L2's key, not printed), `ticket` (the dependency ticket's key, not printed; `""` only when `state` is `no_ticket` or `not_found`), `need_by` (`YYYY-MM-DD`, or `""` when the sheet has none), `state` (`forecast`, `delivered`, `no_children`, `no_history`, `not_epic`, `not_found`, or `no_ticket`), `verdict` (`on_track`, `at_risk`, `delivered`, `delivered_late`, `unknown`; `""` exactly when `need_by` is empty), and optional `forecast` (`{ "earliest", "average", "latest" }`, each a day or `""`; `average` is required for a `forecast` state with an `on_track` or `at_risk` verdict), `needs_optimistic`, `beyond_cone`, and `overdue` (true or false; an overdue ask is one whose need-by day has passed and is not delivered, shown as Overdue in red), `delivered_on` and `due` (days), `cone_url` (an https link; the status text links to it), and `note` (≤ 40; replaces the forecast cell text). The slide shows the need-by day in amber when the average day misses it (red when even the optimistic day does), and the status as On track, At risk, At risk · needs optimistic, At risk · beyond cone, Overdue, Delivered, Delivered late, Ticket missing, No child tickets, No velocity yet, or Unknown. Each `not_committed[]` entry has `ask` (≤ 44), `from` (≤ 24), and optional `quarter` (≤ 12) and `status` (≤ 24); the subtitle counts them and the speaker notes list them. Where each field comes from: [data_sources.md](data_sources.md#asks-of-the-pillar).

**`product_reviews[]`**: `l2` (≤ 60), `gate` (≤ 28 characters; the PDLC stage gate), `presenter` (≤ 40), `outcome` (decision and outcome in one line, ≤ 160), `date` (on or after `previous_review_date`, on or before `review_date`).

**`demo_candidates[]`**: `l2` (≤ 60), `milestone` (≤ 28 characters; gate reached or next), `presenter` (≤ 40), `why` (≤ 160), `ready` (≤ 24 characters; `Now` or a date as text).

**`initiatives[]`**: `key`, `name` (≤ 80), `tagline` (≤ 90; `""` leaves it blank), `vision` (≤ 250; empty prints "Vision not documented in Jira."), `pm`, `eng`, `uxd`, `tpm` (each ≤ 80; empty prints `—`), `north_star` (≤ 120), `capabilities[]`, and optional `excluded[]`: L2s Jira links to the L1 that another pillar's teams build, each `{ key, name, owner }` (owner such as `R&P`), left off every slide and listed in the L1's speaker notes; see [data_sources.md](data_sources.md#pillar--jira-label). Confirmed pillar L1s come first. An L1 owned by another pillar follows when it has kept pillar L2s: `capabilities` lists those L2s, including an L2 that also appears under a pillar L1, and `tagline` names the owning pillar, for example `Platform L1. Only Sustainability L2s are listed.`

**`capabilities[]`**: `key` (in the speaker notes, not on the slide), `name` (≤ 32 characters on one line; use the short name the team uses in reviews), `status` (≤ 30 characters; short, such as `GA Jan 15` or `EAP Dec 3`), `health`: one of `on_track`, `at_risk`, `delayed`, `not_in_delivery`, `done`. Up to 11 show; more fold into a "+N more L2s in Jira" line.

Allocation is not a field. The builder prints `—%` on each L1 and on each listed L2.

## Output

`--out-dir` receives `plan.json` and one `batch-NN.json` per step, in this order:

1. Structure: the board and key effort slide copies, the milestones table's use case column, table rows, appendix slides, deleting the prototype, then deleting the gray notes and appendix source lines.
2. Shorter slide text: template titles and subtitles swapped page by page, and the L1 key cut from each appendix eyebrow.
3. Tokens on every slide.
4. Agenda, rewritten from the slide list.
5. Milestones table.
6. Board roadmap table, when `board` is set.
7. Key efforts table, when `solutions` is set.
8. Asks table, when `asks` is set.
9. Previous actions table.
10. Product review table.
11. Demo candidates table.
12. Appendix L2 lists.
13. Row groups: the border above each board, key effort, and ask row, wider where a new solution or asking pillar starts. It goes last so the text never waits on it; an update sends it only when a table changed.

`plan.json` holds the deck `title`, the `templatePages` to check, the final `slides` list (number, object id, label), `keyTopics`, `groups`, `asks` (`null` without asks: `committed`, `byStatus`, `needAttention`, `missingTickets`, and `notCommitted`, for the summary, the report, and the pre-read message), `preRead` (`sendBy`, the business day before `review_date`, and `sendByLabel`; company holidays are not known), `followUp`, and each batch's file, label, and request count. A new deck's slides have no speaker notes ids until they exist, so `followUp` says to read the deck and run update mode with `--only notes` once the batches are in.

## Update mode

With `--deck <deck.json>` (the deck's `read_presentation` result, read as in [slides_flow.md](slides_flow.md#update-an-existing-deck)), the script compares that deck with `review.json` and writes requests only for text that differs. It compares text, not styles, and leaves everything else in the deck as it is.

| Flag | Effect |
| --- | --- |
| `--deck <deck.json>` | Update mode. The deck must be one this skill built, with the same L1s in the same order. |
| `--keep <ref,...>` | Leaves these `changes` refs as they are in the deck, such as `bd_tb:1:2` (table, row, column), `bd_tb:6` (a row the update would remove), `s03_su` (a shape), or `kt1_pg:owner`. Repeatable. |
| `--only <section,...>` | Writes only these sections: `text`, `agenda`, `milestones`, `board`, `solutions`, `asks`, `previous_actions`, `key_topics`, `product_reviews`, `demo_candidates`, `appendix`, `notes`. The rest of `review.json` is still validated, not written. |

What each section writes:

- **Tables** (agenda, milestones, board, key efforts, asks, previous actions, product reviews, demo candidates): rows are added or removed at the bottom so the table matches `review.json`, then each cell whose text differs is cleared and rewritten in the builder's style. Each removed row is its own change (`<table>:<row>`), and keeping it leaves that row at the bottom of the table. Rows are matched by position, so a row the TPM added above the bottom shows as cell changes on the rows below it; keep those cells as well as the bottom row. The agenda follows the deck's actual slide order, so a deleted key topic slide or an added board slide renumbers it.
- **`board`**, **`solutions`**, and **`asks`**: add the board slide after the milestones, the key efforts slide after it, and the asks slide after that, when the deck lacks them, and set their column widths. A deck with one of these slides and a `review.json` without its block keeps the slide; it is listed in `skipped`. The asks slide's status links are set again on every update, so a moved cone link is picked up even when the status text is unchanged.
- **`text`**: each slide's title and subtitle from [template_contract.md](template_contract.md#shorter-slide-text), rewritten whole through `replaceAllText` so it keeps its style. A shape with several paragraphs, or whose text appears twice on its slide, is skipped. The gray note under each table is deleted (its text is in the speaker notes); `--keep <id>` keeps one.
- **`key_topics`**: fills any field still showing its bracketed prompt. The title and the When, Owner, and Supports lines are the builder's, so text there that differs from `review.json` is listed as a change. The three cards (Where we are, Options, Ask) are the TPM's: text there is never rewritten, and a card that differs from `review.json` is listed in `skipped`. A slide the TPM added between key topic slides counts as a key topic in the agenda.
- **`appendix`**: each L1's L2 and status lists, the appendix note, and each L1's eyebrow without its key. Each L1's gray source line is deleted. The allocation list holds the percents the TPM typed, so each one stays beside its L2 by name: when L2s are added, dropped, or reordered, the list is rewritten with every typed percent on its L2's new line and `—%` beside an L2 new to the list, and the rewrite is listed as a change. A list that does not have one line per listed L2 cannot be matched to names and is reset to `—%` on every line, listed with the percents it replaces. A deck built from the earlier template has no allocation column and gets none.
- **`notes`**: each slide's speaker notes from a `Reference` line to the end: the sources the gray notes named and every Jira key behind the slide, one `name: key` line each. Text above the `Reference` line is the TPM's and is kept; notes without the line get it added below. The key efforts notes also list each group's keys that neither slide shows. A slide this update adds has no notes id yet: it is listed in `skipped`, and the next update fills it.

Never written: the title slide, eyebrows, footers, L1 names, visions, and leads, today's actions table, and any slide the TPM added. No slide is deleted.

`plan.json` then holds `mode` (`update`), `title`, `presentationId`, `requiredRevisionId` (the snapshot's revision, for the first batch), `slides` (the deck's order after the update), `keyTopics`, `changes`, `kept`, `skipped`, `unusedKeep` (keep refs that matched nothing), and the batches. Each change has `ref`, `slide`, `where`, `before` (the deck now), and `after`; a removed row has `after` `""`. Only batches with requests are written, in the build order above, with the key topic prompts after the previous actions.
