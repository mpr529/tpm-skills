# tpm-heads-up-onboarding — process reference

> For the agent skill, see [SKILL.md](../SKILL.md).

**Version:** 1.0.2

---

## Purpose

Heads Up, the Initiative Risk Ledger, only has risks to read or draft once an initiative is enrolled and its capabilities have ledgers. Those steps happen in the app, by a person, and they depend on who is the Jira assignee of what. This skill gets a new user from "is my initiative on Heads Up?" to a working ledger: it reads the current state, tells the user the next action and who can take it, and, for a team with an existing RAID log, prepares the move and hands the drafting to `tpm-heads-up-write`.

The deliverable is a short answer in chat: the state, the next step with where to click, and who can do it. The skill never enrolls, refreshes, accepts or writes anything.

## When to use this skill

- "Is my initiative on Heads Up?" and "how do I enroll it?"
- An L2 owner starting a ledger for a new capability on an enrolled initiative.
- A team bringing an existing RAID log or risk list into Heads Up.
- "Who can accept these drafts?" or "who can delete a risk?"

Not for reading risks (see `tpm-heads-up-read`), drafting them (see `tpm-heads-up-write`), or a standalone RAID log (see `tpm-raid-log`). A request that says "RAID log" without naming Heads Up is ambiguous, so the skill asks which one the user means before reading anything.

## Setup

The skill needs the Google Sheets MCP and view access to the Heads Up spreadsheet. The IDs live in `heads_up_config.md`; `tpm-heads-up-read` and `tpm-heads-up-write` keep their own copies. When Heads Up is re-created or moved, update all three in the same change.

**Keep in step with the app.** The steps in `onboarding_paths.md` (button names, the Jira Sync menu, who can enroll) mirror the app. When the app changes one of them, change this file and bump the skill in the same pull request. **Bulk accept** is mentioned in `moving_a_raid_log.md` as available "where Heads Up offers it", because it may reach the app after this skill ships; remove the hedge once it is live for everyone.

## Quality standards

- The state is read from the spreadsheet in the run, never remembered.
- Every action names who can do it and where it is in the app.
- The skill never says it enrolled, refreshed or accepted anything.
- A RAID log is handed to `tpm-heads-up-write` only after the target ledgers are confirmed.
- No email address appears in an answer.

## Common failure modes

- **Telling the wrong person to enroll.** Only the Jira assignee of the initiative, or of a capability linked to it, can enroll it. An initiative with no assignee cannot be enrolled by anyone until one is set in Jira.
- **Promising a ledger for a Done capability.** A capability that is Done in Jira is skipped at enrollment and gets no ledger.
- **Expecting a button for a capability ledger.** Capability ledgers come from the Jira link plus Refresh L2 links (or the nightly check), not from a create button.
- **Importing before the ledger exists.** `tpm-heads-up-write` stops when it cannot find the ledger. Confirm each capability's ledger first.
- **Importing everything at once.** Every draft is accepted by a person, one at a time or with Bulk accept (3 or more drafts, assignee only), and drafts expire after 14 days. Work a capability at a time, open items first.
- **Mapping RAID items one to one.** Heads Up has only risks: issues are materialized risks, dependencies and decisions are sources, and assumptions have no home.
- **Guessing app behavior.** If a step is not in the reference, say so and point to the User Guide in the app.
- **Showing emails.** Use names from `assignee_name`.

## Related skills

- `tpm-heads-up-read`: reads and summarizes the risks in Heads Up.
- `tpm-heads-up-write`: drafts new risks and changes for a person to accept.
- `tpm-raid-log`: creates and triages a standalone RAID log that is not in Heads Up.

## Changelog

| Version | Date | Author | Changes |
| --- | --- | --- | --- |
| 1.0.2 | 2026-11-24 | TPM Skills Repository | Added an Examples section to SKILL.md, moved process-reference.md into references/, started the description with the Triggers list, moved version and updated under metadata, reworded trigger phrases and the description in the third person, added a Related skills section with sibling links to SKILL.md, references link only to SKILL.md and the tests folder is now tests/. No change to what the skill does. Also added Purpose, Prerequisites, Troubleshooting and Limitations sections and a list-format Instructions section to SKILL.md, moving that content out of other headings. Added the TPM PMO contact address to `metadata.author`, and the validator now checks it and that the first trigger phrase ends within 60 characters. Shortened the description to about 150 characters with a Not for: sentence (detail moved into Purpose and Task detection) and added error-handling and validation guidance to Troubleshooting. |
| 1.0.1 | 2026-11-17 | TPM Skills Repository | Moves author and tags under metadata, adds an Instructions heading, rewords guardrail sentences so SkillEvaluator's autonomy, tool-access, persistence and package-runner rules do not match them, and prints every table compact; no change to what the skill does. |
| 1.0.0 | 2026-11-01 | TPM Skills Repository | Initial release. |
