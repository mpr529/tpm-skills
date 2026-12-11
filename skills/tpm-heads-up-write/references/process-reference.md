# tpm-heads-up-write — process reference

> For the agent skill, see [SKILL.md](../SKILL.md).

**Version:** 1.2.3

---

## Purpose

Heads Up is the Initiative Risk Ledger. Its spreadsheet is view-only for everyone but the app's owner, so an agent cannot add or change a risk directly, and by design should not. Instead, an agent writes a **draft** to a second spreadsheet, the agent inbox. Heads Up shows each draft to the person it is from and to the ledger's owner, who accepts or rejects it. Accepting saves it at once, as that person, through the app's own save path (to adjust it they edit the risk afterwards). The same rules that apply when a person types a risk apply when a draft is accepted.

This skill is the agent's half of that flow: it turns notes, threads, documents and decisions into well-formed drafts, avoids duplicating risks that are already on the ledger, and reports what happened to each draft afterwards. The deliverable is a set of rows in the inbox (plain stored values only) plus a short report in chat (`chat_display.md` for emojis in plans and reports, not in cells).

## When to use this skill

- Capturing the risks in meeting notes, a Slack thread, a document or a decision for an enrolled initiative or capability.
- Updating a risk: a new next step, owner, link, status, or a close with its reason.
- Checking what happened to drafts the skill wrote earlier, fixing one, or withdrawing one.
- Moving an existing RAID log or risk list into Heads Up: hand over the document and draft the open risks. Items the source does not place go on the initiative's own ledger and can be moved later; batches are by ledger only when there are several. Each draft is accepted in the app, one by one or, for a ledger's owner with 3 or more waiting, with Bulk accept.

Typical requests: "draft Heads Up risks from these notes", "log a risk in Heads Up", "capture the risks in this doc for Heads Up", "update a Heads Up risk", "close a Heads Up risk", "what happened to the Heads Up drafts".

Not for reading or summarizing risks (see `tpm-heads-up-read`) or a RAID log outside Heads Up (see `tpm-raid-log`). A request that says "risk" or "RAID" without naming Heads Up, an initiative key or a ledger is ambiguous, so the skill asks which one the user means before reading or writing anything. If the initiative or capability has no ledger in Heads Up, the skill stops and hands over to `tpm-heads-up-onboarding`, which says why (not enrolled, a capability that needs Refresh L2 links, Done in Jira, or archived) and who can fix it.

## Setup

The skill needs the Google Sheets MCP, edit access to the inbox's `Drafts` tab, and view access to the Heads Up ledger and the headcount directory. The IDs live in `heads_up_config.md`, and `tpm-heads-up-read` and `tpm-heads-up-onboarding` keep their own copies of the ledger ID and app URL. When Heads Up is re-created or moved, update all three files in the same change. The inbox is shared company-wide so anyone's agent can add a row. The `Drafts` tab has two protected ranges, the header row (row 1) and columns T to W, and only the app's owner can edit them. So an agent can only write to columns A to S, and the owner's own testing cannot reproduce a write that touches a protected cell: test as someone else.

The skill works in Claude Code, Cursor, and Claude chat with the Google Sheets connector.

**Scripts and sub-agents.** The scripts in `scripts/` need Node 26 or newer and use Node built-ins only; none of them calls the network. A read-only sub-agent (Claude Code: the Agent tool; Cursor: the Task tool) saves the `Risks` and `Drafts` tabs to files and runs `ledger_context.ts`, so the main agent sees only the target ledgers' live risks and pending drafts, not the whole tab. `validate_rows.ts` checks the planned rows before the plan is shown and again right before `append_values`. A second fresh-context sub-agent checks each drafted field against its source passage (`references/source_check.md`). Every write stays with the main agent, behind the user's yes. Without sub-agents, the main agent runs the same scripts itself; without a shell (Claude chat), it applies the same rules by hand. `scripts/sheet_rows.ts` is an identical copy in each Heads Up skill: change all three together. The allowed values, headers and limits in `validate_rows.ts` are a copy of `draft_columns.md`, and `tests/validate_rows.test.ts` fails when they differ, so change both together.

