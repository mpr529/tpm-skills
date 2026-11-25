# tpm-heads-up-onboarding — process reference

> For the agent skill, see [SKILL.md](SKILL.md).

**Version:** 1.1.0

---

## Purpose

Heads Up, the Initiative Risk Ledger, only has risks to read or draft once an initiative is enrolled and its capabilities have ledgers. Those steps happen in the app, by a person, and they depend on who is the Jira assignee of what. This skill gets a new user from "is my initiative on Heads Up?" to a working ledger: it reads the current state, tells the user the next action and who can take it, and, for a team with an existing RAID log, prepares the move and hands the drafting to `tpm-heads-up-write`.

The deliverable is a short answer in chat: the state, the next step with where to click, and who can do it. The skill never enrolls, refreshes, accepts or writes anything.

## When to use this skill

- "Is my initiative on Heads Up?" and "how do I enroll it?"
- An L2 owner starting a ledger for a new capability on an enrolled initiative.
- A team bringing an existing RAID log or risk list into Heads Up.
- "Who can accept these drafts?" or "who can delete a risk?"
- "What is Heads Up for?" or "is it right for my team?", answered from [How Heads Up is meant to be used](references/onboarding_paths.md#how-heads-up-is-meant-to-be-used).
- A TPM with several initiatives asking where all of them stand (path F).
- Someone an owner asked to contribute risks to a capability they do not own (path G).
- Bringing the risks already written in the Elevated Risks & Issues sections of an initiative's Jira tickets into Heads Up. On paths A, C and D the skill checks for them once the initiative's structure is confirmed and offers the import; other paths offer the check in one line.

Not for reading risks (see `tpm-heads-up-read`), drafting them (see `tpm-heads-up-write`), or a standalone RAID log (see `tpm-raid-log`). A request that says "RAID log" without naming Heads Up is ambiguous, so the skill asks which one the user means before reading anything.

## Setup

The skill needs the Google Sheets MCP and view access to the Heads Up spreadsheet. The IDs live in [references/heads_up_config.md](references/heads_up_config.md); `tpm-heads-up-read` and `tpm-heads-up-write` keep their own copies. When Heads Up is re-created or moved, update all three in the same change. Checking the Jira tickets for elevated risks also needs the Atlassian MCP (read only); if it is missing, the skill skips that check and says so.

**Keep in step with the app.** These mirror the app. When the app changes one of them, change the skill and bump it in the same pull request:

- Button and menu names in [references/onboarding_paths.md](references/onboarding_paths.md): **Jira Sync ▾ → Send risks** and **↻ Refresh L2 links**, **View ▾ → Show closed** and **Show deleted**, the 🔗 Dependency and ❔ Decision quick filters, and the ⋮ row menu's **Move to…** and **Delete**.
- Who can enroll, accept, move, delete and send (paths B and E).
- The update-flag thresholds (High 7 days, Medium 14, Low 30, Unrated 7) and the priority example (Major × Possible gives Medium).
- Bulk accept (3 or more drafts, assignee only) and the 14-day draft expiry.
- How Jira's Elevated Risks & Issues section is found and read, in [Elevated risks in Jira](references/moving_a_raid_log.md#elevated-risks-in-jira): the heading, the empty markers, and the `?risk=` link that marks a line Send risks wrote. If Send risks changes its line format, or the dashboard changes its section rules, update that section.
- Every line that says nothing reaches the ledger until a person accepts it. Each carries an `accept-gate` comment marker; search for it. If the app adds a fast lane for edits or auto-approval, change all of them together, here and in `tpm-heads-up-write`.

## Quality standards

- The state is read from the spreadsheet in the run, never remembered.
- Every action names who can do it and where it is in the app.
- The skill never says it enrolled, refreshed or accepted anything.
- A RAID log is handed to `tpm-heads-up-write` only after the target ledgers are confirmed.
- No email address appears in an answer.

## Common failure modes

- **Wrong mental model.** New users arrive expecting a home for everything, action items included, or a hidden risk list only the TPM sees. Heads Up is the layer between capability teams and the initiative above them: L2 owners keep risks current and raise what the L1 lead should know. Explain [How Heads Up is meant to be used](references/onboarding_paths.md#how-heads-up-is-meant-to-be-used) before the mechanics.
- **Onboarding the wrong initiative.** Similar names and shared capabilities make it easy to pick the wrong one. Echo the initiative, its assignee and its capabilities' ledger status, and get a confirmation before giving the next action.
- **Treating a contributor as an owner.** Someone asked by an owner to add risks needs no ownership: anyone signed in can add and edit risks, and a drafter can accept their own drafts. Path A's "ask the assignee to enroll" is the wrong answer when the ledger already exists; use path G.
- **Telling the wrong person to enroll.** Only the Jira assignee of the initiative, or of a capability linked to it, can enroll it. An initiative with no assignee cannot be enrolled by anyone until one is set in Jira.
- **Promising a ledger for a Done capability.** A capability that is Done in Jira is skipped at enrollment and gets no ledger.
- **Expecting a button for a capability ledger.** Capability ledgers come from the Jira link plus Refresh L2 links (or the nightly check), not from a create button.
- **Importing before the ledger exists.** `tpm-heads-up-write` stops when it cannot find the ledger. Confirm the initiative is enrolled, and that any capability the source names has a ledger.
- **Forcing a ledger on every item.** Asking the user to assign each item to a capability stalls the move. Items the source does not place go on the initiative's own ledger and can be moved later with the ⋮ menu's Move to….
- **Splitting a single ledger into batches.** Every draft is accepted by a person, one at a time or with Bulk accept (3 or more drafts, assignee only), and drafts expire after 14 days. Batch by ledger only when there are several; for one ledger, offer to write them all.
- **Ending without a next action.** A user left with "drafts written" does not know where to look or who accepts them. End with the five items in [Finishing](references/onboarding_paths.md#finishing).
- **Importing Heads Up's own lines back from Jira.** Once a ledger has used Send risks, its ticket's Elevated Risks section holds Heads Up's lines. Importing them again duplicates every risk. Skip any line whose link contains `?risk=`.
- **Treating a placeholder as a risk.** Half of active tickets have the heading with nothing under it, and some hold `TBD`, `None at this time` or a single link to a register kept elsewhere. Only real risk statements are offered for import.
- **Mapping RAID items one to one.** Heads Up has only risks: issues are materialized risks, dependencies and decisions are sources, and assumptions have no home.
- **Guessing app behavior.** If a step is not in the reference, say so and point to the User Guide in the app.
- **Showing emails.** Use names from `assignee_name`.

## Related skills

- [tpm-heads-up-read](../tpm-heads-up-read/SKILL.md): reads and summarizes the risks in Heads Up.
- [tpm-heads-up-write](../tpm-heads-up-write/SKILL.md): drafts new risks and changes for a person to accept.
- [tpm-raid-log](../tpm-raid-log/SKILL.md): creates and triages a standalone RAID log that is not in Heads Up.

## Changelog

| Version | Date | Author | Changes |
| --- | --- | --- | --- |
| 1.1.0 | 2026-11-20 | TPM Skills Repository | Explains how Heads Up is meant to be used (L2 owners raise to L1, issues are materialized risks, Jira is for escalation, not a task list), adds a glossary for enabled and sync to Jira, the views (Show closed, Show deleted, Dependency and Decision filters, the row menu), and how priority and the update flag work. Echoes the initiative, its assignee and its capabilities for confirmation before the next action. Adds path F for users with several initiatives. Moving a RAID log maps any rating scale through tpm-heads-up-write, defaults unplaced items to the initiative's ledger, batches only across several ledgers, and ends with five next-action items. Notes that the skill works in Claude chat. Removes the stale Bulk accept hedge. Checks the Elevated Risks and Issues sections of the initiative's Jira tickets (read only, through the Atlassian MCP) and offers to import their risks, leaving out empty sections, placeholders, link-only items and lines Heads Up already sent, and keeping apart items on a capability that has no ledger yet. Answers what-is-Heads-Up questions with no reads, and path F matches full names and splits l1_keys on commas. Adds path G for people an owner asked to contribute risks, and says that a drafter can accept their own drafts while Bulk accept is the assignee's. Conceptual questions stop before the Instructions; path F finds initiatives through the user's capabilities, or asks for keys, when they are not the initiatives' assignee. Jira bullets may be indented, and ticket links fall back to JIRA_BASE_URL. |
| 1.0.1 | 2026-11-17 | TPM Skills Repository | Moves author and tags under metadata, adds an Instructions heading, rewords guardrail sentences so SkillEvaluator's autonomy, tool-access, persistence and package-runner rules do not match them, and prints every table compact; no change to what the skill does. |
| 1.0.0 | 2026-11-01 | TPM Skills Repository | Initial release. |
