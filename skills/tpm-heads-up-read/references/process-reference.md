# tpm-heads-up-read — process reference

> For the agent skill, see [SKILL.md](../SKILL.md).

**Version:** 1.2.2

---

## Purpose

Heads Up is the Initiative Risk Ledger: a web app where initiative and capability owners log risks, with a Google spreadsheet behind it. This skill lets a TPM ask an agent questions about those risks ("what is raised to L1 on this initiative?", "which risks are stale?") and get an answer computed the same way the app computes it.

The deliverable is a short answer in chat: a count, then one linked line per risk, with priority/impact/flag emojis in chat only (`chat_display.md`). Nothing is written anywhere. The spreadsheet is view-only for everyone but its owner, which is why the skill reads it directly instead of going through the app.

## When to use this skill

- Asking about the risks of a Heads Up initiative or capability, or one risk by ID.
- Finding what needs attention: raised to L1, materialized, high priority, update due, no next step.
- Explaining a Heads Up term (Impact, Source, Severity, Likelihood) to someone.

Not for adding or changing risks (see `tpm-heads-up-write`), getting an initiative onto Heads Up (see `tpm-heads-up-onboarding`) or a RAID log outside Heads Up (see `tpm-raid-log`). A request that says "risks" or "RAID" without naming Heads Up, an initiative key or a ledger is ambiguous, so the skill asks which one the user means before reading anything. Both this skill and `tpm-raid-log` can answer "what are the risks on this program" when the program has data in both places, and the question settles which.

## Setup

The skill needs the Google Sheets MCP and view access to the Heads Up spreadsheet. The IDs live in `heads_up_config.md`, and the sibling skills `tpm-heads-up-write` and `tpm-heads-up-onboarding` keep their own copies of the same IDs. When Heads Up is re-created or moved, update all three files in the same change.

**Scripts and sub-agents.** `scripts/query_risks.ts` needs Node 26 or newer and uses Node built-ins only; it never calls the network. It reads the saved `Ledgers` and `Risks` tabs (and the `Jira cache` for keys with no ledger) and prints counts plus the 10 most urgent risks for a scope, applying the Priority, stale and no-next-step rules in `computed_rules.md`. A read-only sub-agent (Claude Code: the Agent tool; Cursor: the Task tool) does the reads and runs the script only for company-wide or multi-initiative questions; a single initiative or one R-ID needs none (`references/querying.md`). Without a shell (Claude chat), the rules are applied by hand. `scripts/sheet_rows.ts` is an identical copy in each Heads Up skill: change all three together. If the Priority or stale rules change in the app, change `computed_rules.md`, `query_risks.ts` and its tests together.

## Quality standards

- Every number in an answer can be reproduced from the rows read in that run, and matches what `query_risks.ts` printed for the same saved tabs.
- Stale, no-next-step and Priority match what the Heads Up app shows for the same risk on the same day.
- Soft-deleted rows, archived ledgers and `DEMO-` initiatives never inflate a count unless the user asked, and the answer says what was left out.
- No email address appears in any answer.
- No call is made that changes the spreadsheet.

## Common failure modes

- **Counting by column position.** Heads Up adds columns over time. Always find a column by its header.
- **Treating a short row as bad data.** The Sheets MCP drops blank cells at the end of a row, so a risk with no links or no deleted stamp is a shorter row, not a broken one.
- **Wrong "today".** Staleness is counted in whole days in America/Chicago. Counting in UTC makes a risk updated late in the evening look a day older.
- **Counting Closed or deleted risks as open.** Open, stale and no-next-step exclude both.
- **Reading a raised risk as a risk on the initiative.** A risk is raised to an initiative only when it is open, flagged, sits on a capability's ledger and that capability belongs to the initiative.
- **Calling every key with no ledger "not enrolled".** A capability on an enrolled initiative can be missing its ledger until someone runs Refresh L2 links, and a Done capability never gets one. Read the Jira cache and say which.
- **Answering for the wrong program.** A user who says "RAID log" may mean a standalone log. Ask which before reading.
- **Showing emails.** Owners are stored as emails. Show names derived from them, and never a raw address.
- **Offering to change a risk.** The skill cannot. Point to `tpm-heads-up-write`, or give the change as text for the person to make in the app.

## Related skills

- `tpm-heads-up-write`: drafts new risks and changes for a person to accept in Heads Up.
- `tpm-heads-up-onboarding`: gets an initiative or capability onto Heads Up, and plans moving an existing RAID log in.
- `tpm-raid-log`: creates and triages a standalone RAID log that is not in Heads Up.

## Changelog

| Version | Date | Author | Changes |
| --- | --- | --- | --- |
| 1.2.2 | 2026-12-11 | TPM Skills Repository | Tighten TypeScript types in query_risks.ts and the shared sheet_rows script and name a non-Error throw in the file-read error message instead of printing undefined; no other behavior change |
| 1.2.1 | 2026-12-07 | TPM Skills Repository | Wraps the severity table in the shared heads-up-severity-table block |
| 1.2.0 | 2026-12-04 | TPM Skills Repository | query_risks.ts lists open risks whose last_updated is blank or not a date under undated, also under --only update-due, which hides them from risks while the other --only filters still apply; computed_rules.md says how they are treated. The key state comes from the shared keyState in sheet_rows.ts, so it matches tpm-heads-up-onboarding. process-reference.md points to computed_rules.md for the Priority and stale rules. |
| 1.1.0 | 2026-12-04 | TPM Skills Repository | Added scripts/query_risks.ts, which reads the saved Ledgers and Risks tabs and prints counts plus the 10 most urgent risks for an initiative, capability, R-ID or the whole company. A read-only sub-agent does the reads only for company-wide or multi-initiative questions; a single R-ID needs none. SKILL.md is shorter, with detail moved to references/, an Available Scripts table and scripts/package.json. |
| 1.0.2 | 2026-11-24 | TPM Skills Repository | Added an Examples section to SKILL.md, moved process-reference.md into references/, started the description with the Triggers list, moved version and updated under metadata, added a Related skills section with sibling links to SKILL.md, references link only to SKILL.md and the tests folder is now tests/. No change to what the skill does. Also added Purpose, Prerequisites, Troubleshooting and Limitations sections and a list-format Instructions section to SKILL.md, moving that content out of other headings Replaced emoji that carried a variation selector (U+FE0F) with plain-emoji equivalents in the chat display tables. Added the TPM PMO contact address to `metadata.author`, and the validator now checks it and that the first trigger phrase ends within 60 characters. Shortened the description to about 150 characters with a Not for: sentence (detail moved into Purpose and Task detection) and added error-handling and validation guidance to Troubleshooting. |
| 1.0.1 | 2026-11-17 | TPM Skills Repository | People & Capacity uses a single-codepoint emoji in the chat labels so the security scan does not flag a zero-width joiner. Moves author and tags under metadata, adds an Instructions heading, rewords guardrail sentences so SkillEvaluator's autonomy, tool-access, persistence and package-runner rules do not match them, and prints every table compact; no change to what the skill does. |
| 1.0.0 | 2026-11-01 | TPM Skills Repository | Initial release. |
