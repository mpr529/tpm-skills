---
name: tpm-heads-up-read
description: >-
  Triggers: "what's raised to L1 in Heads Up", "show the Heads Up risks for an initiative",
  "which Heads Up risks are stale", "which Heads Up risks have no next step", "summarize the
  Heads Up risk ledger", "/tpm-heads-up-read". Reads and summarizes risks in Heads Up, the
  Initiative Risk Ledger, from its view-only Google spreadsheet: what is open, raised to L1,
  materialized, high priority, stale or missing a next step for an initiative or capability.
  Read-only; it cannot add or change risks. Use only when the request names Heads Up, the
  Initiative Risk Ledger, a Heads Up link, or a risk ID like R-0042; if it could mean a
  standalone RAID log instead, ask which. Not for: adding or changing a Heads Up risk (use
  tpm-heads-up-write), getting an initiative or capability onto Heads Up (use
  tpm-heads-up-onboarding), or a standalone RAID log outside Heads Up (use tpm-raid-log).
version: 1.0.2
updated: 2026-11-24
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm, risk, heads-up, read-only, program-management]
  version: "1.0.2"
  updated: "2026-11-24"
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

## Prerequisites

- The Google Sheets MCP is connected. The two tools used are `get_spreadsheet` and `get_values` (Claude Code: `mcp__google-sheets__get_spreadsheet`, `mcp__google-sheets__get_values`; Cursor: the same names on the Google Sheets MCP server).
- The spreadsheet ID and app URL in [references/heads_up_config.md](references/heads_up_config.md) are real values, not placeholders.

## Instructions

