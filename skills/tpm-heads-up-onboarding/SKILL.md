---
name: tpm-heads-up-onboarding
description: >-
  Triggers: "get started with Heads Up", "/tpm-heads-up-onboarding". Guides Heads Up enrollment.
  Not for: reading risks (tpm-heads-up-read).
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm, risk, heads-up, onboarding, read-only, program-management]
  version: "1.1.1"
  updated: "2026-11-25"
---

# Heads Up: onboarding

Full context, failure modes, and the changelog: [process-reference.md](references/process-reference.md).

## Purpose

- Help someone start using Heads Up (the Initiative Risk Ledger): find out where their initiative or capability stands, what to do next in the app, and how to bring an existing RAID log in.
- Read Heads Up to see the current state, and the initiative's Jira tickets for elevated risks, and explain the steps a person takes.
- Guides a TPM through getting started with Heads Up, the Initiative Risk Ledger: whether an initiative or capability is enrolled, who can enroll it and how, getting a ledger for a new capability, moving an existing RAID log in as drafts, and who can accept, edit or delete. Read-only; it explains the steps a person takes in the app and hands drafting to tpm-heads-up-write.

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

Users often say "enabled" for **enrolled**. Treat the two as the same and answer with "enrolled", the app's word.

Do not run it, and say which skill to use instead, when the request is to:

- read or summarize risks already in Heads Up: use `tpm-heads-up-read`;
- draft a specific risk or a change from notes: use `tpm-heads-up-write` (path D hands over to it);
- build a RAID log outside Heads Up: use `tpm-raid-log`.

It also answers requests such as "is this initiative enrolled in Heads Up", "how to enroll an initiative in Heads Up", "start a new capability ledger in Heads Up", "move a RAID log into Heads Up", "who can accept Heads Up drafts".

## Prerequisites

