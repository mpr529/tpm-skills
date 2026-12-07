---
name: tpm-heads-up-write
description: >-
  Triggers: "add this risk to Heads Up", "/tpm-heads-up-write". Drafts Heads Up risks for review.
  Not for: reading risks (tpm-heads-up-read).
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm, risk, heads-up, drafts, program-management]
  version: "1.2.2"
  updated: "2026-12-07"
---

# Heads Up: draft risks

Full context, failure modes, test prompts, and the changelog: [process-reference.md](references/process-reference.md).

## Purpose

- Draft new risks, and changes to existing risks, for Heads Up (the Initiative Risk Ledger) from notes, threads, documents and decisions, as proposals in its agent inbox spreadsheet. A person accepts or rejects each draft in Heads Up; accepting saves it at once.
- Also check what happened to drafts it wrote, fix them, and withdraw them.

## Task detection

Run this skill when the user wants risks added or changed in Heads Up: logging, updating, closing or raising a risk to L1, or capturing the risks in notes, a thread, a doc or a decision for an initiative or capability; also to check, fix or withdraw drafts it wrote.

Do not run it, and say which skill to use instead, when the request is to:

- read, count or summarize Heads Up risks: use `tpm-heads-up-read`;
- enroll an initiative, start a capability ledger, or plan moving a whole RAID log in: use `tpm-heads-up-onboarding`;
- build or triage a RAID log that is not in Heads Up: use `tpm-raid-log`;
- delete or move a risk: an agent cannot. Tell the user to open the ⋮ menu at the end of the risk's row in Heads Up: **Move to…** or **Delete** (the person who logged it, and the ledger's or initiative's assignee, can delete);
- send a risk to its Jira ticket ("sync to Jira", "push to Jira"): a person does it in the app with **Jira Sync ▾ → Send risks**. This is not **Raise to L1**, which this skill can draft.

## Prerequisites

