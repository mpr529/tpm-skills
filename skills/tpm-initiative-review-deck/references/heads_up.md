# Heads Up risks in the deck

Heads Up is the Initiative Risk Ledger. This skill reads it, never writes it. The selection is `scripts/heads_up.py`; the deck shows the result.

| Name | Value |
| --- | --- |
| `SPREADSHEET_ID` | `1ORQIeW1-vfeqdfaXWwzjbMh3nm7WaqUDxI1iejrzC80` (the view-only ledger) |
| `APP_URL` | `https://script.google.com/a/macros/workiva.com/s/AKfycbyQ1IbahHV9gukXupYfE8afqA_qDaF7rm8bMKC3ps_MEcvdPdXLXv-u5rcr-4K9lYY6/exec` |

These are the same identifiers `tpm-heads-up-read` uses. If the ledger or app is ever re-created, update them there and here.

## Reading the ledger

Read two tabs with the Sheets MCP `get_values`, by tab name and the whole tab: `Ledgers` and `Risks`. Check the rows you received against each tab's row count (`get_spreadsheet`); for a big tab read in blocks of 1,000 rows. Save each result unchanged (large results are already saved to a file), then:

```bash
python3 <skill-dir>/scripts/heads_up.py --l1-key <KEY> --app-url "<APP_URL>" --ledgers "$WORK/ledgers.json" --risks "$WORK/risks.json" --out "$WORK/heads_up.json"
```

Exit 2 means the input is not the `get_values` shape or a column is missing: say so and build the deck without Heads Up.

## What is selected

The rules are the ones in `tpm-heads-up-read` (its `computed_rules.md`), so the deck agrees with the app.

- **Enrolled** means the Ledgers tab has an L1 row for the key whose `link_state` is not `Archived`. If not, nothing is selected and the deck says the initiative is not enrolled.
- **Kept:** risks of this L1 that are not Closed, not soft-deleted (`deleted_on` blank), and whose ledger is not archived. Closed risks never appear.
- **Priority** comes from severity and likelihood (High, Medium, Low, Unrated). **Order** is the app's: Materialized, then Raised to L1, then priority, then oldest update first. **Update due** uses the thresholds High 7, Medium 14, Low 30, Unrated 7 days.
- **L1 view** (the "Risks in Heads Up" slide): the initiative's own risks plus its open L2 risks raised to L1, at most five, with the number left out and a link to the initiative in Heads Up.
- **By capability** (the line in each capability's first cell): every other open risk, counted per L2, with how many are High and how many are raised, and a link to that capability in Heads Up.

## Matching findings to the ledger

The skill also finds risks from Jira (the cross-capability themes, and the reasons behind Critical and At Risk capabilities, each matched the same way). `heads_up.json` lists every kept risk under `open_risks` so each finding can be matched. A theme already logged shows its risk ids; a theme with no match is marked as a gap in yellow (see [authoring_guide.md](authoring_guide.md#themes-1-to-5)). The skill never adds the gap to the ledger; the lead logs it, or deletes the theme.

## Links

`APP_URL?risk=R-0042`, `APP_URL?l2=TPMO-1`, `APP_URL?l1=TPMO-1`. The deck links the risk ID, each capability's count line and the "Open <KEY> in Heads Up" line. Open risks beyond the shown ones are reached through those links, not listed.

## Not covered

`DEMO-` initiatives are test data in the ledger; if the key is one, the skill still builds the slide because the user asked for that key. The Commitments tabs are not read. Drafted risks in the agent inbox are not read.