- The Google Sheets MCP is connected. Tools used: `get_spreadsheet` and `get_values` (Claude Code: `mcp__google-sheets__get_spreadsheet`, `mcp__google-sheets__get_values`; Cursor: the same names on the Google Sheets MCP server; Claude chat: the Google Sheets connector's tools for the same two operations).
- To look for elevated risks on the Jira tickets (step 4), the Atlassian MCP is also connected, for one read tool: `jira_batch_get_issues` (Claude Code: `mcp__atlassian__jira_batch_get_issues`; Cursor: the same name on the Atlassian MCP server; Claude chat: the Atlassian connector's tool for reading issues). If it is not available, skip step 4 and say that Jira could not be checked.
- The skill works in Claude chat with the Google Sheets connector, not only in Claude Code or Cursor. To move a RAID log in (path D), the user also has access to wherever the source lives (a Google Doc, a sheet, a file), or can paste it.
- The spreadsheet ID and app URL are in [references/heads_up_config.md](references/heads_up_config.md).
- The initiative or capability key (or name), and whether the user is its Jira assignee, an assignee of one of its capabilities, or neither. For path F, the user's name.

## Instructions

For a question about what Heads Up is for, stop here: answer from [How Heads Up is meant to be used](references/onboarding_paths.md#how-heads-up-is-meant-to-be-used) with no reads, and offer path A. Start at step 1 only if they take it.

1. **Find out what and who.** Get the initiative or capability key (or name), and whether the user is its Jira assignee, an assignee of one of its capabilities, or neither. Ask once if you cannot tell from the request. For path F, get the user's name instead.
2. **Read the state.** Call `get_values` on the `Ledgers` tab, then on the `Jira cache` tab, and use header names, never column positions (see [references/onboarding_paths.md](references/onboarding_paths.md#reading-the-state)). Work out which state the key is in: not in Jira, in Jira but not enrolled, enrolled, a capability missing a ledger, or archived. For path F, find the user's initiatives by name instead, as in [Path F](references/onboarding_paths.md#path-f-all-my-initiatives), and work out each one's state. Use only these two tabs.
3. **Confirm the structure, then give the next action.** Before any next action, echo what you read: the initiative's key and name, its assignee by name (`assignee_name`), and each of its capabilities with its ledger status (enrolled, missing ledger, or Done in Jira). Ask the user to confirm it is the right initiative (for path F, that the list is the right set of initiatives). Then give the next action for the state and the user's role, from [references/onboarding_paths.md](references/onboarding_paths.md): the exact place to click in the app, who can do it if the user cannot, and what to expect. Link the initiative or capability (see [Links](references/heads_up_config.md#links)). For path F, show one row per initiative instead (see [Path F](references/onboarding_paths.md#path-f-all-my-initiatives)).
4. **Look for elevated risks in Jira.** Run this step for paths A, C and D only; on other paths, offer it in one line instead. For one initiative whose structure is confirmed, read the description of the initiative's ticket and of each capability's ticket, and find their **Elevated Risks & Issues** sections as in [Elevated risks in Jira](references/moving_a_raid_log.md#elevated-risks-in-jira). If any hold real items, say how many on which tickets, leaving out lines Heads Up already sent. Offer to bring in the items whose ledger exists (path D). List items on a capability that is missing its ledger separately, with two choices: get the ledger first (path C), or put them on the initiative's ledger now and move them later. If the initiative is not enrolled yet, say they can be brought in once it is. If no ticket holds real items, say so in one line. For path F, skip this step and offer it for the one initiative the user picks.
5. **For a RAID log or Jira's elevated risks (path D),** confirm the target ledger exists (the initiative is enrolled and, for a capability's items, that capability has its ledger), then follow [references/moving_a_raid_log.md](references/moving_a_raid_log.md): prepare the source and hand it to `tpm-heads-up-write`, which shows a plan and waits for the user's yes before it writes anything. Explain how the drafts get accepted (Accept per draft, Bulk accept for the assignee).
6. **Finish with a clear next action.** End every onboarding or RAID log flow with all five items in [Finishing](references/onboarding_paths.md#finishing): a direct link to the ledger, how drafts are accepted, the 14-day expiry, who accepts them, and one suggestion to retire the old risk list. Then offer the next step in one line (for example "Want me to draft the risks from that document?"). Start it only after the user says yes.

## Rules

- Read only. Never call a tool that changes a spreadsheet or a Jira ticket. Enrolling, refreshing links, accepting drafts and sending risks to Jira are done by a person in the app; say so and say where.
- Do not read tokens or credentials, and do not call Google's REST API directly.
- Never show an email address. Name people by their name from the `assignee_name` columns.
- Keep replies short: the state, the next action, and who can do it.

## Examples

**Example 1: Enrollment check**

- Request: "Is TPMO-9001 enrolled in Heads Up, and how do I enroll it?"
- Result: Reads the Ledgers and Jira cache tabs, reports that TPMO-9001 is in Jira but not enrolled, and gives the exact place to click in the app for the user's role, or names who can enroll it.

**Example 2: Move a RAID log in**

- Request: "Move our RAID log into Heads Up."
- Result: Confirms the target ledger exists, then walks the user through preparing the source one capability at a time and hands each batch to `tpm-heads-up-write` as drafts.

## Quality rules

- The state comes from the Ledgers and Jira cache rows read in this run, not from memory.
- The initiative, its assignee and its capabilities' ledger status are echoed and confirmed before the next action.
- Every action names who can do it and where it is in the app.
- The final message of an onboarding or RAID log flow has all five items in [Finishing](references/onboarding_paths.md#finishing).
- The skill never claims to have enrolled, refreshed, accepted or changed anything.
- A RAID log is never drafted in this skill; it is handed to `tpm-heads-up-write` after the ledger is confirmed.
- On paths A, C and D, for an enrolled initiative whose structure was confirmed, the answer says whether its Jira tickets hold elevated risks (or that Jira could not be checked); other paths only offer the check; lines Heads Up sent itself are never offered for import, and items on a capability with no ledger are never handed to `tpm-heads-up-write` for that capability.
- No email address appears in the answer.

## Troubleshooting

- **The Google Sheets MCP tools are not available:** stop and tell the user to enable the Google Sheets MCP; do not guess the state of an initiative.
- **The request says "RAID log" or "risk register" but never names Heads Up:** ask one question first: "Do you want this in Heads Up, or as a standalone RAID log?" Continue only if they say Heads Up.
- **The user's role cannot be told from the request:** ask once whether they are the assignee of the initiative or of one of its capabilities.
- **The question is about something not in [references/onboarding_paths.md](references/onboarding_paths.md):** say you are not sure and point to the User Guide in the app, not a guess.
- **The Atlassian MCP is not available:** skip the elevated-risks check in step 4 and say that Jira could not be checked.
- **A lookup fails or returns an error:** report the failing step and error, validate the initiative or capability name against what the sheet returns, and never guess enrollment status.

## Limitations

- Read only: it never enrolls, refreshes, accepts or changes anything (including sending risks to Jira); a person does those in the app.
- It says only what the app does today, as written in `references/onboarding_paths.md`.
- It reads the `Ledgers` and `Jira cache` tabs, and the Jira tickets' Elevated Risks & Issues sections (read only); risk content is read with `tpm-heads-up-read`, and drafts are written with `tpm-heads-up-write`.
- A standalone RAID log outside Heads Up belongs to `tpm-raid-log`.

## Related skills

- [`tpm-heads-up-read`](../tpm-heads-up-read/SKILL.md): reads and summarizes the risks in Heads Up.
- [`tpm-heads-up-write`](../tpm-heads-up-write/SKILL.md): drafts new risks and changes for a person to accept.
- [`tpm-raid-log`](../tpm-raid-log/SKILL.md): creates and triages a standalone RAID log that is not in Heads Up.
