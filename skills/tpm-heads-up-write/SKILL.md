---
name: tpm-heads-up-write
description: >-
  Triggers: "add this risk to Heads Up", "/tpm-heads-up-write". Drafts Heads Up risks for review.
  Not for: reading risks (tpm-heads-up-read).
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm, risk, heads-up, drafts, program-management]
  version: "1.1.1"
  updated: "2026-11-25"
---

# Heads Up: draft risks

Full context, failure modes, test prompts, and the changelog: [process-reference.md](references/process-reference.md).

## Purpose

- Turn notes, threads, documents and decisions into **drafts** in Heads Up's agent inbox.
- A draft is a proposal: a person sees it in Heads Up and accepts or rejects it. Accepting saves it at once; anything to adjust is edited on the risk afterwards.
- Drafts new risks, and changes to existing risks, for Heads Up (the Initiative Risk Ledger) by writing proposals to its agent inbox spreadsheet. A person reviews and accepts each draft in Heads Up; nothing reaches the ledger until they do. Can also check what happened to drafts it wrote and withdraw them.

## Task detection

Run this skill when the user wants risks added or changed in Heads Up: logging a risk, updating or closing one, raising one to L1, or handing over notes, a thread, a doc or a decision and wanting the risks captured for an initiative or capability. Also run it to check what happened to drafts it wrote earlier, to fix a draft, or to withdraw one.

Do not run it, and say which skill to use instead, when the request is to:

- read, count or summarize Heads Up risks: use `tpm-heads-up-read`;
- enroll an initiative, start a capability ledger, or plan moving a whole RAID log in: use `tpm-heads-up-onboarding`;
- build or triage a RAID log that is not in Heads Up: use `tpm-raid-log`;
- delete or move a risk: an agent cannot. Tell the user to open the ⋮ menu at the end of the risk's row in Heads Up: **Move to…** or **Delete** (the person who logged it, and the ledger's or initiative's assignee, can delete);
- send a risk to its Jira ticket ("sync to Jira", "raise to Jira", "push to Jira"): a person does it in the app with **Jira Sync ▾ → Send risks**. This is not **Raise to L1**, which this skill can draft.

It also answers requests such as "draft Heads Up risks from these notes", "log a risk in Heads Up", "capture the risks in this doc for Heads Up", "update a Heads Up risk", "close a Heads Up risk", "what happened to the Heads Up drafts".

## Prerequisites

