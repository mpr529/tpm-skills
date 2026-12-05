---
name: tpm-heads-up-read
description: >-
  Triggers: "show the Heads Up risks", "/tpm-heads-up-read". Summarizes Heads Up risks, read-only.
  Not for: changing risks (tpm-heads-up-write).
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm, risk, heads-up, read-only, program-management]
  version: "1.2.0"
  updated: "2026-12-04"
---

# Heads Up: read risks

Full context, failure modes, and the changelog: [process-reference.md](references/process-reference.md).

## Purpose

- Answer questions about the risks in Heads Up (the Initiative Risk Ledger), reading its Google spreadsheet through the Google Sheets MCP.
- Stay read-only: it never changes Heads Up. See [Limitations](#limitations) and [Rules](#rules).

## Task detection

Run this skill when the request is about the risks in Heads Up: an initiative's or capability's ledger, what is raised to L1, which risks are stale, materialized, high priority or missing a next step, or a Heads Up link or risk ID such as `R-0042`.

Do not run it, and say which skill to use instead, when the request is to:

- add, change, close or delete a risk: use `tpm-heads-up-write`, which drafts changes for a person to accept;
- get an initiative or capability onto Heads Up, or find out who can enroll it: use `tpm-heads-up-onboarding`;
- build or triage a RAID log that is not in Heads Up: use `tpm-raid-log`.

It also answers requests such as "which Heads Up risks are stale", "which Heads Up risks have no next step", "summarize the Heads Up risk ledger".

## Prerequisites

- The Google Sheets MCP is connected. The two tools used are `get_spreadsheet` and `get_values` (Claude Code: `mcp__google-sheets__get_spreadsheet`, `mcp__google-sheets__get_values`; Cursor: the same names on the Google Sheets MCP server).
- The spreadsheet ID and app URL in [references/heads_up_config.md](references/heads_up_config.md) are real values, not placeholders.
- Node 26 or newer for the script, and, for questions about several initiatives or company-wide, a sub-agent (Claude Code: the Agent tool; Cursor: the Task tool). Without them, do the same steps here, or by hand where there is no shell.

## Available Scripts

| Script | Purpose |
| --- | --- |
| [`scripts/query_risks.ts`](scripts/query_risks.ts) | Applies the computed rules to the saved tabs for a scope and prints the counts and the 10 most urgent risks |
| [`scripts/sheet_rows.ts`](scripts/sheet_rows.ts) | Shared helpers, an identical copy in each Heads Up skill |
| `scripts/package.json`, `scripts/tsconfig.json` | Module marker and strict TypeScript settings |

`run_script` means running a file with `node` in the host shell (Claude Code: `Bash`; Cursor: `Shell`); it is not a separate tool. `$WORK` is a new folder for this run.

## Instructions

1. **Pick the scope:** an initiative (key or name), a capability, one risk (`R-0042`), several initiatives, or company-wide; match a name against Ledgers ([Narrowing](references/data_model.md#narrowing)). An initiative means the app's L1 view (its own risks plus its **raised** capability risks); say so, and offer all capability risks.
2. **Save the tabs.** `get_values` on `Ledgers` and the whole `Risks` tab by sheet name (blocks of 1,000 rows if large), plus `Jira cache` when the key has no live ledger or the question covers several initiatives or is company-wide, each saved unchanged to `$WORK`. For several initiatives or company-wide, a read-only sub-agent does this step and the next and returns only the script's output. [references/querying.md](references/querying.md).
3. **Compute with the script.** `run_script` `scripts/query_risks.ts` with the scope and filters. It applies [references/computed_rules.md](references/computed_rules.md) (Priority, update due, no next step, raised to L1, order, today in America/Chicago) and leaves out deleted rows, archived ledgers and `DEMO-` keys unless asked. Without a shell, compute exactly as that file says.
4. **Report what has no ledger** by its state ([When a key has no ledger](references/data_model.md#when-a-key-has-no-ledger)): the script's `no_ledger`, never as a ledger with no risks.
5. **Answer** in the [Answer format](references/data_model.md#answer-format), with [references/chat_display.md](references/chat_display.md) for emojis in chat only. Explain a term (Impact, Source, Severity) with [references/definitions.md](references/definitions.md).

## Rules

- Use only the read tools above. Do not read the spreadsheet any other way.
- Do not read tokens or credentials, and do not call Google's REST API directly.
- Show a person's name, never an email address, in an answer. See [People](references/data_model.md#people).
- Keep answers short and factual. No advice unless asked.

## Examples

**Example 1: L1 risks**

- Request: "What's raised to L1 in Heads Up for TPMO-9001?"
- Result: Runs `query_risks.ts --initiative TPMO-9001 --only raised`, leads with the count ("3 open risks are raised to L1 on TPMO-9001"), then lists each risk with its linked ID, title, status, priority, owner, description and next step.

**Example 2: Ambiguous ask**

- Request: "Summarize the risks for the Atlas program."
- Result: Asks "Do you mean the risks in Heads Up, or a standalone RAID log?" before reading anything.

## Quality rules

- Every count and date comes from rows read in this run, not from memory or an earlier answer.
- Columns are found by header name; no position is hard-coded.
- Deleted rows, archived ledgers and `DEMO-` initiatives are excluded from counts unless the user asked for them, and the answer says so.
- Stale, no-next-step and Priority follow `references/computed_rules.md` exactly, including the America/Chicago date.
- The answer says so when the Risks tab could not be read in full, and lists what has no ledger, by state, in a multi-initiative or company-wide answer.
- A key with no ledger is reported by its state (archived, not enrolled, Done in Jira, missing ledger, not found), never as a ledger with no risks.
- No email addresses appear in the answer, and no call is made that changes the spreadsheet.
- Emojis appear only in chat per [references/chat_display.md](references/chat_display.md), never in sheet values.

## Troubleshooting

- **The Google Sheets MCP tools are not available:** stop and tell the user to enable the Google Sheets MCP.
- **A value in `references/heads_up_config.md` is a placeholder:** stop and tell the user the skill is not configured.
- **The request says "risks" or "RAID" but never names Heads Up, an initiative key or a ledger:** ask one question before reading anything: "Do you mean the risks in Heads Up, or a standalone RAID log?" Continue only if they say Heads Up.
- **The Risks tab could not be read in full:** say so in the answer.
- **A spreadsheet call fails, or the script exits 2:** report the failing call and error, read the tab again once, check the headers match the ledger columns before summarizing, and name any skipped rows; never fill in a missing value.

## Limitations

- Read only. Never call a tool that changes the spreadsheet; it is view-only for everyone but its owner, so a change would only fail.
- Asked to add, update, close, delete, raise or mark a risk materialized? Say this skill cannot, name `tpm-heads-up-write`, and give the change as text with the risk's link.
- Priority, stale, no-next-step and raised-to-L1 are computed from the rows read in this run; they are not stored in the spreadsheet.
- A standalone RAID log outside Heads Up belongs to `tpm-raid-log`, and enrollment questions to `tpm-heads-up-onboarding`.

## Related skills

- [`tpm-heads-up-write`](../tpm-heads-up-write/SKILL.md): drafts new risks and changes for a person to accept in Heads Up.
- [`tpm-heads-up-onboarding`](../tpm-heads-up-onboarding/SKILL.md): gets an initiative or capability onto Heads Up, and plans moving an existing RAID log in.
- [`tpm-raid-log`](../tpm-raid-log/SKILL.md): creates and triages a standalone RAID log that is not in Heads Up.
