# Generator input

`scripts/generate.js` takes two JSON files: `extract.json` from `scripts/extract_jira.py` (the Jira facts) and an authored file (the judgment). The authored file wins on overlap. Dates are `YYYY-MM-DD`. Any problem is reported as a `generate:` line and nothing is written. The agent instructions are in [SKILL.md](../SKILL.md); how to write each field is in [authoring_guide.md](authoring_guide.md).

## extract.json (written by the extractor; do not edit)

| Key             | Holds                                                                                                                                                       |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `initiative`    | `key`, `title`, `status`, `rag`, `assignee`, `status_update`, `leads` (`pmo`, `product`, `engineering`, `ux`), `risks`                                      |
| `generated`     | The generation date                                                                                                                                         |
| `baseline_date` | The previous deck's date, else the generation date minus 14 days                                                                                            |
| `capabilities`  | One per L2 in Jira link order: `key`, `name`, `status`, `rag`, `em`, `pm`, `eap`, `ga`, `update`, `status_update`, `blockers`, `risks`, `shared`, `moves`   |
| `signals`       | `em_load`, `quarter_clusters`, `green_with_written_risk`, `stale_updates`, `passed_dates`, `provisional_language`, `moves` (read these when writing themes) |

## Authored file

| Key                          | Required | Shape and rules                                                                                                                                                                                                                 |
| ---------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `initiative.subtitle`        | Yes      | One line: the leads (PMO, product, engineering, UX), the L1 health in Jira, and how many active capabilities are At Risk.                                                                                                       |
| `short_names`                | No       | `{ "TPMO-1": "Short name" }` for capabilities whose Jira name is longer than 46 characters.                                                                                                                                     |
| `why`                        | Yes      | `{ "TPMO-1": { "tags": ["CAPACITY", "DATE SLIP"], "text": "…" } }`, one entry for every Critical or At Risk capability. Tags come from CAPACITY, DATE SLIP, DEPENDENCY, DECISION, EXTERNAL, SCOPE.                              |
| `status_bullets`             | Yes      | Exactly three `{ "label": "Slipped", "text": "…" }`. Use the labels Slipped, Landing, Watch.                                                                                                                                    |
| `moves`                      | Yes      | Up to 6 `{ "epic": "TPMO-1 Name", "change": "…", "when": "11/2", "direction": "Later" }`. Direction is Later, Earlier, Delivered, Watch or Scope. An empty list prints "Nothing moved in this window".                          |
| `themes`                     | Yes      | 1 to 5 `{ "refs": "TPMO-1 · 2", "title": "…", "evidence": "…", "question": "…" }`.                                                                                                                                              |
| `lead_drafts`                | No       | `{ "concerns": [], "questions": [], "help": [], "fyi": [] }`, up to four short lines each.                                                                                                                                      |
| `next`                       | Yes      | 1 to 7 `{ "type": "Decision", "when": "This week", "text": "…", "who": "Name", "carried": 2 }`. Type is Decision, Check-in, Customer or Delivery. `when` and `who` are required (use "No date" and "–"). `carried` is optional. |
| `coming_title`               | No       | Slide title; default "Milestones ahead".                                                                                                                                                                                        |
| `coming`                     | Yes      | 1 to 3 columns `{ "month": "December", "items": [ { "when": "12/15", "text": "…", "key": "TPMO-1", "tags": ["DEMO", "RISK"] } ] }`, up to 7 items each. Tags are DEMO and RISK.                                                 |
| `prior`                      | No       | `null` or `{ "date": "2026-10-20", "rows": [ { "type": "Decision", "focus": "…", "outcome": "Done", "happened": "Jira: …" } ] }`. Outcome is Done, Partial, Not done, Dropped or [Confirm].                                     |
| `notes.next`, `notes.coming` | No       | Footnote text under those slides.                                                                                                                                                                                               |

`generated` and `baseline_date` come from `extract.json`; the authored file may override either. The deck says "Moved since last review" when `prior` is set and "Moved in the last 14 days" when it is not.
