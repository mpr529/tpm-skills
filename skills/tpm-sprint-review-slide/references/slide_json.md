# slide.json

Input to `scripts/slides_requests.ts`. A complete example is [`example_slide.json`](example_slide.json).

The CLI resolves the Jira base before it validates. `buildPlan(data, outDir, { jiraBase }, env)` applies the same order (`jira_self`, `jira_base`, `--jira-base`, `JIRA_BASE_URL`) and treats a blank value as unset. Code that calls `buildDeck` directly must pass data through `prepareData(data, { jiraBase }, env)` first.

| Key | Required | Value |
| --- | --- | --- |
| `team` | yes | Team name for the eyebrow, e.g. `Wdata / Cube` |
| `jira_self` | no | The `self` URL of any Jira issue you fetched (`https://<host>/rest/api/2/issue/<id>`). The builder derives the Jira base from it and links keys to `<base>/browse/<KEY>`. Wins over the next sources |
| `jira_base` | no | Explicit Jira base URL (`https://<host>`), used when `jira_self` is absent. Also accepted as `--jira-base <url>` or the `JIRA_BASE_URL` environment variable, in that order. With none set, keys are plain text. A `jira_base` that is not an http(s) URL stops the run with an error and is not skipped in favor of `--jira-base`; a blank one counts as unset |
| `logo_url` | no | Public `https` URL of a logo image for the footer. Without it the footer shows a text wordmark (Slides cannot take a local file) |
| `generated` | no | Date shown in the footer, e.g. `Oct 27, 2026` |
| `sprint.name` | yes | Jira sprint name |
| `sprint.dates` | no | Display dates, e.g. `Oct 14 – Oct 28, 2026`. Falls back to `sprint.name` |
| `sprint.board_id` | no | Shown in the footer |
| `anchor.level` | yes | `L2`, `L1`, or `team` (Step 7) |
| `anchor.title` | yes | Left-panel title |
| `anchor.key` | no | TPMO key under the title, linked to Jira |
| `anchor.description` | no | 1–2 sentences, ≤ 300 characters. A newline starts a new paragraph |
| `anchor.parent` | no | `{level, key, name}` shown above the title, e.g. the L1 when the anchor is an L2 |
| `goals[]` | yes | 1–4 goals |
| `goals[].goal` | yes | The sprint goal as an outcome |
| `goals[].result` | yes | ≤ 110 characters; `slides_requests.ts` rejects longer text |
| `goals[].status` | yes | `met`, `partial`, or `missed` |
| `goals[].done` | no | Done ticket count |
| `goals[].total` | no | Total ticket count; with `done`, draws the progress bar |
| `goals[].l2` | no | `{key, name}`. Shown on the goal card when `anchor.level` is `L1` or `team`; `null` shows "Not linked to an L2" |
| `goals[].l1` | no | `{key, name}`. Prefixed to the card label when `anchor.level` is `team` |
| `notes` | no | Speaker notes, e.g. the ticket keys behind each result |
