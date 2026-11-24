---
name: tpm-heads-up-onboarding
description: >-
  Triggers: "get started with Heads Up", "is this initiative enrolled in Heads Up", "how to
  enroll an initiative in Heads Up", "start a new capability ledger in Heads Up", "move a RAID
  log into Heads Up", "who can accept Heads Up drafts", "/tpm-heads-up-onboarding". Guides a TPM
  through getting started with Heads Up, the Initiative Risk Ledger: whether an initiative or
  capability is enrolled, who can enroll it and how, getting a ledger for a new capability,
  moving an existing RAID log in as drafts, and who can accept, edit or delete. Read-only; it
  explains the steps a person takes in the app and hands drafting to tpm-heads-up-write. Use
  only when the request names Heads Up or the Initiative Risk Ledger. Not for: asking what the
  risks in Heads Up are (use tpm-heads-up-read), drafting or changing Heads Up risks (use
  tpm-heads-up-write), or a standalone RAID log outside Heads Up (use tpm-raid-log).
version: 1.0.2
updated: 2026-11-24
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm, risk, heads-up, onboarding, read-only, program-management]
  version: "1.0.2"
  updated: "2026-11-24"
---

# Heads Up: onboarding

Full context, failure modes, and the changelog: [process-reference.md](references/process-reference.md).

## Purpose

- Help someone start using Heads Up (the Initiative Risk Ledger): find out where their initiative or capability stands, what to do next in the app, and how to bring an existing RAID log in.
- Read Heads Up to see the current state and explain the steps a person takes.

## Task detection

Run this skill when the request is about getting started with, or getting access to, Heads Up. Pick the path:

| The user wants to | Path |
| --- | --- |
| know if an initiative or capability is on Heads Up | A: check where it stands |
| get an initiative on Heads Up | B: enroll an initiative |
| get a ledger for a new capability on an enrolled initiative | C: new capability ledger |
| bring an existing RAID log or risk list in | D: move a RAID log in |
| know who can enroll, accept, edit or delete | E: who can do what |

Do not run it, and say which skill to use instead, when the request is to:

- read or summarize risks already in Heads Up: use `tpm-heads-up-read`;
- draft a specific risk or a change from notes: use `tpm-heads-up-write` (path D hands over to it);
- build a RAID log outside Heads Up: use `tpm-raid-log`.

## Prerequisites

- The Google Sheets MCP is connected. Tools used: `get_spreadsheet` and `get_values` (Claude Code: `mcp__google-sheets__get_spreadsheet`, `mcp__google-sheets__get_values`; Cursor: the same names on the Google Sheets MCP server).
- The spreadsheet ID and app URL are in [references/heads_up_config.md](references/heads_up_config.md).
- The initiative or capability key (or name), and whether the user is its Jira assignee, an assignee of one of its capabilities, or neither.

## Instructions

1. **Find out what and who.** Get the initiative or capability key (or name), and whether the user is its Jira assignee, an assignee of one of its capabilities, or neither. Ask once if you cannot tell from the request.
2. **Read the state.** Call `get_values` on the `Ledgers` tab, then on the `Jira cache` tab, and use header names, never column positions (see [references/onboarding_paths.md](references/onboarding_paths.md#reading-the-state)). Work out which state the key is in: not in Jira, in Jira but not enrolled, enrolled, a capability missing a ledger, or archived.
3. **Give the next action** for the state and the user's role, from [references/onboarding_paths.md](references/onboarding_paths.md): the exact place to click in the app, who can do it if the user cannot, and what to expect. Link the initiative or capability (see [Links](references/heads_up_config.md#links)).
4. **For a RAID log (path D),** confirm the target ledger exists, then follow [references/moving_a_raid_log.md](references/moving_a_raid_log.md): prepare the source, work a capability at a time, and hand each batch to `tpm-heads-up-write`, which shows a plan and waits for the user's yes before it writes anything. Explain how the drafts get accepted (Accept per draft, Bulk accept for the assignee).
5. **Offer the next step** in one line (for example "Want me to draft the first capability's risks from that document?"). Do not start it without a yes.

## Rules

- Never call a tool that changes a spreadsheet. Enrolling, refreshing links, and accepting drafts are done by a person in the app; say so and say where.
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
- Every action names who can do it and where it is in the app.
- The skill never claims to have enrolled, refreshed, accepted or changed anything.
- A RAID log is never drafted in this skill; it is handed to `tpm-heads-up-write` after the ledger is confirmed.
- No email address appears in the answer.

## Troubleshooting

- **The Google Sheets MCP tools are not available:** stop and tell the user to enable the Google Sheets MCP; do not guess the state of an initiative.
- **The request says "RAID log" or "risk register" but never names Heads Up:** ask one question first: "Do you want this in Heads Up, or as a standalone RAID log?" Continue only if they say Heads Up.
- **The user's role cannot be told from the request:** ask once whether they are the assignee of the initiative or of one of its capabilities.
- **The question is about something not in [references/onboarding_paths.md](references/onboarding_paths.md):** say you are not sure and point to the User Guide in the app, not a guess.

## Limitations

- Read only: it never enrolls, refreshes, accepts or changes anything; a person does those in the app.
- It says only what the app does today, as written in `references/onboarding_paths.md`.
- It reads the `Ledgers` and `Jira cache` tabs; risk content is read with `tpm-heads-up-read`, and drafts are written with `tpm-heads-up-write`.
- A standalone RAID log outside Heads Up belongs to `tpm-raid-log`.

## Related skills

- [`tpm-heads-up-read`](../tpm-heads-up-read/SKILL.md): reads and summarizes the risks in Heads Up.
- [`tpm-heads-up-write`](../tpm-heads-up-write/SKILL.md): drafts new risks and changes for a person to accept.
- [`tpm-raid-log`](../tpm-raid-log/SKILL.md): creates and triages a standalone RAID log that is not in Heads Up.
