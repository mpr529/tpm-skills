# Share-out data file format

`scripts/extract_jira.js` writes one JSON file from saved Jira results ([Extractor](#extractor)). `scripts/slides_requests.js --data <file> --out-dir <dir> [--assets <urls.json>]` reads it and writes the Google Slides requests for the deck in [deck_contract.md](deck_contract.md) (`plan.json` and one `batch-NN.json` per slide). The builder owns layout, colors, slide order, pill text, and placeholders. The data file holds only what Jira says.

## Shape

```json
{
  "pulledAt": "2026-10-29",
  "initiatives": [
    {
      "key": "TPMO-1001",
      "name": "Unified Evidence Workspace",
      "status": "In Progress",
      "assignee": "Avery Example",
      "tpmLead": "Jordan Sample",
      "rag": "At Risk (Yellow)",
      "vision": "One place where control owners collect, review, and reuse audit evidence.",
      "capabilities": [
        {
          "key": "TPMO-1101",
          "name": "Evidence Request Inbox",
          "status": "In Progress",
          "assignee": "Riley Example",
          "rag": "On Track (Green)",
          "statusUpdate": "[10/27/2026] Beta cohort onboarded.",
          "statusUpdateDate": "10/27/2026",
          "risks": "Search latency above target for large workspaces.",
          "blockers": null,
          "leads": { "engineering": "Casey Example", "product": "Morgan Example", "ux": null },
          "milestones": { "eap": "2026-11-16", "ga": "2027-02-01", "next": null },
          "sharedWith": []
        }
      ]
    }
  ]
}
```

## Fields

Field ids and fallbacks are in [deck_contract.md — Fields](deck_contract.md#fields). "Text or null" fields may also be left out; a missing field reads as `null`.

| Field               | Type              | Source                                                                                                                                                                                                                      |
| ------------------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pulledAt`          | `YYYY-MM-DD`      | The date the agent read Jira. Printed on the cover.                                                                                                                                                                         |
| `initiatives`       | non-empty array   | One entry per key the user named, in the user's order.                                                                                                                                                                      |
| `key`, `name`       | non-empty strings | Issue key and `summary`. Keys look like `PROJ-123`.                                                                                                                                                                         |
| `status`            | non-empty string  | Jira `status.name`.                                                                                                                                                                                                         |
| `assignee`          | text or null      | Assignee display name.                                                                                                                                                                                                      |
| `tpmLead`           | text or null      | L1 only. The description's TPM Lead. Used as the owner when `assignee` is null.                                                                                                                                             |
| `rag`               | text or null      | The stored Program Status value, as Jira has it (`On Track (Green)`, `At Risk (Yellow)`, `Critical (Red)`, `N/A (Gray)`). `null` when unset. Never inferred.                                                                |
| `vision`            | text or null      | L1 only. The Vision description section, raw. Jira wiki markup is fine; the builder strips it.                                                                                                                              |
| `capabilities`      | array             | L1 only. One entry per L2 Epic on an inward `Contents` link, in Jira link order. `[]` when none are linked.                                                                                                                 |
| `statusUpdate`      | text or null      | L2. The Status Update field, raw, including any bracketed date at the start.                                                                                                                                                |
| `statusUpdateDate`  | text or null      | L2. The bracketed date at the start of `statusUpdate` without brackets (`10/27/2026`), or `null` when the text has none. Optional; derived if missing.                                                                      |
| `risks`, `blockers` | text or null      | L2. The Elevated Risks & Issues and Blockers description sections, raw. `null`, `""`, `N/A`, and `None` all render the empty-card placeholder.                                                                              |
| `leads`             | object or null    | L2. `engineering` and `product` from the user-picker fields (the Engineering Lead and Product Manager description headings as fallback); `ux` from the UXD Lead heading.                                                    |
| `milestones`        | object or null    | L2. `eap` and `ga` (the EAP Date and GA Date fields, else a date or quarter in the description section of the same name) and `next` (Next Milestone) as they read in Jira. Leave unset ones `null`; the builder omits them. |
| `sharedWith`        | array of keys     | L2. Other Initiatives this L2 `partly makes up` (outward `Contents` links to an Initiative), not counting the one it is listed under. `[]` when none.                                                                       |

The data file has no field for asks of leadership. The asks card is always the placeholder.

Extra fields are ignored.

## Validation

The builder checks the whole file before it writes anything. It prints one `slides_requests: <problem>` line per error and exits 1 without writing a batch, for example:

```text
slides_requests: initiatives[0] (TPMO-1001).capabilities[0] (TPMO-1101).statusUpdateDate must be "10/27/2026", the bracketed date at the start of statusUpdate
slides_requests: initiatives[1] (TPMO-1002).capabilities must be an array (use [] when no L2s are linked)
```

It also exits 1 when `--data` or `--out-dir` is missing or the file is not valid JSON.

On success it prints the output path and one line per slide. Warnings go to stderr and do not stop the build: an L2 with no Status Update, an In Progress L2 whose Status Update date is more than 14 days before `pulledAt` or cannot be read as a date (`10/27/2026`, `10.27.2026`, `10-27-2026`, `2026-10-27`, and `2026/10/27` are read), an L2 that is not Done, Closed, Resolved, or Cancelled with an EAP or GA date before `pulledAt`, an overview table with more L2s than fit, and any card whose text was cut to fit (cut text ends in ` …`).

## Extractor

```bash
node scripts/extract_jira.js --keys TPMO-1001,TPMO-1002 --pulled 2026-11-04 [--fields fields.json] --out <data.json> <result.json> [...]
```

Each result file is a saved `jira_batch_get_issues` result (`{ "results": [{ "data": <issue> }] }`); pass the initiatives' and the L2s' results together. The extractor keeps the initiatives in `--keys` order and the L2s in Jira link order, reads every field in the table above, checks the result with the generator's validation, and writes the data file. It prints a `warning` line on stderr for each ticket that still uses a retired template heading (see [deck_contract.md — Fields](deck_contract.md#fields)); the section is not read from the old name. It also warns when an outward Contents link has no issue type and the linked issue is not among the result files, since that L2 is then not marked SHARED.

`--fields` is an optional JSON object that overrides the fallback ids in [deck_contract.md — Fields](deck_contract.md#fields) by name: `statusUpdate`, `rag`, `engineering`, `product`, `eap`, `ga`, `next` (Next Milestone; read only when given), and `contentsLink` (the composition link type's name, default `Contents`). For example `{ "rag": "customfield_37121", "next": "customfield_40001" }`.

Exit codes: 1 bad arguments; 2 unusable input (an unreadable file, a key that is not an Initiative, an unknown `--fields` name); 3 an initiative or L2 missing from the result files, with the keys to fetch.

## Sample

The skill's `test/fixtures/` folder in the tpm-skills repository holds synthetic samples. The installed plugin does not include it. `shareout_sample.json` is a complete example: two initiatives, one with three L2s (one SHARED, one with no health and empty sections) and one with none. `jira_initiatives.json` and `jira_epics.json` are synthetic `jira_batch_get_issues` results for the same initiatives. The smoke test and unit tests use them.
