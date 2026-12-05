---
name: tpm-heads-up-onboarding
description: >-
  Triggers: "get started with Heads Up", "/tpm-heads-up-onboarding". Guides Heads Up enrollment.
  Not for: reading risks (tpm-heads-up-read).
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm, risk, heads-up, onboarding, read-only, program-management]
  version: "1.3.0"
  updated: "2026-12-04"
---

# Heads Up: onboarding

Full context, failure modes, and the changelog: [process-reference.md](references/process-reference.md).

## Purpose

- Help someone start using Heads Up (the Initiative Risk Ledger): whether their initiative or capability is enrolled, who can enroll it and how, getting a ledger for a new capability, moving an existing RAID log in as drafts, and who can accept, edit or delete.
- Read only: it reads Heads Up and the initiative's Jira tickets, explains the steps a person takes in the app, and hands drafting to tpm-heads-up-write.

## Task detection

Run this skill when the request is about getting started with, or getting access to, Heads Up. Pick the path:

| The user wants to | Path |
| --- | --- |
| know what Heads Up is for, or whether it suits their team | explain [How Heads Up is meant to be used](references/onboarding_paths.md#how-heads-up-is-meant-to-be-used) with no reads, then offer path A; run the Instructions only if they take it |
| know if an initiative or capability is on Heads Up | A: check where it stands |
| get an initiative on Heads Up | B: enroll an initiative |
| get a ledger for a new capability on an enrolled initiative | C: new capability ledger |
| bring an existing RAID log or risk list in | D: move a RAID log in |
| bring the elevated risks written on the initiative's Jira tickets in | D, with the Jira tickets as the source (step 4) |
| know who can enroll, accept, edit or delete | E: who can do what |
| see where all of their initiatives stand | F: all my initiatives |
| add risks to a capability or initiative someone else owns, because the owner asked them to | G: contributing to someone else's ledger |

Users often say "enabled" for **enrolled**; answer with "enrolled", the app's word.

Do not run it, and say which skill to use instead, when the request is to read or summarize risks already in Heads Up (`tpm-heads-up-read`), draft a specific risk or change from notes (`tpm-heads-up-write`; path D hands over to it), or build a RAID log outside Heads Up (`tpm-raid-log`).

## Prerequisites

- The Google Sheets MCP: `get_spreadsheet` and `get_values` (Claude Code: `mcp__google-sheets__get_spreadsheet`, `mcp__google-sheets__get_values`; Cursor: the same names on the Google Sheets MCP server; Claude chat: the Google Sheets connector's tools for the same two operations).
- For step 4, the Atlassian MCP's one read tool `jira_batch_get_issues` (Claude Code: `mcp__atlassian__jira_batch_get_issues`; Cursor: the same name on the Atlassian MCP server; Claude chat: the Atlassian connector's tool for reading issues). Without it, skip step 4 and say Jira could not be checked.
- The spreadsheet ID and app URL in [references/heads_up_config.md](references/heads_up_config.md); for path D, access to the source (or the user pastes it).
- The key (or name) and the user's role (Jira assignee of the initiative, of a capability, or neither); for path F, the user's name.
- Node 26 or newer for the scripts, and sub-agents (Claude Code: the Agent tool; Cursor: the Task tool) for the reads in steps 2 and 4. Without sub-agents, do those reads here; without a shell (Claude chat), apply the rules by hand.

## Available Scripts

| Script | Purpose |
| --- | --- |
| [`scripts/ledger_state.ts`](scripts/ledger_state.ts) | Works out a key's state, its capabilities and the tickets to check, or one person's initiatives, from the saved Ledgers and Jira cache tabs (step 2) |
| [`scripts/elevated_risks.ts`](scripts/elevated_risks.ts) | Returns the Elevated Risks & Issues items per ticket from saved Jira results (step 4) |
| [`scripts/sheet_rows.ts`](scripts/sheet_rows.ts) | Shared helpers, an identical copy in each Heads Up skill |
| `scripts/package.json`, `scripts/tsconfig.json` | Module marker and strict TypeScript settings |

`run_script` means running a file with `node` in the host shell (Claude Code: `Bash`; Cursor: `Shell`); it is not a separate tool. `$WORK` is a new folder for this run.

## Instructions

For a question about what Heads Up is for, stop here: answer from [How Heads Up is meant to be used](references/onboarding_paths.md#how-heads-up-is-meant-to-be-used) with no reads, and offer path A. Start at step 1 only if they take it.

1. **Find out what and who:** the key (or name) and the user's role; for path F, the user's name. Ask once if the request does not say.
2. **Read the state.** A read-only sub-agent saves the `Ledgers` and `Jira cache` tabs to files and `run_script` `scripts/ledger_state.ts` prints the key's state, its capabilities and the tickets to check, or for path F one row per initiative ([references/script_steps.md](references/script_steps.md)). Use only these two tabs. [Step details](references/onboarding_paths.md#step-details).
3. **Confirm the structure, then give the next action.** Echo the initiative's key and name, its assignee by name and each capability's ledger status, and ask the user to confirm. Then give the next action for the state and role from [references/onboarding_paths.md](references/onboarding_paths.md): where to click, who can do it, what to expect, with a link ([Links](references/heads_up_config.md#links)).
4. **Look for elevated risks in Jira** (paths A, C and D; offer it on other paths). A read-only sub-agent saves the tickets and `run_script` `scripts/elevated_risks.ts` returns the items per ticket, applying [Elevated risks in Jira](references/moving_a_raid_log.md#elevated-risks-in-jira). Say how many on which tickets, leaving out lines Heads Up sent; keep a capability with no ledger apart. [Step details](references/onboarding_paths.md#step-details).
5. **For a RAID log or Jira's elevated risks (path D),** confirm the target ledger exists, then follow [references/moving_a_raid_log.md](references/moving_a_raid_log.md) and hand the source to `tpm-heads-up-write`, which shows a plan and waits for the user's yes before it writes anything.
6. **Finish with a clear next action:** all five items in [Finishing](references/onboarding_paths.md#finishing), then offer the next step in one line. Start it only after the user says yes.

## Rules

- Read only. Never call a tool that changes a spreadsheet or a Jira ticket. Enrolling, refreshing links, accepting drafts and sending risks to Jira are done by a person in the app; say so and say where.
- Do not read tokens or credentials, and do not call Google's REST API directly.
- Never show an email address. Name people by their name from the `assignee_name` columns.
- Keep replies short: the state, the next action, and who can do it.

## Examples

**Example 1: Enrollment check**

- Request: "Is TPMO-9001 enrolled in Heads Up, and how do I enroll it?"
- Result: Runs `ledger_state.ts --key TPMO-9001` on the saved tabs, reports that TPMO-9001 is in Jira but not enrolled, and gives the exact place to click in the app for the user's role, or names who can enroll it.

**Example 2: Move a RAID log in**

- Request: "Move our RAID log into Heads Up."
- Result: Confirms the target ledger exists, then walks the user through preparing the source and hands it to `tpm-heads-up-write` as drafts.

## Quality rules

- The state comes from the Ledgers and Jira cache rows read in this run, not from memory.
- The initiative, its assignee and its capabilities' ledger status are echoed and confirmed before the next action.
- Every action names who can do it and where it is in the app.
- The final message of an onboarding or RAID log flow has all five items in [Finishing](references/onboarding_paths.md#finishing).
- The skill never claims to have enrolled, refreshed, accepted or changed anything.
- A RAID log is never drafted in this skill; it is handed to `tpm-heads-up-write` after the ledger is confirmed.
- On paths A, C and D, for a confirmed initiative, the answer says whether its Jira tickets hold elevated risks (or that Jira could not be checked), and other paths only offer the check; lines Heads Up sent are never offered for import, and items on a capability with no ledger are never handed over for that capability.
- No email address appears in the answer.

## Troubleshooting

- **The Google Sheets MCP tools are not available:** stop and tell the user to enable the Google Sheets MCP; do not guess the state of an initiative.
- **The request says "RAID log" or "risk register" but never names Heads Up:** ask one question first: "Do you want this in Heads Up, or as a standalone RAID log?" Continue only if they say Heads Up.
- **The user's role cannot be told from the request:** ask once whether they are the assignee of the initiative or of one of its capabilities.
- **The question is about something not in [references/onboarding_paths.md](references/onboarding_paths.md):** say you are not sure and point to the User Guide in the app, not a guess.
- **The Atlassian MCP is not available:** skip step 4 and say that Jira could not be checked.
- **A lookup fails, or a script exits 2:** report the failing step and error, read again once, check the name against what the sheet returns, and never guess enrollment status.

## Limitations

- Read only: it never enrolls, refreshes, accepts or changes anything (including sending risks to Jira); a person does those in the app.
- It says only what the app does today, as written in `references/onboarding_paths.md`.
- It reads the `Ledgers` and `Jira cache` tabs and the Jira tickets' Elevated Risks & Issues sections; risk content is read with `tpm-heads-up-read`, drafts are written with `tpm-heads-up-write`, and a standalone RAID log belongs to `tpm-raid-log`.

## Related skills

- [`tpm-heads-up-read`](../tpm-heads-up-read/SKILL.md): reads and summarizes the risks in Heads Up.
- [`tpm-heads-up-write`](../tpm-heads-up-write/SKILL.md): drafts new risks and changes for a person to accept.
- [`tpm-raid-log`](../tpm-raid-log/SKILL.md): creates and triages a standalone RAID log that is not in Heads Up.