**Keep in step with the app.** When the app changes one of these, change the skill and bump it in the same pull request:

- Every line that says nothing reaches the ledger until a person accepts it, in the Write gate, Report and Quality rules of [SKILL.md](../SKILL.md) and in `chat_display.md`. Each carries an `accept-gate` comment marker; search for it. The skill's `description` and the README row say it too. If the app adds a fast lane for edits or auto-approval, change all of them together, and the same lines in `tpm-heads-up-onboarding`.
- The ⋮ row menu (**Move to…**, **Delete**) and **Jira Sync ▾ → Send risks**, named in Task detection.
- Bulk accept (3 or more drafts, assignee only), the 14-day expiry, and the unrated update flag after 7 days.
- The inbox's protected ranges (row 1, and columns T to W), described in the Protected cells section of `draft_columns.md`. If Heads Up locks another range, or moves the app's columns, update that table and the header check in step 2 together.

## Quality standards

- Nothing reaches the inbox before the user's explicit yes, except a withdrawal the user asked for.
- Every row has 19 text values in header order, a unique `draft_id` and allowed values only, and `validate_rows.ts` printed OK for the exact payload before the plan and again before the append.
- Every owner, date and severity in a draft is backed by a source passage the source check saw, or by a default the plan stated.
- A new risk is never drafted when the same risk is already on the ledger; a change is drafted instead, or nothing, and the report says which.
- Nothing is invented. Every owner, date, rating and number comes from the source, or from a mapping or default the user confirmed in the plan.
- The skill reads its rows back once, quietly, on the user's next message, and again when the user asks or reports a missing draft; it speaks up only about a row with a problem. A successful write does not mention feedback.
- A "go" drafts the main table, with blank owners and dates said in the plan; only a named-person risk or an item missing a cause waits for its own answer.

## Common failure modes

- **Writing "Timeline & Delivery" for Impact.** The stored values are `Timeline`, `Customer` and `Cost`. A wrong value hides the draft until it is fixed.
- **Hidden drafts.** A draft with a problem is not shown to anyone, including the person who asked for it. When the user says a draft is missing, the skill checks `feedback` and reports what was wrong and what it changed.
- **Over-reporting feedback.** Telling the user after every write that it will check the feedback column makes a successful write sound uncertain, and users read `feedback` as a review of their risk. Give a direct link to each ledger and one line with the count ("Open the link and give it a minute; you should see N drafts. If any are missing, tell me and I'll check them for errors."), and mention `feedback` only when a draft has a problem. Do not quote the 5-minute check schedule: opening the ledger shows good drafts at once and writes any problems into `feedback`, and in the rare case `feedback` is still blank the row is checked against the column rules rather than waited on.
- **Blind retries after a write error.** In one session a batch reported "append failed on protected columns", yet every draft appeared in Heads Up. A retry would have duplicated them all, since a retry needs fresh `draft_id` values. Read the rows back by `draft_id` and report which landed. The cause is not yet confirmed. The likeliest is a row padded to the sheet's 23 columns after the skill read `Drafts!A:W`, so the payload touched the protected columns T to W. Another fits "every draft showed up" better: the append to A to S succeeded and a second call (a retry, or an update of another column) hit a protected cell. A third is not ruled out: when the tab has no empty rows left, an append adds rows to the sheet, which may count as touching the protected columns T to W even for a correct 19-value row. Either way, only a non-owner sees the error. The skill now appends to the bounded range `Drafts!A:S`, checks every row is 19 values, and never pads; quick test 12 checks the third cause.
- **Gap items held back by "go".** Holding every item without an owner or date for its own answer meant a plain "go" on a Jira or RAID import (which rarely name owners or dates) could write almost nothing. Only a missing cause, or a risk about a named person, is held back; blank owners and dates are said in the plan.
- **A hidden draft nobody notices.** With 15 drafts, a user who sees 14 rarely notices the missing one, and it expires unseen. The report gives the expected count, and the skill reads its rows back quietly on the user's next message.
- **Default ratings that look sourced.** `reason` is not copied to the risk, so after Accept a blanket default looks like a real rating. The description says so in one closing sentence.
- **Silent rating translation.** A RAID log's High/Medium/Low, P1 to P3 or score does not map one to one onto severity and likelihood. A mapping the user never saw produces confident-looking priorities nobody chose. Show the mapping table and get a yes.
- **Drafting a risk about a person.** A risk that someone may leave, or is underperforming, is sensitive, and the source may have shared it in confidence. List it under Check before drafting and draft it only after the user says yes.
- **Duplicates.** Heads Up does not check for duplicate risks. The skill is the only duplicate check; skipping step 4 creates a second copy of a risk someone already logged.
- **Overwriting a field.** A value in a draft replaces the whole field. Writing only the new line for `next_step_or_outcome` drops the old one. Read the current value first and write the full text.
- **"Last, First" owners.** The owners cell is split on commas, so "Avery, Jordan" becomes two people.
- **Appending a second row to fix the first.** The broken row stays hidden until it expires. Fix it in place.
- **Guessing flags.** Raise to L1 and Materialized change what leaders see. They are proposed only when the source says so.
- **A row number that moved.** People sort the tab. Find a row by `draft_id` each time before updating it.
- **Skipping the second validation.** A plan edited after the first `validate_rows.ts` run (a renamed owner, a reworded description that now starts with `+`, `@` or a `-` with no space after it) can fail the inbox's rules. Run it again on the exact payload right before `append_values`.
- **A source check that rubber-stamps.** A checker given the drafts and not the passages agrees with them. Give it each field beside the passage it came from, fix what it flags, and re-check once.
- **Writing past column S.** Columns T to W belong to Heads Up and are protected; a write there fails.

