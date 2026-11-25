---
name: tpm-heads-up-write
description: >-
  Drafts new risks, and changes to existing risks, for Heads Up (the Initiative Risk Ledger) by writing proposals to its agent inbox spreadsheet. A person reviews and accepts each draft in Heads Up; nothing reaches the ledger until they do. Use only when the request names Heads Up, an enrolled initiative or capability ledger, or a risk ID like R-0042; if it could mean a standalone RAID log instead, ask which. Can also check what happened to drafts it wrote and withdraw them.
  Triggers: "draft Heads Up risks from these notes", "add this risk to Heads Up", "log a risk in Heads Up", "capture the risks in this doc for Heads Up", "update a Heads Up risk", "close a Heads Up risk", "what happened to my Heads Up drafts", "/tpm-heads-up-write".
  Not for: reading or summarizing Heads Up risks (use tpm-heads-up-read), enrolling an initiative or starting a ledger (use tpm-heads-up-onboarding), or a standalone RAID log outside Heads Up (use tpm-raid-log).
version: 1.1.0
updated: 2026-11-20
metadata:
  author: TPM Skills Repository
  tags: [tpm, risk, heads-up, drafts, program-management]
---

# Heads Up: draft risks

Turns notes, threads, documents and decisions into **drafts** in Heads Up's agent inbox. A draft is a proposal: a person sees it in Heads Up and accepts or rejects it. Accepting saves it at once; anything to adjust is edited on the risk afterwards. This skill never writes to the Heads Up ledger itself. Full context, failure modes, test prompts, and the changelog: [process-reference.md](process-reference.md).

## Task detection

Run this skill when the user wants risks added or changed in Heads Up: logging a risk, updating or closing one, raising one to L1, or handing over notes, a thread, a doc or a decision and wanting the risks captured for an initiative or capability. Also run it to check what happened to drafts it wrote earlier, to fix a draft, or to withdraw one.

Do not run it, and say which skill to use instead, when the request is to:

- read, count or summarize Heads Up risks: use `tpm-heads-up-read`;
- enroll an initiative, start a capability ledger, or plan moving a whole RAID log in: use `tpm-heads-up-onboarding`;
- build or triage a RAID log that is not in Heads Up: use `tpm-raid-log`;
- delete or move a risk: an agent cannot. Tell the user to hover the risk in Heads Up and open the ⋮ menu at the right end of its row: **Move to…** moves it to another ledger on the initiative, **Delete** deletes it (for the person who logged it and the capability's or initiative's assignee);
- send a risk to its Jira ticket ("sync to Jira", "raise to Jira", "push to Jira"): a person does it in the app with **Jira Sync ▾ → Send risks**. This is not **Raise to L1**, which this skill can draft.

If the request says "risk" or "RAID log" but never names Heads Up, an initiative key or a ledger, ask one question before reading anything: "Do you mean the risks in Heads Up, or a standalone RAID log?" Continue only if they say Heads Up.

## Prerequisites