- The Google Sheets MCP is connected. Tools used: `get_spreadsheet`, `get_values`, `append_values`, `update_values` (Claude Code: `mcp__google-sheets__get_values` and so on; Cursor: the same names on the Google Sheets MCP server; Claude chat: the Google Sheets connector's tools for the same four operations).
- The spreadsheet IDs and the app URL are in [references/heads_up_config.md](references/heads_up_config.md), and `INBOX_SPREADSHEET_ID` is a real ID, not a placeholder (`PASTE_…`).
- The work email of the person the drafts are from, and the source (notes, thread, doc or decision) to draft from.

## Write gate

This skill writes to one place: the `Drafts` tab of the Heads Up agent inbox, a Google Sheets spreadsheet in Google Drive. It never writes to the Heads Up ledger, which is view-only.

- **New drafts:** show a plan in plain language: a one-line recommendation with a clear "say go", then a short table (new or change, target, title, what changes, where it came from; no draft ID, never the 19 columns), laid out as in [Plan](references/chat_display.md#plan-and-report-lines). Put risks about a named person and items missing a cause under **Check before drafting**. Wait for the user's explicit yes before any `append_values` or `update_values` call that adds a draft or changes what one says. "Go" approves the main table, including items written with a blank owner or date; each **Check before drafting** item needs its own answer, and with a bare "go" it is left out and the report says so. Do not write on an assumed yes. If the user changes something, show the plan again. Details: [Plan details](references/step_details.md#plan-details).
- **Withdrawing a draft:** the user asking to withdraw is the confirmation. Say which draft you are withdrawing, then set it.
- **Fixing a draft:** a fix that only corrects a format problem named in `feedback` is covered by the yes already given; say what you changed. Any fix that changes what the draft says needs a new yes.
- **Batching:** offer batches by ledger only when the drafts go to several ledgers; for one ledger, offer "write all N now". Say that drafts expire after 14 days and that the assignee gets **Bulk accept** once 3 or more are waiting.
- **Nothing reaches the ledger until a person accepts the draft in Heads Up.** Say so in the plan. <!-- accept-gate -->

## Instructions

1. **Know who the drafts are from.** `proposed_by` is the work email of the person you are working for, not yours. If you do not know it, ask once and reuse it. Never repeat the email in a report; use the person's name.
2. **Check the inbox.** Read `Drafts!A1:W1`: A to S must match the 19 headers in [references/draft_columns.md](references/draft_columns.md) in order, and T to W must be the four app columns. Check the `Drafts` protected ranges. If the headers differ or a protected range overlaps rows 2 and below of A to S, stop and ask the user to tell the owner of Heads Up. Never repeat editors' emails. [Step 2](references/step_details.md#step-2-check-the-inbox-and-map-what-you-may-write).
3. **Find the ledger for each risk.** Read the Ledgers tab; match the user's key or name; skip `Archived`. Initiative-wide risks go on the L1's key, a capability's on its own; default to the initiative's key when unclear. No ledger, or archived: stop and hand over to `tpm-heads-up-onboarding`. For a bare risk ID, use its row's `tracker_key`. [Step 3](references/step_details.md#step-3-find-where-each-risk-belongs).
4. **Decide new or change.** Read the whole `Risks` tab (blocks of 1,000 rows if large; say if you could not read it all) and skip rows with `deleted_on` set. Already a risk with news: draft a **change**. Already a risk with nothing new: name its `R-` ID with a link. Otherwise a new risk. Heads Up does not check for duplicates, so say which risks you matched. [Step 4](references/step_details.md#step-4-read-what-is-already-there-then-decide-new-or-change).
5. **Check pending drafts, anyone's.** Read `Drafts!A:W` once. Pending: `resolved_on` blank, `withdrawn` not `TRUE`, `proposed_at` within 14 days; map each `R-` target through `tracker_key`. Do not draft what is pending; name another person's draft owner as in [People](#people) and leave it. Put a fix to your own pending draft in the plan. [Step 5](references/step_details.md#step-5-check-the-pending-drafts-anyones).
6. **Build the rows** with [references/draft_columns.md](references/draft_columns.md) and [references/writing_risks.md](references/writing_risks.md). Draft only what the source says or the user confirmed; leave other fields blank; never invent. Put the source link in `links` and the origin in `reason` (at most 300 characters). A risk about a named person, or an item with no cause, goes under **Check before drafting**. [Step 6](references/step_details.md#step-6-build-the-rows).
7. **Show the plan and wait for the yes** (see Write gate). Then write all new rows in one `append_values` call to `Drafts!A:S`, each row exactly 19 text values, never padded; apply approved fixes with `update_values` to allowed cells only; never start a cell with `=` or `+`. After any write error, read `Drafts!A:W` back by `draft_id` and report what landed; never retry blindly. [Step 7](references/step_details.md#step-7-show-the-plan-wait-for-the-yes-then-write).
8. **Report** (below). On the user's next message, read your rows back once by `draft_id`, silently, and mention a row only if its `feedback` lists a problem. Fixing and withdrawing: [references/after_writing.md](references/after_writing.md). [Step 8](references/step_details.md#step-8-report-and-read-back).

## Rules

- Write only to the inbox's `Drafts` tab, columns A to S. Never write to columns T to W, row 1 or any other tab; Heads Up owns and protects them.
- Do not delete rows or clear cells in the inbox. Withdraw a draft instead.
- Change only rows whose `proposed_by` is the user's email. Never fix or withdraw someone else's draft; Heads Up cannot tell who changed a cell.
- Do not read tokens or credentials, and do not call Google's REST API directly.
- Propose `raised_to_l1` or `materialized` only when the source says so, and say in `reason` who said it.
- Keep replies short and factual.

## People

Never show an email address in chat. Show a ledger's assignee by `assignee_name` from Ledgers. The same rule is in `tpm-heads-up-read`.

<!-- shared-block:heads-up-names-from-email -->

Show a person known only by an email (in `owners` or `proposed_by`) as the part before the `@`, split on `.` or `_` only, each word capitalized, a hyphen kept inside a word, and trailing digits dropped: `jordan.avery@example.com` becomes "Jordan Avery", `kaylen.williams-henry@example.com` becomes "Kaylen Williams-Henry", and `jdoe2@example.com` becomes "Jdoe". Do it silently, never show the email, and do not look the name up in any other spreadsheet just to display it.

<!-- /shared-block:heads-up-names-from-email -->

## Report

Tell the user, in a few lines. Use [references/chat_display.md](references/chat_display.md) here only; never in sheet cells.

- What you drafted, grouped under the ledger ("On TPMO-9002"), no table and **no draft ID**, in the format at [references/chat_display.md](references/chat_display.md#drafts-in-the-report). Show what went into a priority, as `🟠 Medium (Major × Possible)`.
- What you did not draft and why, and anything you left blank or guessed.
- That nothing is in the ledger until someone accepts it. <!-- accept-gate -->
- **Next action**, all five: a direct link to each ledger drafted to; how drafts are accepted (**Accept** per draft, **Bulk accept** for the assignee when 3 or more are waiting); that drafts expire after 14 days; that the user can accept their own drafts one at a time and who else sees them; one suggestion to retire the old risk list.
- One short line with the count, asking the user to open the link and report any missing drafts.

Do not mention the `feedback` column after a successful write. Details: [Report details](references/step_details.md#report-details).

## Examples

**Example 1: Draft from notes**

- Request: "Draft Heads Up risks from these meeting notes for TPMO-9002."
- Result: Shows a short table of planned drafts (new or change, target, title, what changes), waits for an explicit yes, then writes them to the agent inbox. Reports each draft, what was left blank, and that nothing is in the ledger until a person accepts it.

**Example 2: Withdraw a draft**

- Request: "Withdraw the draft about the vendor delay."
- Result: Names the draft, sets it to withdrawn, and says so. The request is the confirmation.

## Quality rules

- Nothing is written to the inbox before the user's explicit yes, except a withdrawal the user asked for. Nothing reaches the ledger until a person accepts it. <!-- accept-gate -->
- Every row has exactly 19 text values in header order (checked before sending, never padded to the sheet width), appended to `Drafts!A:S`, with a unique `draft_id` and only allowed values for choice columns. No cell starts with `=` or `+`.
- Before the first write, the headers in A1:W1 and the protected ranges were checked; every `update_values` range is allowed (step 7).
- After a write error, the rows are read back by `draft_id`; nothing is retried blindly.
- Nothing already pending on the ledger is drafted again, whoever drafted it; a pending change is matched to its ledger through its risk's `tracker_key`.
- A new risk has title, description, impact and source; a change has at least one field filled.
- Nothing is invented: owners, dates, severity, likelihood and numbers come from the source or from a mapping or default the user confirmed in the plan.
- A risk about a named person, or an item missing a cause, is drafted only after the user answers for that item; a missing owner or date is left blank and the plan says so.
- Every draft built from a document or thread carries a source link in `links` when one is available.
- The final report has all five next-action items, and a successful write does not mention `feedback` or a wait time.
- Columns T to W, row 1, other tabs and the ledger are never written.
- No email address appears in the report.
- Emojis appear only in chat per [references/chat_display.md](references/chat_display.md); inbox rows use plain stored values only.

## Troubleshooting

- **The Google Sheets MCP tools are not available:** stop and tell the user to enable the Google Sheets MCP.
- **`INBOX_SPREADSHEET_ID` is a placeholder:** stop and tell the user the inbox is not set up yet: whoever runs Heads Up has to create it and share the ID.
- **The request says "risk" or "RAID log" but never names Heads Up, an initiative key or a ledger:** ask one question before reading anything: "Do you mean the risks in Heads Up, or a standalone RAID log?" Continue only if they say Heads Up.
- **`Drafts!A1:S1` does not match [references/draft_columns.md](references/draft_columns.md):** stop and say the inbox looks changed; ask the user to tell the owner of Heads Up.
- **No ledger exists for the key, or it is archived:** do not guess another ledger; hand over to `tpm-heads-up-onboarding` (Instructions step 3).
- **A draft shows a problem in its `feedback`:** see [references/after_writing.md](references/after_writing.md).
- **A draft fails validation or the write errors:** show the failing field and error, fix and re-validate, and write nothing until the whole draft validates.

## Limitations

- Writes only to the `Drafts` tab of the agent inbox, columns A to S; it never writes to the Heads Up ledger, which is view-only.
- It cannot delete, move, close or change a risk directly; everything is a draft for a person to accept, and a draft expires after 14 days. <!-- accept-gate -->
- Heads Up does not check for duplicates, so the match against existing risks and pending drafts is the only check.
- Reading and summarizing risks belongs to `tpm-heads-up-read`, enrollment and moving a whole RAID log to `tpm-heads-up-onboarding`, and a standalone RAID log to `tpm-raid-log`.

## Related skills

- [`tpm-heads-up-read`](../tpm-heads-up-read/SKILL.md): reads and summarizes the risks in Heads Up.
- [`tpm-heads-up-onboarding`](../tpm-heads-up-onboarding/SKILL.md): gets an initiative or capability onto Heads Up, and plans moving an existing RAID log in.
- [`tpm-raid-log`](../tpm-raid-log/SKILL.md): creates and triages a standalone RAID log that is not in Heads Up.
