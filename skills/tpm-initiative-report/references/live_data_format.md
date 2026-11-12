# Live data file format

`scripts/slides_requests.js --data <file> --out-dir <dir>` reads the Jira data fetched for one run from a JSON file. Curated content (groups, initiative keys, names, owners, `overview`, `tableSummary`) is not in this file; it comes from [`initiatives.json`](initiatives.json).

## Shape

```json
{
  "issues": {
    "TPMO-161": {
      "status": "In Progress",
      "statusUpdate": "Raw Status Update field text, wiki markup is fine",
      "epics": [
        { "name": "Audit Readiness (CM/AM)", "status": "Open" },
        { "name": "Business-Aligned Universe (CM/AM)", "status": "In Progress" }
      ]
    },
    "PRG-165": { "status": "In Progress", "statusUpdate": "…" },
    "TPMO-47": { "epics": [{ "name": "BYOF (Capability)", "status": "In Progress" }] }
  }
}
```

`issues` is an object keyed by Jira issue key. Each initiative in `initiatives.json` reads from two keys:

- **Details key** (`detailsKey`, else `key`): needs `status` and `statusUpdate`.
- **Epics key** (`epicsKey`, else `key`): needs `epics`.

Only BYOF sets both (`PRG-165` for details, `TPMO-47` for epics). Every other initiative uses its own key for all three fields.

| Field            | Type             | Source                                                                                                                                               |
| ---------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `status`         | non-empty string | Jira `status.name` of the details key                                                                                                                |
| `statusUpdate`   | string or `null` | The **Status Update** custom field, raw. `null` or `""` when the field is empty. The builder strips wiki markup.                                     |
| `epics`          | array            | One `{ "name", "status" }` per child epic: `issuelinks` where `type.name` is the composition link (default `Contents`) and `inwardIssue` is an Epic. |
| `epics[].name`   | non-empty string | `inwardIssue.fields.summary`                                                                                                                         |
| `epics[].status` | non-empty string | `inwardIssue.fields.status.name`                                                                                                                     |

Extra fields and extra issue keys are ignored. Epic order does not matter; the builder sorts by status.

## Validation

The builder checks the file before it writes anything. On any problem it prints every error (for example `issues["TPMO-161"] is missing (GRC Core)`) and exits with status 1 without writing a batch. It also exits 1 if `--data` or `--out-dir` is missing, the file cannot be read, or it is not valid JSON.

An initiative with an empty Status Update still renders ("No Status Update in Jira.") and prints a warning on stderr. Check those warnings before publishing.

## Sample

The skill's `test/fixtures/live_data_sample.json` in the tpm-skills repository is a complete example (a May 2026 snapshot). The installed plugin does not include it. The unit tests use it. Do not publish a deck built from it.

## Brand images (`--assets`)

Optional. A JSON object of `{ "<image name>": "<public https URL>" }`, for example `{"workiva-logo-steel.png": "https://…"}`. Slides fetches each image itself, so the URL must be public and `https`. The accepted names are `ASSET_FILES` in `scripts/slides_requests.js`; an unknown name or a non-https URL exits 1. A name left out is skipped, and with no file the deck has no logos or art.