The Google Sheets MCP must be connected. Tools used: `get_spreadsheet`, `get_values`, `append_values`, `update_values` (Claude Code: `mcp__google-sheets__get_values` and so on; Cursor: the same names on the Google Sheets MCP server; Claude chat: the Google Sheets connector's tools for the same four operations). If they are not available, stop and tell the user to enable the Google Sheets MCP or connector.

The spreadsheet IDs and the app URL are in [references/heads_up_config.md](references/heads_up_config.md). If `INBOX_SPREADSHEET_ID` is a placeholder (`PASTE_…`), stop and tell the user the inbox is not set up yet: whoever runs Heads Up has to create it and share the ID.

## Write gate

This skill writes to one place: the `Drafts` tab of the Heads Up agent inbox, a Google Sheets spreadsheet in Google Drive. It never writes to the Heads Up ledger, which is view-only.

- **New drafts:** show a plan in plain language, laid out as in [Plan](references/chat_display.md#plan-and-report-lines). Lead with a one-line recommendation and a clear "say go" to proceed; avoid internal jargon such as "batch one proposed". Then a short table (new or change, target, title, what changes, and where it came from; no draft ID), never the full 19 columns. Add the chat emojis from [references/chat_display.md](references/chat_display.md) to the title and "what changes" cells; the inbox rows themselves stay plain text. When ratings were mapped from another scale, show the mapping table and the resulting priorities (see [Translating other scales](references/writing_risks.md#translating-other-scales)). List risks about a named person and items missing a cause under their own heading (step 6). Show the full list with every rating only if the user asks. Wait for the user's explicit yes before any `append_values` or `update_values` call that adds a draft or changes what one says. "Go" approves the main table, including items written with a blank owner or date. It does not approve anything under **Check before drafting**: each of those needs its own answer, and with a bare "go" they are left out and the report says so. Do not write on an assumed yes. If the user changes something, show the plan again. Keep questions short and answerable in plain text.
- **Withdrawing a draft:** the user asking to withdraw is the confirmation. Say which draft you are withdrawing, then set it.
- **Fixing a draft:** a fix that only corrects a format problem named in the row's `feedback` (a wrong allowed value, a malformed link) is covered by the yes already given; say what you changed. Any fix that changes what the draft says needs a new yes.
- **Batching:** offer batches by ledger only when the drafts go to several ledgers. For one ledger, offer "write all N now". Either way, say that drafts expire after 14 days, and that the ledger's or initiative's assignee gets **Bulk accept** once 3 or more are waiting.
- **Nothing reaches the ledger until a person accepts the draft in Heads Up.** Say so in the plan. <!-- accept-gate -->

## Instructions

1. **Know who the drafts are from.** `proposed_by` is the work email of the person you are working for, not yours. If you do not know it from the conversation, ask once and reuse it. Never repeat the email back in a report; refer to the person by name.
2. **Check the inbox and map what you may write.** Read `Drafts!A1:W1`: A to S must match the 19 headers in [references/draft_columns.md](references/draft_columns.md) exactly, in order, and T to W must be the four app columns. Then call `get_spreadsheet` on the inbox with the field mask `sheets.properties.title`, `sheets.protectedRanges.range`, `sheets.protectedRanges.description`, and check the `Drafts` sheet's protected ranges as in [Protected cells](references/draft_columns.md#protected-cells). If the headers differ, or a protected range overlaps rows 2 and below of columns A to S, stop and say the inbox looks changed; ask the user to tell the owner of Heads Up. The response can list editors' email addresses; never repeat them. If the host's connector does not return protected ranges, treat the two documented ranges (row 1, and columns T to W) as the protected ranges and go on.
3. **Find where each risk belongs.** Read the Ledgers tab of the Heads Up spreadsheet (`ledger_key`, `ledger_type`, `name`, `assignee_name`, `l1_key`, `link_state`). Match the user's key or name against `ledger_key` and `name`; skip ledgers whose `link_state` is `Archived`. A risk about the whole initiative goes on the L1's own key; a risk for a capability goes on that capability's key. When the source does not say which ledger, default to the initiative's own key and tell the user a person can move it later with the ⋮ menu's **Move to…**. A capability for every item is not required. If there is no such ledger, or it is archived, stop and do not guess another ledger: say it has no ledger on Heads Up, and hand over to `tpm-heads-up-onboarding`, which reads the Jira cache to say why (initiative not enrolled, a capability that needs **Refresh L2 links**, Done in Jira, or archived) and what to do. **If the user names only a risk ID** (for example "update R-0042"), there is no ledger to find yet: read the Risks tab (step 4), find the row with that `risk_id`, and use its `tracker_key` as the ledger. If the ID is not there, the risk has `deleted_on` set, or its ledger is archived, say so and stop; Heads Up would refuse the draft.
4. **Read what is already there, then decide: new or change.** Read the whole Risks tab by sheet name (`Risks`), not a fixed range, and compare the rows you got with the row count from `get_spreadsheet`; read in blocks of 1,000 rows if it is large, and say so if you could not read it all, since a missed risk means a duplicate draft. Find columns by header name; skip rows with `deleted_on` set; treat missing trailing cells as blank. For each thing in the source:
   - Already a risk (same cause and effect, even if worded differently) and the source adds news: draft a **change** to that risk.
   - Already a risk and the source adds nothing: do not draft it; tell the user it is already `R-0042`, with its link.
   - New: draft a new risk.

   Heads Up does not check for duplicates. You are the only duplicate check, so say which risks you matched.

5. **Check the pending drafts, anyone's.** Read `Drafts!A:W` once (you also use it to pick a unique `draft_id`). The inbox is shared company-wide, so look at every pending draft on the ledger, not only yours (pending means `resolved_on` is blank, because Heads Up sets it when a draft is accepted or rejected; `withdrawn` is not `TRUE`; and `proposed_at` is within 14 days). A draft's `target` is a ledger key for a new risk but a Risk ID for a change, so map each `R-` target to its ledger with the `tracker_key` from your Risks read. Do not draft something already pending. If it is someone else's, say so, naming them from `proposed_by` with the rule in [People](#people), and leave it. If one of yours is pending and the source adds to it, include the fix to that row in the plan (step 7); do not change the row before the user says yes.
6. **Build the rows** with [references/draft_columns.md](references/draft_columns.md) (columns, allowed values, blank-means-no-change) and [references/writing_risks.md](references/writing_risks.md) (how to write a risk, classify it, translate the source's ratings, and look up owners). Draft only what the source says, or a mapping or default the user confirmed; otherwise leave the field blank. Then:
   - **Trace it.** When the source is a document, thread or notes with a link, put it in `links` as `display text | https://…`; `links` lives on the risk. Use `reason` (draft row only, at most 300 characters) for where the item came from and who said it. Note each item's source reference for the plan.
   - **Flag sensitive items.** A risk about a named person (leaving, performance, availability) goes in the plan under **Check before drafting** with an explicit "keep this?" question. Draft it only after the user says yes to that item by name; a "go" for the whole plan does not cover it.
   - **Flag a missing cause.** An item whose source gives no cause cannot be written as a risk statement, so it goes under the same heading, asking for the cause, or whether to draft it as written or leave it out.
   - **Leave other gaps blank.** An item with no owner or date stays in the main table with that field blank; the plan says which fields are blank, in one line. Never invent the missing part.
7. **Show the plan and wait for the yes** (see Write gate). The plan covers new rows and any change to a pending row of yours. Then write all new rows in one `append_values` call to the bounded range `Drafts!A:S` on the inbox. Each row is exactly 19 text values, in header order. Never pad a row to the sheet's width, not even with empty strings: columns T to W are protected, and a value there makes the write fail for anyone but the app's owner. Before sending, check that every row has length 19. Apply any approved fix with `update_values`, one row at a time, to cells you located by header name in step 2; before each call, check its range is in row 2 or below, in a column whose header is one of the 19, and outside every protected range. Never start a cell with `=` or `+`: Sheets turns it into a formula, even in a text-formatted cell. Rephrase it (for example "Plus one engineer" instead of "+1 engineer"). Text starting `- `, `1. ` or a digit is safe.
   - **If any append or update reports an error,** never retry it blindly: a retry needs fresh `draft_id` values, so a blind retry duplicates drafts. Read `Drafts!A:W` back, find your rows by `draft_id`, and report exactly which landed. If every row landed, report the write as a success, with a one-line note about the error. Follow [If a write reports an error](references/after_writing.md#if-a-write-reports-an-error).
8. **Report** (below). On the user's next message in this conversation, read your rows back once by `draft_id`, without saying so, and mention a row only if its `feedback` lists a problem (see [Check the result](references/after_writing.md#check-the-result)). Fixing and withdrawing are in [references/after_writing.md](references/after_writing.md).

## Rules

- Write only to the inbox's `Drafts` tab, columns A to S. Never write to columns T to W, row 1 or any other tab; Heads Up owns and protects them.
- Never write to the Heads Up ledger. Read it, never write it.
- Do not delete rows or clear cells in the inbox. Withdraw a draft instead.
- Change only rows whose `proposed_by` is the user's email. Never fix or withdraw someone else's draft; Heads Up cannot tell who changed a cell.
- You cannot delete, move, close or change a risk directly. Everything is a draft for a person to accept. <!-- accept-gate -->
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
- That nothing is in the ledger until someone accepts it. <!-- accept-gate -->
- **Next action**, all five:
  - a direct link to each ledger you drafted to (`?l2=` for a capability, `?l1=` for an initiative; see [Links](references/heads_up_config.md#links)), because opening it is what loads the drafts; Heads Up is a standalone app today, not part of the initiative dashboard;
  - how drafts are accepted: **Accept** per draft, or **Bulk accept** for the ledger's or initiative's assignee when 3 or more are waiting;
  - that drafts expire after 14 days;
  - that the user can accept their own drafts one at a time, and, when they are not the assignee, who else sees them and has Bulk accept (name from `assignee_name`);
  - one suggestion: retire or redirect wherever the user tracked these risks before, so there is one source of truth.
- One short line with the count: "Open the link and give it a minute; you should see N drafts. If any are missing, tell me and I'll check them for errors."

Do not mention the `feedback` column after a successful write. Do not list the rows' full text unless asked.

## Quality rules

- Nothing is written to the inbox before the user's explicit yes, except a withdrawal the user asked for. Nothing reaches the ledger until a person accepts it. <!-- accept-gate -->
- Every row has exactly 19 text values in header order (checked before sending, never padded to the sheet width), appended to `Drafts!A:S`, with a unique `draft_id` and only allowed values for choice columns. No cell starts with `=` or `+`.
- Before the first write, the headers in A1:W1 and the protected ranges were checked; every `update_values` range is in row 2 or below, in one of the 19 named columns, and outside every protected range.
- After a write error, the rows are read back by `draft_id` and the report names exactly which landed; nothing is retried blindly.
- Nothing already pending on the ledger is drafted again, whoever drafted it; a pending change is matched to its ledger through its risk's `tracker_key`.
- A new risk has title, description, impact and source; a change has at least one field filled.
- Each new row was checked against the ledger's existing risks, and the report names every match.
- Nothing is invented: owners, dates, severity, likelihood and numbers appear only if the source gave them, or as a mapping or default the user confirmed in the plan. Nothing is guessed silently.
- A risk about a named person, or an item missing a cause, is listed under **Check before drafting** and drafted only after the user answers for that item. An item missing only an owner or date is drafted on "go" with the field blank, and the plan says so.
- Every draft built from a document or thread carries a source link in `links` when one is available.
- The final report has all five next-action items, including a direct link to each ledger drafted to, and a successful write does not mention `feedback` or a wait time.
- Columns T to W, row 1, other tabs and the ledger are never written.
- No email address appears in the report.
- Emojis appear only in chat per [references/chat_display.md](references/chat_display.md); inbox rows use plain stored values only.