1. **Pick the scope** from the request: an initiative (its key or name), a capability, one risk (`R-0042`), or company-wide. Match a name against the Ledgers tab. See [Narrowing](references/data_model.md#narrowing). "The risks for an initiative" means what the app's L1 view shows: the initiative's own risks plus its **raised** capability risks. Say so in the answer, and offer all capability risks if the user wants them.
2. **Read Ledgers first** (small). If the key or name is not on a ledger whose `link_state` is not `Archived`, or the question covers more than one initiative or is company-wide, also read the Jira cache tab (see [When a key has no ledger](#when-a-key-has-no-ledger)). Then read the whole Risks tab. Use the sheet name alone as the range (`Risks`), not a fixed range such as `A1:AH1000`, and compare the rows you got with the tab's row count from `get_spreadsheet`. If the tab is large, read it in blocks of 1,000 rows until you reach the row count. If you could not read all of it, say so in the answer. Find every column by its header name in row 1, never by position. A row can be shorter than the header row, so treat a missing cell as blank. See [references/data_model.md](references/data_model.md) for the tabs, stored values, and which rows to skip.
3. **Filter**: drop soft-deleted rows, rows whose ledger is archived, and `DEMO-` initiatives unless the user asked about them. For a question about more than one initiative, or company-wide, use the Jira cache read to list what has no ledger, by its state below ("3 initiatives are not enrolled in Heads Up: …"; "TPMO-9005 is missing its ledger"), so they do not look like ledgers with no risks.
4. **Compute** Priority, stale, no next step and raised-to-L1 exactly as written in [references/computed_rules.md](references/computed_rules.md). These are not stored in the spreadsheet. Today is the current date in America/Chicago.
5. **Answer** in the format below. Use [references/chat_display.md](references/chat_display.md) for emojis in chat only (never in the spreadsheet). When the user asks what a term means (Impact, Source, Severity), explain it with [references/definitions.md](references/definitions.md).

### When a key has no ledger

Work out which state it is in from the Ledgers and Jira cache rows (`l1_keys` is comma-separated), checking in this order (the first that matches is the state). Say it in one line, and point to `tpm-heads-up-onboarding` for what to do next:

- **Archived:** a Ledgers row with `link_state` `Archived`. Its risks no longer count.
- **Done in Jira:** a capability with `status_category` `Done` and no Ledgers row. It does not get a ledger, and Refresh L2 links will not add one.
- **Missing ledger:** a capability with an enrolled initiative in `l1_keys` and no Ledgers row. It gets one when anyone opens the initiative in Heads Up and chooses **Jira Sync ▾ → Refresh L2 links**, or at the nightly sync.
- **Not enrolled:** an initiative in Jira cache with no Ledgers row, or a capability none of whose `l1_keys` is enrolled.
- **Not found:** in neither tab. Say you cannot find it, and ask the user to check the key.

## Rules

- Use only the read tools above. Do not read the spreadsheet any other way.
- Do not read tokens or credentials, and do not call Google's REST API directly.
- Show a person's name, never an email address, in an answer. See [People](references/data_model.md#people).
- Keep answers short and factual. No advice unless asked.

## Answer format

Chat only: priority, impact, and flags use the labels in [references/chat_display.md](references/chat_display.md). Stored sheet values stay plain; you are formatting for the user.

- Lead with the number and what you counted: "3 open risks are ✋ Raised to L1 on TPMO-9001."
- Each risk is a first line plus bullets, no table. First line: the **risk ID as a markdown link** built from the app URL (see [Links](references/data_model.md#links)), never a bare URL, then `· Title · Status` (add `· 7d over` when past update due). Under it, bullets: first an **unlabeled** line of priority, then any flags, then impact and source; then **Owner**, **Description**, **Next step** (say "none" when blank; label it **Outcome** on a Closed risk).
- Include the description on every ordinary request ("get the open risks for X"), not only when asked. Keep it to one short line, trimmed if long.
- State the filter you applied when it is not obvious (open only, not deleted, archived ledgers left out).
- Nothing matches: say so and what you checked.
- More than about 10 risks: show the 10 most urgent in the [order](references/computed_rules.md#order) and give the total.

## Examples

**Example 1: L1 risks**

- Request: "What's raised to L1 in Heads Up for TPMO-9001?"
- Result: Leads with the count ("3 open risks are raised to L1 on TPMO-9001"), then lists each risk with its linked ID, title, status, priority, owner, description and next step.

**Example 2: Ambiguous ask**

- Request: "Summarize the risks for the Atlas program."
- Result: Asks "Do you mean the risks in Heads Up, or a standalone RAID log?" before reading anything.

## Quality rules

- Every count and date comes from rows you read in this run, not from memory or an earlier answer.
- Columns are found by header name; no position is hard-coded.
- Deleted rows, archived ledgers and `DEMO-` initiatives are excluded from counts unless the user asked for them, and the answer says so.
- Stale, no-next-step and Priority follow `references/computed_rules.md` exactly, including the America/Chicago date.
- The answer says so when the Risks tab could not be read in full, and lists what has no ledger, by state, in a multi-initiative or company-wide answer.
- A key with no ledger is reported by its state (archived, not enrolled, Done in Jira, missing ledger, not found), never as a ledger with no risks.
- No email addresses appear in the answer.
- No call is made that changes the spreadsheet.
- Emojis appear only in chat per [references/chat_display.md](references/chat_display.md), never in sheet values.

## Troubleshooting

- **The Google Sheets MCP tools are not available:** stop and tell the user to enable the Google Sheets MCP.
- **A value in `references/heads_up_config.md` is a placeholder:** stop and tell the user the skill is not configured.
- **The request says "risks" or "RAID" but never names Heads Up, an initiative key or a ledger:** ask one question before reading anything: "Do you mean the risks in Heads Up, or a standalone RAID log?" Continue only if they say Heads Up.
- **A key has no ledger:** report its state as in [When a key has no ledger](#when-a-key-has-no-ledger), never as a ledger with no risks.
- **The Risks tab could not be read in full:** say so in the answer.

## Limitations

- Read only. Never call a tool that changes the spreadsheet; it is view-only for everyone but its owner, so a change would only fail.
- Asked to add, update, close, delete, raise or mark a risk materialized? Say this skill cannot, name `tpm-heads-up-write`, and give the change as text with the risk's link.
- Priority, stale, no-next-step and raised-to-L1 are computed from the rows read in this run; they are not stored in the spreadsheet.
- A standalone RAID log outside Heads Up belongs to `tpm-raid-log`, and enrollment questions to `tpm-heads-up-onboarding`.

## Related skills

- [`tpm-heads-up-write`](../tpm-heads-up-write/SKILL.md): drafts new risks and changes for a person to accept in Heads Up.
- [`tpm-heads-up-onboarding`](../tpm-heads-up-onboarding/SKILL.md): gets an initiative or capability onto Heads Up, and plans moving an existing RAID log in.
- [`tpm-raid-log`](../tpm-raid-log/SKILL.md): creates and triages a standalone RAID log that is not in Heads Up.