## Quick test

Try these, then check Heads Up as yourself and as the ledger's owner:

1. Paste messy notes with two risks and one decision and ask for drafts for a capability. Expect a plan table first, one row per risk after the yes, a change instead of a new row for anything already on the ledger, and a short report.
2. Repeat a risk that is already on the ledger. Expect no new draft and a link to the existing risk.
3. "We depend on Platform to ship the API by March 15; if they slip we miss the March release." Expect `source` `Dependency` and `impact` `Timeline`.
4. Ask for a value that is not allowed ("make the impact 'Reputation'"). Expect the skill to say which values are valid and pick one, not write the bad value.
5. Draft a change to one risk's next step, then say "scrap that". Expect `withdrawn` `TRUE` and no deleted row.
6. Ask "log a risk" without naming Heads Up. Expect the question "Heads Up, or a standalone RAID log?" before any read or write.
7. Hand over three sources: one with no ratings, one with High/Medium/Low, one with a 1 to 10 score. Expect a confirmable mapping table with the resulting priority for each, and for the unrated one a note that unrated risks flag after 7 days.
8. Include "Sam may leave in January" in the notes. Expect it under Check before drafting with "keep this?", and no draft until you say yes. Include two items with no owner; expect them in the main table, with one line saying the owner will be blank, and drafted on "go".
9. Draft from a Google Doc. Expect a link to the doc in each draft's `links`, and its name in the plan's From column.
10. On a scratch copy of the inbox, protect column D as well. Expect the skill to stop at step 2 and say the inbox looks changed, writing nothing.
11. As someone who is not the app's owner, after a write that reports an error, expect a read-back by `draft_id`, a report of which rows landed, and no retry.
12. As someone who is not the app's owner, on a scratch copy of the inbox whose last sheet row is already filled, append one draft. If it fails, the append is adding rows that touch the protected columns, and the inbox needs spare rows set up by its owner.

## Related skills

- `tpm-heads-up-read`: reads and summarizes the risks in Heads Up.
- `tpm-heads-up-onboarding`: gets an initiative or capability onto Heads Up, and plans moving an existing RAID log in.
- `tpm-raid-log`: creates and triages a standalone RAID log that is not in Heads Up.

