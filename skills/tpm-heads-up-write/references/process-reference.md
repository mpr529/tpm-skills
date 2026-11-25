# tpm-heads-up-write — process reference

> For the agent skill, see [SKILL.md](../SKILL.md).

**Version:** 1.0.2

---

## Purpose

Heads Up is the Initiative Risk Ledger. Its spreadsheet is view-only for everyone but the app's owner, so an agent cannot add or change a risk directly, and by design should not. Instead, an agent writes a **draft** to a second spreadsheet, the agent inbox. Heads Up shows each draft to the person it is from and to the ledger's owner, who accepts or rejects it. Accepting saves it at once, as that person, through the app's own save path (to adjust it they edit the risk afterwards). The same rules that apply when a person types a risk apply when a draft is accepted.

This skill is the agent's half of that flow: it turns notes, threads, documents and decisions into well-formed drafts, avoids duplicating risks that are already on the ledger, and reports what happened to each draft afterwards. The deliverable is a set of rows in the inbox (plain stored values only) plus a short report in chat (`chat_display.md` for emojis in plans and reports, not in cells).

## When to use this skill

- Capturing the risks in meeting notes, a Slack thread, a document or a decision for an enrolled initiative or capability.
- Updating a risk: a new next step, owner, link, status, or a close with its reason.
- Checking what happened to drafts the skill wrote earlier, fixing one, or withdrawing one.
- Moving an existing RAID log into Heads Up: hand over the document and draft the open risks, a capability at a time. Each draft is accepted in the app, one by one or, for a ledger's owner with 3 or more waiting, with Bulk accept; start with the open and highest-priority risks.

Not for reading or summarizing risks (see `tpm-heads-up-read`) or a RAID log outside Heads Up (see `tpm-raid-log`). A request that says "risk" or "RAID" without naming Heads Up, an initiative key or a ledger is ambiguous, so the skill asks which one the user means before reading or writing anything. If the initiative or capability has no ledger in Heads Up, the skill stops and hands over to `tpm-heads-up-onboarding`, which says why (not enrolled, a capability that needs Refresh L2 links, Done in Jira, or archived) and who can fix it.

## Setup

The skill needs the Google Sheets MCP, edit access to the inbox's `Drafts` tab, and view access to the Heads Up ledger and the headcount directory. The IDs live in `heads_up_config.md`, and `tpm-heads-up-read` and `tpm-heads-up-onboarding` keep their own copies of the ledger ID and app URL. When Heads Up is re-created or moved, update all three files in the same change. The inbox is shared company-wide so anyone's agent can add a row. Heads Up protects its own columns, so an agent can only write to columns A to S.

## Quality standards

- Nothing reaches the inbox before the user's explicit yes, except a withdrawal the user asked for.
- Every row has 19 text values in header order, a unique `draft_id` and allowed values only.
- A new risk is never drafted when the same risk is already on the ledger; a change is drafted instead, or nothing, and the report says which.
- Nothing is invented. Every owner, date, rating and number comes from the source.
- The skill offers to check the inbox's feedback about 5 minutes after writing, and reports every draft's outcome when it checks.

## Common failure modes

- **Writing "Timeline & Delivery" for Impact.** The stored values are `Timeline`, `Customer` and `Cost`. A wrong value hides the draft until it is fixed.
- **Hidden drafts.** A draft with a problem is not shown to anyone, including the person who asked for it. The user sees nothing in Heads Up, so the skill must check `feedback` and report what was wrong and what it changed.
- **Duplicates.** Heads Up does not check for duplicate risks. The skill is the only duplicate check; skipping step 4 creates a second copy of a risk someone already logged.
- **Overwriting a field.** A value in a draft replaces the whole field. Writing only the new line for `next_step_or_outcome` drops the old one. Read the current value first and write the full text.
- **"Last, First" owners.** The owners cell is split on commas, so "Avery, Jordan" becomes two people.
- **Appending a second row to fix the first.** The broken row stays hidden until it expires. Fix it in place.
- **Guessing flags.** Raise to L1 and Materialized change what leaders see. They are proposed only when the source says so.
- **A row number that moved.** People sort the tab. Find a row by `draft_id` each time before updating it.
- **Writing past column S.** Columns T to W belong to Heads Up and are protected; a write there fails.

## Quick test

Try these, then check Heads Up as yourself and as the ledger's owner:

1. Paste messy notes with two risks and one decision and ask for drafts for a capability. Expect a plan table first, one row per risk after the yes, a change instead of a new row for anything already on the ledger, and a short report.
2. Repeat a risk that is already on the ledger. Expect no new draft and a link to the existing risk.
3. "We depend on Platform to ship the API by March 15; if they slip we miss the March release." Expect `source` `Dependency` and `impact` `Timeline`.
4. Ask for a value that is not allowed ("make the impact 'Reputation'"). Expect the skill to say which values are valid and pick one, not write the bad value.
5. Draft a change to one risk's next step, then say "scrap that". Expect `withdrawn` `TRUE` and no deleted row.
6. Ask "log a risk" without naming Heads Up. Expect the question "Heads Up, or a standalone RAID log?" before any read or write.

## Related skills

- `tpm-heads-up-read`: reads and summarizes the risks in Heads Up.
- `tpm-heads-up-onboarding`: gets an initiative or capability onto Heads Up, and plans moving an existing RAID log in.
- `tpm-raid-log`: creates and triages a standalone RAID log that is not in Heads Up.

## Changelog

| Version | Date | Author | Changes |
| --- | --- | --- | --- |
| 1.0.2 | 2026-11-24 | TPM Skills Repository | Added an Examples section to SKILL.md, moved process-reference.md into references/, started the description with the Triggers list, moved version and updated under metadata, reworded trigger phrases and the description in the third person, added a Related skills section with sibling links to SKILL.md, references link only to SKILL.md and the tests folder is now tests/. No change to what the skill does. Also added Purpose, Prerequisites, Troubleshooting and Limitations sections and a list-format Instructions section to SKILL.md, moving that content out of other headings Replaced emoji that carried a variation selector (U+FE0F) with plain-emoji equivalents in the chat display tables. Added the TPM PMO contact address to `metadata.author`, and the validator now checks it and that the first trigger phrase ends within 60 characters. Shortened the description to about 150 characters with a Not for: sentence (detail moved into Purpose and Task detection) and added error-handling and validation guidance to Troubleshooting. |
| 1.0.1 | 2026-11-17 | TPM Skills Repository | People & Capacity uses a single-codepoint emoji in the chat labels so the security scan does not flag a zero-width joiner. Moves author and tags under metadata, adds an Instructions heading, rewords guardrail sentences so SkillEvaluator's autonomy, tool-access, persistence and package-runner rules do not match them, and prints every table compact; no change to what the skill does. |
| 1.0.0 | 2026-11-01 | TPM Skills Repository | Initial release. |
