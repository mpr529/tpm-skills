# Run details

The agent instructions are in [SKILL.md](../SKILL.md). This file holds the detail for Steps 1 to 5, the slide order check, the deck's design decisions, and when a request is a data refresh rather than a change to the curated set. Read the section for a step before running it.

## Step 1: Brand images (optional)

Slides can only load an image from a public `https` URL, so the deck has brand images only when the user gives a small JSON file that maps image names to URLs, for example `{"workiva-logo-steel.png": "https://…"}`. The names it accepts are listed as `ASSET_FILES` in `scripts/slides_requests.ts`; any name left out is skipped. Use the file the user names, and pass it as `--assets` in Step 5. With no such file, skip this step and tell the user the deck builds without logos, backgrounds, or section art. Do not look for images on disk or in another skill.

## Step 2: Resolve field and link names

1. **Status Update field:** call `jira_get_fields` and pick the field whose name is exactly `Status Update`. Field IDs vary by Jira site, so do not assume one. If no field or more than one matches, fall back to `customfield_24320` and say so in chat.
2. **Composition link:** call `jira_get_link_types` and find the PMO composition type. Default: name **`Contents`** (id `10071`), inward **"is made up of"**, outward **"partly makes up"**. If the site returns something different, use what it returns and tell the user.

Pass a non-default field id as `--status-field` and a non-default link name as `--link-type` to `extract_live_data.ts` in Step 4.

## Step 3: Fetch live Jira data

Every Jira key in `assets/initiatives.json` is needed: each initiative's `detailsKey` and `epicsKey`, falling back to `key` (which key supplies which field: `live_data_format.md`). `node scripts/extract_live_data.ts --list-keys` prints them, comma-separated. Fetch them with `jira_batch_get_issues` (Claude Code: `mcp__atlassian__jira_batch_get_issues`; Cursor: the same name on the Atlassian MCP server), requesting `status`, `issuelinks`, and the Status Update field from Step 2.

The `issuelinks` of an L1 initiative can run to megabytes. Use the saved result file; if the result came back inline, write it unchanged to a file. Never retype or summarize Jira data. Several smaller batches are fine: keep every result file for Step 4.

**Epics:** an initiative's epics are its **child** composition links only. On the initiative's `issuelinks`, keep entries where `type.name` is the composition link from Step 2 (default `Contents`) **and** `inwardIssue` is set **and** `inwardIssue.fields.issuetype.name` is `Epic`. Ignore every other link type and every `outwardIssue` (those are parents or unrelated links). `extract_live_data.ts` applies this rule; do not apply it by hand.

## Step 4: Write the live data file

```bash
export TPMO_OUTPUT_DIR="${TPMO_OUTPUT_DIR:-${TMPDIR:-/tmp}/tpm-initiative-report}"
mkdir -p "$TPMO_OUTPUT_DIR"
node scripts/extract_live_data.ts [--status-field <id>] [--link-type <name>] \
  --out "$TPMO_OUTPUT_DIR/tpmo_live_data.json" <result files>
```

The file has the shape in `live_data_format.md`: an `issues` object keyed by Jira key, with `status`, raw `statusUpdate` (or `null`), and `epics` (`name`, `status`). Exit 3 lists keys missing from the inputs: fetch them (Step 3) and run again with every result file. Exit 2 names an input that is not usable; fix the fetch, not the output file.

## Step 5: Build the Slides requests

Run from this skill directory (`skills/tpm-initiative-report/`). Node 26 or newer runs the TypeScript scripts in `scripts/` directly; no package install is needed.

```bash
node scripts/slides_requests.ts --data "$TPMO_OUTPUT_DIR/tpmo_live_data.json" \
  --out-dir "$TPMO_OUTPUT_DIR/slides" [--assets <urls.json>]
```

It writes `plan.json`, one `batch-NN.json` per slide, and `order.json` in `${TPMO_OUTPUT_DIR}/slides`. Each batch is compacted (colors to three decimals, neighbouring table cell fills joined) without changing what Slides draws. A non-zero exit means nothing was written: the script prints each problem (missing issue key, malformed epics, invalid JSON, a bad `--assets` file). Fix the data and re-run; never work around a failure by editing `slides_requests.ts`. Lines starting `slides_requests: warning` name initiatives with an empty Status Update and any table that runs past the bottom margin. Report them to the user.

## Checking the slide order

Step 8 of the Main agent steps in `slides_flow.md`, after the starting slide is deleted.

One `read_presentation` with `fields` `["slides.objectId"]`, saved unchanged to `$TPMO_OUTPUT_DIR/order_read.json`, then `node <skill-dir>/scripts/check_order.ts --plan "$TPMO_OUTPUT_DIR/slides/plan.json" --deck "$TPMO_OUTPUT_DIR/order_read.json"`. Exit 0 means the deck holds exactly the slides in the plan, in plan order; put its line in the checklist. On exit 3, act on each line it prints, then read and check once more:

- **`is where slide N belongs`:** send `order.json` again, unchanged (or the trimmed list from step 6); it is safe to send again.
- **`missing slide`:** a slide step 5 gave up on; report it, and do not send `order.json` with its entry.
- **`extra slide`:** a starting slide step 7 missed is deleted as in step 7; any other extra slide is not from this run, so report it and leave it.

## Design decisions

Change these only after the user confirms.

- **Theme**: Light — warm cream `FCF4E8` background, blue top bar
- **Font**: Roboto stands in for Adelle Sans (Adelle Sans is not in Google Slides)
- **Font sizes**: Overview 10pt · Status Update 10pt · Epic names one size per section: the largest from 7 to 15pt that fits the section's longest epic name, the same on every detail slide in that section (sections with long names come out at 7pt)
- **Status pill colors**: Orange = In Progress · Green = Done/Closed · Grey = Open/Not Yet Started
- **Epic sort order**: Done/Closed → In Progress → Open/Not Yet Started
- **Initiative set**: The `groups` array in `assets/initiatives.json` is **manually curated** (which initiatives appear in the deck). Jira `status` is shown on pills and tables only. There is **no runtime filter** on Jira status. Membership changes are a PR to that file.

## Data refresh vs. full rebuild

- **Quick refresh** (status, status updates, epics): Steps 2–6. No file in this skill changes. About 2 minutes.
- **Curated change** (add or remove initiatives, change groups, owners, `overview`, `tableSummary`): do not run the deck. Edit `assets/initiatives.json` and open a PR. `tests/initiative-data.test.ts` checks it.
