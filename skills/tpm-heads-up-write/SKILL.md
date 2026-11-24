---
name: tpm-heads-up-write
description: >-
  Triggers: "draft Heads Up risks from these notes", "add this risk to Heads Up", "log a risk in
  Heads Up", "capture the risks in this doc for Heads Up", "update a Heads Up risk", "close a
  Heads Up risk", "what happened to the Heads Up drafts", "/tpm-heads-up-write". Drafts new
  risks, and changes to existing risks, for Heads Up (the Initiative Risk Ledger) by writing
  proposals to its agent inbox spreadsheet. A person reviews and accepts each draft in Heads Up;
  nothing reaches the ledger until they do. Use only when the request names Heads Up, an
  enrolled initiative or capability ledger, or a risk ID like R-0042; if it could mean a
  standalone RAID log instead, ask which. Can also check what happened to drafts it wrote and
  withdraw them. Not for: reading or summarizing Heads Up risks (use tpm-heads-up-read),
  enrolling an initiative or starting a ledger (use tpm-heads-up-onboarding), or a standalone
  RAID log outside Heads Up (use tpm-raid-log).
version: 1.0.2
updated: 2026-11-24
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm, risk, heads-up, drafts, program-management]
  version: "1.0.2"
  updated: "2026-11-24"
---

# Heads Up: draft risks

Full context, failure modes, test prompts, and the changelog: [process-reference.md](references/process-reference.md).

## Purpose

- Turn notes, threads, documents and decisions into **drafts** in Heads Up's agent inbox.
- A draft is a proposal: a person sees it in Heads Up and accepts or rejects it. Accepting saves it at once; anything to adjust is edited on the risk afterwards.

## Task detection

Run this skill when the user wants risks added or changed in Heads Up: logging a risk, updating or closing one, raising one to L1, or handing over notes, a thread, a doc or a decision and wanting the risks captured for an initiative or capability. Also run it to check what happened to drafts it wrote earlier, to fix a draft, or to withdraw one.

Do not run it, and say which skill to use instead, when the request is to:

- read, count or summarize Heads Up risks: use `tpm-heads-up-read`;
- enroll an initiative, start a capability ledger, or plan moving a whole RAID log in: use `tpm-heads-up-onboarding`;
- build or triage a RAID log that is not in Heads Up: use `tpm-raid-log`;
- delete or move a risk: an agent cannot; tell the user to do it in Heads Up.

## Prerequisites

- The Google Sheets MCP is connected. Tools used: `get_spreadsheet`, `get_values`, `append_values`, `update_values` (Claude Code: `mcp__google-sheets__get_values` and so on; Cursor: the same names on the Google Sheets MCP server).
- The spreadsheet IDs and the app URL are in [references/heads_up_config.md](references/heads_up_config.md), and `INBOX_SPREADSHEET_ID` is a real ID, not a placeholder (`PASTE_…`).
- The work email of the person the drafts are from, and the source (notes, thread, doc or decision) to draft from.

## Write gate

This skill writes to one place: the `Drafts` tab of the Heads Up agent inbox, a Google Sheets spreadsheet in Google Drive. It never writes to the Heads Up ledger, which is view-only.

- **New drafts:** show the planned drafts as a short table (new or change, target, title, and what changes; no draft ID), never the full 19 columns. Add the chat emojis from [references/chat_display.md](references/chat_display.md) to the title and "what changes" cells; the inbox rows themselves stay plain text. Wait for the user's explicit yes before any `append_values` or `update_values` call that adds a draft or changes what one says. Do not write on an assumed yes. If the user changes something, show the table again.
- **Withdrawing a draft:** the user asking to withdraw is the confirmation. Say which draft you are withdrawing, then set it.
- **Fixing a draft:** a fix that only corrects a format problem named in the row's `feedback` (a wrong allowed value, a malformed link) is covered by the yes already given; say what you changed. Any fix that changes what the draft says needs a new yes.
- **Large batches:** with more than 10 drafts, say the count, and that the ledger's owner accepts them one at a time or, with 3 or more waiting, together with Bulk accept, and that each expires after 14 days. Offer to write them in batches by capability.

## Instructions

