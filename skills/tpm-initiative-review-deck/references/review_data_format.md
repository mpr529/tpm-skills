# Generator input

`scripts/slides_requests.ts` takes two JSON files: `extract.json` from `scripts/extract_jira.ts` (the Jira facts) and an authored file (the judgment), plus `asks.json` from `scripts/extract_asks.ts` when it is given `--asks`. The authored file wins on overlap. Dates are `YYYY-MM-DD`. Any problem is reported as a `slides_requests:` line and nothing is written. The agent instructions are in [SKILL.md](../SKILL.md); how to write each field is in `authoring_guide.md`.

## extract.json (written by the extractor; do not edit)

| Key | Holds |
| --- | --- |
| `initiative` | `key`, `title`, `status`, `rag`, `assignee`, `status_update`, `leads` (`pmo` holds the TPM, `product`, `engineering`, `ux`), `risks` |
| `generated` | The generation date |
| `baseline_date` | The previous deck's date, else the generation date minus 14 days |
| `capabilities` | One per L2 in Jira link order: `key`, `name`, `status`, `rag`, `labels` (`null` when the fetch left the field out), `em`, `pm`, `roles` (list of `role` and `name`, in the order PM, EM, Eng, UX, TPM), `eap`, `ga`, `update`, `status_update`, `blockers`, `risks`, `shared`, `moves` |
| `groups` | `null` unless the L1 has a `Review Deck Groups` section; then `[ { "jira_label", "label", "description", "keys" } ]` in the L1's order, `label` being the heading. Rules: `deck_contract.md` (Review groups) |
| `signals` | `em_load`, `role_load` (open capabilities per person for EM, Eng and UX), `quarter_clusters` (per quarter: open capabilities with an EAP or GA in it, how many are not started, and their keys), `green_with_written_risk`, `stale_updates`, `passed_dates`, `provisional_language`, `moves` (read these when writing themes) |

## asks.json (written by `scripts/extract_asks.ts`, given with `--asks`; do not edit)