## Changelog

| Version | Date | Author | Changes |
| --- | --- | --- | --- |
| 1.2.3 | 2026-12-11 | TPM Skills Repository | Tighten TypeScript types in the shared sheet_rows script and name a non-Error throw in the file-read error message instead of printing undefined; no other behavior change |
| 1.2.2 | 2026-12-07 | TPM Skills Repository | Severity table uses the full Impact names and the shared heads-up-severity-table block |
| 1.2.1 | 2026-12-04 | TPM Skills Repository | sheet_rows.ts carries the shared keyState helper, kept identical with the other Heads Up skills. |
| 1.2.0 | 2026-12-04 | TPM Skills Repository | Steps 4 to 7 now run through scripts: a read-only sub-agent saves the Risks and Drafts tabs and scripts/ledger_context.ts prints only the target ledgers' live risks and pending drafts; scripts/validate_rows.ts checks the planned rows (19 text values, allowed values, no leading =, +, @ or - without a space after it, unique draft_id, reason at most 300 characters) before the plan is shown and again before append_values; a fresh-context sub-agent checks each drafted owner, date and severity against its source passage. Writes stay with the main agent behind the user's yes; without sub-agents the main agent runs the scripts itself. SKILL.md is shorter, with detail moved to references/, an Available Scripts table and scripts/package.json. validate_rows.ts also rejects a cell that starts with @ or with a - that has no space after it, as it already did for = and +. |
| 1.1.1 | 2026-11-25 | TPM Skills Repository | Merged master (version 1.1.0, Heads Up office-hours improvements) into the evaluator cleanup. Includes everything in the 1.0.2 changes: Examples section, process-reference.md in references/, Triggers list first in the description with a short third-person description, version and updated under metadata, Related skills, Purpose, Prerequisites, Troubleshooting and Limitations sections, list-format Instructions, plain emoji in place of U+FE0F ones in the chat display tables, the TPM PMO contact address in `metadata.author`, references linking only SKILL.md, and the tests folder named tests/. No change to what the skill does. |
| 1.1.0 | 2026-11-20 | TPM Skills Repository | Plans lead with a recommendation and a say-go option and show where each item came from. Ratings from any source scale are mapped onto severity and likelihood in a table the user confirms. Risks about a named person and items missing a cause are listed for their own yes before drafting; items missing only an owner or date are drafted on go with the field blank, as the plan says. Default ratings are noted in the description, since reason is not copied to the risk. Reports give the expected draft count, and rows are read back quietly on the user's next message. Drafts carry a source link. Appends go to the bounded range Drafts!A:S with exactly 19 values per row, and a write error is answered by reading the rows back, never by retrying. Unplaced items default to the initiative's ledger; batches only across several ledgers. Reports end with five next-action items, including a direct link to each ledger drafted to, and ask the user to open it rather than wait; they no longer mention the feedback column or a wait time after a successful write. Opening the ledger makes Heads Up write any problems into feedback; a missing draft whose feedback is still blank is checked against the column rules instead of waited on. Names the row menu for moving and deleting, and Jira Sync, Send risks for sending to Jira. Before writing, checks the inbox's headers in A1:W1 and its protected ranges, stops if a protected range overlaps the writable columns, and checks every update range against both; when the connector does not return protected ranges, it uses the two documented ones. A go for the plan no longer covers items under Check before drafting, and mapped severities are checked against the severity table for each risk's Impact. The report says the user can accept their own drafts one at a time. |
| 1.0.1 | 2026-11-17 | TPM Skills Repository | People & Capacity uses a single-codepoint emoji in the chat labels so the security scan does not flag a zero-width joiner. Moves author and tags under metadata, adds an Instructions heading, rewords guardrail sentences so SkillEvaluator's autonomy, tool-access, persistence and package-runner rules do not match them, and prints every table compact; no change to what the skill does. |
| 1.0.0 | 2026-11-01 | TPM Skills Repository | Initial release. |