1. **Know who the drafts are from.** `proposed_by` is the work email of the person you are working for, not yours. If you do not know it from the conversation, ask once and reuse it. Never repeat the email back in a report; refer to the person by name.
2. **Check the inbox is the one you expect.** Read `Drafts!A1:S1`. It must match the headers in [references/draft_columns.md](references/draft_columns.md) exactly, in order. If not, stop and say the inbox looks changed; ask the user to tell the owner of Heads Up.
3. **Find where each risk belongs.** Read the Ledgers tab of the Heads Up spreadsheet (`ledger_key`, `ledger_type`, `name`, `assignee_name`, `l1_key`, `link_state`). Match the user's key or name against `ledger_key` and `name`; skip ledgers whose `link_state` is `Archived`. A risk about the whole initiative goes on the L1's own key; a risk for a capability goes on that capability's key. If there is no such ledger, or it is archived, stop and do not guess another ledger: say it has no ledger on Heads Up, and hand over to `tpm-heads-up-onboarding`, which reads the Jira cache to say why (initiative not enrolled, a capability that needs **Refresh L2 links**, Done in Jira, or archived) and what to do. **If the user names only a risk ID** (for example "update R-0042"), there is no ledger to find yet: read the Risks tab (step 4), find the row with that `risk_id`, and use its `tracker_key` as the ledger. If the ID is not there, the risk has `deleted_on` set, or its ledger is archived, say so and stop; Heads Up would refuse the draft.
4. **Read what is already there, then decide: new or change.** Read the whole Risks tab by sheet name (`Risks`), not a fixed range, and compare the rows you got with the row count from `get_spreadsheet`; read in blocks of 1,000 rows if it is large, and say so if you could not read it all, since a missed risk means a duplicate draft. Find columns by header name; skip rows with `deleted_on` set; treat missing trailing cells as blank. For each thing in the source:
   - Already a risk (same cause and effect, even if worded differently) and the source adds news: draft a **change** to that risk.
   - Already a risk and the source adds nothing: do not draft it; tell the user it is already `R-0042`, with its link.
   - New: draft a new risk.

   Heads Up does not check for duplicates. You are the only duplicate check, so say which risks you matched.

5. **Check the pending drafts, anyone's.** Read `Drafts!A:W` once (you also use it to pick a unique `draft_id`). The inbox is shared company-wide, so look at every pending draft on the ledger, not only yours (pending means `resolved_on` is blank, because Heads Up sets it when a draft is accepted or rejected; `withdrawn` is not `TRUE`; and `proposed_at` is within 14 days). A draft's `target` is a ledger key for a new risk but a Risk ID for a change, so map each `R-` target to its ledger with the `tracker_key` from your Risks read. Do not draft something already pending. If it is someone else's, say so, naming them from `proposed_by` with the rule in [People](#people), and leave it. If one of yours is pending and the source adds to it, include the fix to that row in the plan (step 7); do not change the row before the user says yes.
6. **Build the rows** with [references/draft_columns.md](references/draft_columns.md) (columns, allowed values, blank-means-no-change) and [references/writing_risks.md](references/writing_risks.md) (how to write a risk, classify it, and look up owners). Draft only what the source says; if it does not say it, leave the field blank.
7. **Show the plan and wait for the yes** (see Write gate). The plan covers new rows and any change to a pending row of yours. Then write all new rows in one `append_values` call to `Drafts!A1` on the inbox: exactly 19 text values per row, in header order, and apply any approved fix with `update_values`. Never start a cell with `=` or `+`: Sheets turns it into a formula, even in a text-formatted cell. Rephrase it (for example "Plus one engineer" instead of "+1 engineer"). Text starting `- `, `1. ` or a digit is safe.
8. **Report**, then offer to check the result in about 5 minutes, when Heads Up has checked the new rows. See [references/after_writing.md](references/after_writing.md) for the feedback check, fixing and withdrawing.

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