| Key | Holds |
| --- | --- |
| `source`, `sheet_url`, `read_on`, `initiative_key`, `pillar`, `teams`, `label`, `soon_days` | What was read and how asks were matched |
| `outbound`, `inbound` | We-need and asked-of-us asks: `id` (`A<row>`, or the ticket key for a labelled ticket not on the list), `row`, `direction`, `status`, `asking_pillar`, `l1`, `l2`, `l2_name`, `need`, `need_missing` (true when the list's Dependency is blank and no Jira summary stands in; `need` is then the bracketed placeholder and the slide shows it in yellow), `why`, `need_by` (ISO or null), `need_by_text` (for example ASAP), `priority`, `team`, `dependent_pillar`, `product_lead`, `ticket`, `ticket_status`, `flags`, `needs_point` |
| `counts` | `outbound`, `inbound`, `needs_point`, `completed`, `other_inbound` |
| `other_inbound_teams`, `label_not_on_list`, `flag_meanings`, `warnings` | For the footnote and the delivery note. `warnings` names need-by cells that were not a date |

## Authored file

| Key | Required | Shape and rules |
| --- | --- | --- |
| `initiative.subtitle` | Yes | Text of at most 240 characters (it wraps to two lines): the leads (TPM, product, engineering, UX), the L1 health in Jira, and how many active capabilities are At Risk. |
| `short_names` | No | `{ "TPMO-1": "Short name" }`. Required for capabilities whose Jira name is longer than 46 characters. Also the name source for any other ticket (an L3, say) that you mention with `{KEY}` or list in a theme's `refs`. |
| `status_notes` | Yes, for On Track | `{ "TPMO-1": "One sentence from the latest status update." }`, at most 130 characters each. Required for every On Track capability that is not Done; optional for other rows on the health slides. |
| `groups` | No | `[ { "label": "Unify v2: FEF owns", "keys": ["TPMO-1", "TPMO-2"] } ]`. Label rows on the everything-else slides, in this order. Each key appears in at most one group; capabilities in no group show under "Other". Refused when `extract.json` has `groups` (the L1 defines them). |
| `why` | Yes | `{ "TPMO-1": { "tags": ["CAPACITY", "DATE SLIP"], "text": "…", "heads_up": ["R-0042"] } }`, one entry for every Critical or At Risk capability. Tags come from CAPACITY, DATE SLIP, DEPENDENCY, DECISION, EXTERNAL, SCOPE. `heads_up` is required with Heads Up data (the ids of the open Heads Up risks that reason matches, or `[]` for a gap) and rejected without it. |
| `status_bullets` | Yes | Exactly three `{ "label": "Slipped", "text": "…" }`. Use the labels Slipped, Landing, Watch. `text` is a sentence or a list of up to three lines, each shown on its own line. When `extract.json` has `groups`, exactly one entry, labelled Slipped; Landing and Watch go in `group_status`. |
| `group_status` | With L1 groups | `{ "<group heading>": { "landing": "…", "watch": ["…", "…"] } }`, one entry for every group that has capabilities (`Other` optional). Each value is a line or up to two lines of 45 characters or fewer; write "–" for none. Refused when the L1 has no groups. |
| `moves` | Yes | Up to 3 `{ "epic": "TPMO-1 Name", "change": "…", "when": "11/2", "direction": "Date Pushed Out" }`. Direction is Date Pushed Out, Date Pulled In, Milestone Delivered, Watch or Scope Changed. An empty list prints "Nothing moved in this window". With L1 groups, fewer fit under the group table: 3 with up to 3 group rows, 2 with 4, 1 with 5 (the builder says how many); put the rest in the Slipped line. |
| `themes` | Yes | 1 to 5 `{ "refs": ["TPMO-1", "TPMO-2"], "title": "…", "evidence": "…", "mitigation": "…", "question": "…", "heads_up": ["R-0042"] }`. Each theme needs a `mitigation`, a `question`, or both. `heads_up` is required when `--heads-up` data for an enrolled initiative is given, and rejected otherwise: the ids of the open Heads Up risks this theme is already logged as, or `[]` when none matches (a gap). |
| `lead_drafts` | No | `{ "concerns": [], "questions": [], "help": [], "fyi": [] }`, up to four lines each, at most 70 characters per line so they stay inside their row. `help` lines name the decision, introduction or unblock, who decides, and by when. A `decisions` key is rejected. |
| `ask_points` | With `--asks` | `{ "A12": "…" }`, keyed by the ask `id` in `asks.json`. Required for every ask on the slide whose `needs_point` is true (a red or orange flag), at most 70 characters each. Rejected for an id that is not in `asks.json`, and without `--asks`. |
| `ask_short` | No | `{ "A12": "Cube support for Carbon BI" }`, at most 70 characters. Replaces the trimmed Dependency text on the slide. |
| `next` | Yes | 1 to 6 `{ "type": "Decision", "when": "This week", "text": "…", "who": "Name", "carried": 2 }`. Type is Decision, Check-in, Customer or Delivery. `when` and `who` are required (use "No date" and "–"). `carried` is optional. |
| `coming_title` | No | Slide title; default "Milestones ahead". |
| `coming` | Yes | 1 to 3 columns `{ "month": "December", "items": [ { "when": "12/15", "text": "…", "key": "TPMO-1", "tags": ["DEMO", "RISK"] } ] }`, up to 6 items each. Tags are DEMO and RISK. |
| `prior` | No | `null` or `{ "date": "2026-10-20", "rows": [ { "type": "Decision", "focus": "…", "outcome": "Done", "happened": "Jira: …" } ] }`. Outcome is Done, Partial, Not done, Dropped or [Confirm]. |
| `notes.next`, `notes.coming` | No | Footnote text under those slides. |

`generated` and `baseline_date` come from `extract.json`; the authored file may override either. The deck says "Moved since last review" when `prior` is set and "Moved in the last 14 days" when it is not.