- The Google Sheets MCP: `get_spreadsheet`, `get_values`, `append_values`, `update_values` (Claude Code: `mcp__google-sheets__get_values` and so on; Cursor: the same names on the Google Sheets MCP server; Claude chat: the connector's tools for the same four operations).
- The IDs and app URL in [references/heads_up_config.md](references/heads_up_config.md), with a real `INBOX_SPREADSHEET_ID`, not a placeholder (`PASTE_…`).
- The work email of the person the drafts are from, and the source to draft from.
- Node 26 or newer, and sub-agents (Claude Code: the Agent tool; Cursor: the Task tool) for steps 4 and 6. Without sub-agents, do their steps here; without a shell (Claude chat), apply the same rules by hand, as each reference says.

## Write gate

This skill writes to one place: the `Drafts` tab of the Heads Up agent inbox, a Google Sheets spreadsheet in Google Drive. It never writes to the Heads Up ledger, which is view-only. Every `append_values` and `update_values` call is made by the main agent; sub-agents only read.

- **New drafts:** show a plan: a one-line recommendation with a clear "say go", then a short table (new or change, target, title, what changes, where it came from; no draft ID), with risks about a named person and items missing a cause under **Check before drafting**. Wait for the user's explicit yes before any `append_values` or `update_values` call that adds a draft or changes what one says. "Go" approves the main table; each **Check before drafting** item needs its own answer. Never write on an assumed yes; show the plan again after any change. [Plan details](references/step_details.md#plan-details).
- **Withdrawing a draft:** the user asking to withdraw is the confirmation. Say which draft, then set it.
- **Fixing a draft:** a fix that only corrects a format problem named in `feedback` is covered by the yes already given; say what you changed. A fix that changes what the draft says needs a new yes.
- **Batching:** offer batches by ledger only when the drafts go to several ledgers; for one ledger, offer "write all N now". Say that drafts expire after 14 days and that the assignee gets **Bulk accept** once 3 or more are waiting.
- **Nothing reaches the ledger until a person accepts the draft in Heads Up.** Say so in the plan. <!-- accept-gate -->

## Available Scripts

| Script | Purpose |
| --- | --- |
| [`scripts/ledger_context.ts`](scripts/ledger_context.ts) | Lists the target ledgers' live risks and pending drafts (steps 4 and 5) |
| [`scripts/validate_rows.ts`](scripts/validate_rows.ts) | Checks the planned rows against the column rules (step 7) |
| [`scripts/sheet_rows.ts`](scripts/sheet_rows.ts) | Shared helpers, an identical copy in each Heads Up skill |
| `scripts/package.json`, `scripts/tsconfig.json` | Module marker and strict TypeScript settings |

`run_script` means running a file with `node` in the host shell (Claude Code: `Bash`; Cursor: `Shell`); it is not a separate tool. `$WORK` is a new folder for this run.

## Instructions

1. **Know who the drafts are from.** `proposed_by` is the work email of the person you work for, not yours. Ask once if unknown and reuse it; in reports use their name.
2. **Check the inbox.** `Drafts!A1:W1` must match the 19 headers in [references/draft_columns.md](references/draft_columns.md) plus the four app columns, and no `Drafts` protected range may overlap rows 2 and below of A to S; otherwise stop and ask the user to tell the owner of Heads Up. [Step 2](references/step_details.md#step-2-check-the-inbox-and-map-what-you-may-write).
3. **Find the ledger for each risk** on the Ledgers tab, skipping `Archived`; default to the initiative's key when unclear. No ledger: stop and hand over to `tpm-heads-up-onboarding`. [Step 3](references/step_details.md#step-3-find-where-each-risk-belongs).
4. **Decide new or change.** A read-only sub-agent saves the `Risks` tab and `Drafts!A:W` and `run_script` `scripts/ledger_context.ts` lists the target ledgers' live risks and pending drafts ([references/ledger_context.md](references/ledger_context.md)). A matched risk with news gets a **change**; with nothing new, name its `R-` ID. Say which risks you matched. [Step 4](references/step_details.md#step-4-read-what-is-already-there-then-decide-new-or-change).
5. **Leave pending drafts alone, anyone's.** Never redraft one; name another person's draft owner; put a fix to your own in the plan. [Step 5](references/step_details.md#step-5-check-the-pending-drafts-anyones).
6. **Build the rows** with [references/draft_columns.md](references/draft_columns.md) and [references/writing_risks.md](references/writing_risks.md), only from the source or what the user confirmed. Then run the fresh-context source check ([references/source_check.md](references/source_check.md)) and fix what it flags. [Step 6](references/step_details.md#step-6-build-the-rows).
7. **Validate, plan, yes, validate, write.** `run_script` `scripts/validate_rows.ts` until it prints `OK`, show the plan, and after the yes validate again, then send one `append_values` to `Drafts!A:S` (each row exactly 19 text values) and any approved `update_values` fixes. After a write error, read the rows back by `draft_id`; never retry blindly. [Step 7](references/step_details.md#step-7-show-the-plan-wait-for-the-yes-then-write).
8. **Report** (below), then on the user's next message read your rows back once by `draft_id`, silently. Fixing and withdrawing: [references/after_writing.md](references/after_writing.md). [Step 8](references/step_details.md#step-8-report-and-read-back).

## Rules

- Write only to the inbox's `Drafts` tab, columns A to S. Never write to columns T to W, row 1 or any other tab; Heads Up owns and protects them.
- Do not delete rows or clear cells in the inbox. Withdraw a draft instead.
- Change only rows whose `proposed_by` is the user's email. Never fix or withdraw someone else's draft; Heads Up cannot tell who changed a cell.
- Do not read tokens or credentials, and do not call Google's REST API directly.
- Propose `raised_to_l1` or `materialized` only when the source says so, and say in `reason` who said it.
- Never show an email address in chat; show people by name as in [People](references/chat_display.md#people). Keep replies short.

## Report

A few lines, with [references/chat_display.md](references/chat_display.md) in chat only: what you drafted, by ledger, with no draft ID; what you left out and why; what you left blank or guessed; that nothing is in the ledger until someone accepts it <!-- accept-gate -->; the five **Next action** items; one line with the count. No mention of `feedback` after a successful write. [Report details](references/step_details.md#report-details).

## Examples

**Example 1: Draft from notes**

- Request: "Draft Heads Up risks from these meeting notes for TPMO-9002."
- Result: Lists what TPMO-9002 holds, source-checks and validates the rows, shows a plan, waits for a yes, writes the drafts and reports them.

**Example 2: Withdraw a draft**

- Request: "Withdraw the draft about the vendor delay."
- Result: Names the draft, sets it to withdrawn, and says so. The request is the confirmation.

## Quality rules

- Nothing is written before the user's explicit yes, except a withdrawal the user asked for; nothing reaches the ledger until a person accepts it. <!-- accept-gate -->
- Every row passed `validate_rows.ts` before the plan and before sending: exactly 19 text values, never padded, a unique `draft_id`, allowed values only, no cell starting `=`, `+`, `@` or a `-` with no space after it, a new risk with title, description, impact and source, a change with at least one field. Headers, protected ranges and every `update_values` range were checked before writing; after a write error the rows were read back by `draft_id`, never retried blindly.
- Nothing pending on the ledger is drafted again, whoever drafted it, matched through `tracker_key`.
- Nothing is invented: owners, dates, ratings and numbers come from the source or a confirmed mapping, and the source check found none unsupported. Named-person and missing-cause items wait for their own answer; a missing owner or date is left blank and the plan says so.
- Drafts from a document or thread carry its link in `links`.
- The report has all five next-action items and no email address, and a successful write does not mention `feedback` or a wait time.
- Columns T to W, row 1, other tabs and the ledger are never written. Emojis appear only in chat; inbox rows use plain stored values only.

## Troubleshooting

- **No Google Sheets MCP, or a placeholder inbox ID:** stop and say which.
- **"Risk" or "RAID log" with no Heads Up, key or ledger named:** ask "Do you mean the risks in Heads Up, or a standalone RAID log?" before reading anything.
- **A script exits 2, a draft fails validation, or a write errors:** show the error, fix and re-validate, and write nothing until the whole draft validates.
- Everything else, and the full list: [Troubleshooting](references/step_details.md#troubleshooting).

## Limitations

- Writes only to the inbox's `Drafts` tab, columns A to S; it never writes to the Heads Up ledger, and cannot delete, move or change a risk directly. Drafts expire after 14 days. <!-- accept-gate -->
- Heads Up does not check for duplicates; this skill's match is the only check.

## Related skills

- [`tpm-heads-up-read`](../tpm-heads-up-read/SKILL.md): reads and summarizes the risks in Heads Up.
- [`tpm-heads-up-onboarding`](../tpm-heads-up-onboarding/SKILL.md): gets an initiative or capability onto Heads Up, and plans moving an existing RAID log in.
- [`tpm-raid-log`](../tpm-raid-log/SKILL.md): creates and triages a standalone RAID log that is not in Heads Up.