- What you drafted, grouped under the ledger ("On TPMO-9002"), no table and **no draft ID** (it means nothing to the reader). Each draft is a first line plus bullets, matching the read skill's format (see [references/chat_display.md](references/chat_display.md#drafts-in-the-report)): a **new risk** is `New · Title` (no link, since it has no risk ID yet) with bullets: an unlabeled line of priority, flags, impact and source, then Owner, Description, Next step; a **change** is `R-0042` as a link to its app page, then `· Title · Change` with one **Changes** bullet listing only what changes. Show what went into a priority, as `🟠 Medium (Major × Possible)`, because Accept saves at once with no form.
- What you did not draft and why: already a risk (link it), not a risk, could not find the ledger.
- Anything you left blank or guessed: an owner you could not match, an Impact or Source that could go either way (say which and why).
- Where to see them: the drafts show in Heads Up for the person they are from and the ledger's owner. Link the ledger (see [Links](references/heads_up_config.md#links)). A draft with a problem is not shown, so say you will check its feedback.
- That nothing is in the ledger until someone accepts it.

Do not list the rows' full text unless asked.

## Examples

**Example 1: Draft from notes**

- Request: "Draft Heads Up risks from these meeting notes for TPMO-9002."
- Result: Shows a short table of planned drafts (new or change, target, title, what changes), waits for an explicit yes, then writes them to the agent inbox. Reports each draft, what was left blank, and that nothing is in the ledger until a person accepts it.

**Example 2: Withdraw a draft**

- Request: "Withdraw the draft about the vendor delay."
- Result: Names the draft, sets it to withdrawn, and says so. The request is the confirmation.

## Quality rules

- Nothing is written to the inbox before the user's explicit yes, except a withdrawal the user asked for.
- Every row has exactly 19 text values in header order, a unique `draft_id`, and only allowed values for choice columns. No cell starts with `=` or `+`.
- Nothing already pending on the ledger is drafted again, whoever drafted it; a pending change is matched to its ledger through its risk's `tracker_key`.
- A new risk has title, description, impact and source; a change has at least one field filled.
- Each new row was checked against the ledger's existing risks, and the report names every match.
- Nothing is invented: owners, dates, severity and numbers appear only if the source gave them.
- Columns T to W, row 1, other tabs and the ledger are never written.
- No email address appears in the report.
- Emojis appear only in chat per [references/chat_display.md](references/chat_display.md); inbox rows use plain stored values only.

## Troubleshooting

- **The Google Sheets MCP tools are not available:** stop and tell the user to enable the Google Sheets MCP.
- **`INBOX_SPREADSHEET_ID` is a placeholder:** stop and tell the user the inbox is not set up yet: whoever runs Heads Up has to create it and share the ID.
- **The request says "risk" or "RAID log" but never names Heads Up, an initiative key or a ledger:** ask one question before reading anything: "Do you mean the risks in Heads Up, or a standalone RAID log?" Continue only if they say Heads Up.
- **`Drafts!A1:S1` does not match [references/draft_columns.md](references/draft_columns.md):** stop and say the inbox looks changed; ask the user to tell the owner of Heads Up.
- **No ledger exists for the key, or it is archived:** do not guess another ledger; hand over to `tpm-heads-up-onboarding` (Instructions step 3).
- **A draft shows a problem in its `feedback`:** see [references/after_writing.md](references/after_writing.md) for the feedback check, fixing and withdrawing.

## Limitations

- Writes only to the `Drafts` tab of the agent inbox, columns A to S; it never writes to the Heads Up ledger, which is view-only.
- It cannot delete, move, close or change a risk directly; everything is a draft for a person to accept, and a draft expires after 14 days.
- Heads Up does not check for duplicates, so the match against existing risks and pending drafts is the only check.
- Reading and summarizing risks belongs to `tpm-heads-up-read`, enrollment and moving a whole RAID log to `tpm-heads-up-onboarding`, and a standalone RAID log to `tpm-raid-log`.

## Related skills

- [`tpm-heads-up-read`](../tpm-heads-up-read/SKILL.md): reads and summarizes the risks in Heads Up.
- [`tpm-heads-up-onboarding`](../tpm-heads-up-onboarding/SKILL.md): gets an initiative or capability onto Heads Up, and plans moving an existing RAID log in.
- [`tpm-raid-log`](../tpm-raid-log/SKILL.md): creates and triages a standalone RAID log that is not in Heads Up.
