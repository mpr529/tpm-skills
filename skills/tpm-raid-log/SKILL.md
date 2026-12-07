---
name: tpm-raid-log
description: >-
  Triggers: "create a RAID log", "/tpm-raid-log". Creates and triages a standalone RAID log. Not for:
  Heads Up risks (tpm-heads-up-read).
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm, program-management, risk, saas, cross-cutting]
  version: "1.5.2"
  updated: "2026-12-07"
---

# TPM RAID Log Management

## Purpose

- Create, populate, triage, or summarize a standalone RAID log (Risks, Assumptions, Issues, Decisions) for a technical program in a SaaS delivery organization.
- Determine which RAID task the user needs (see Task detection), execute it, and produce a structured output ready for use.

---

## Task detection

**Heads Up first.** Heads Up (the Initiative Risk Ledger) is the shared risk ledger for TPMO initiatives. Before picking a task below:

- If the request names Heads Up, the Initiative Risk Ledger, a Heads Up link, or a risk ID like `R-0042`, do not ask; hand over. Reading or summarizing its risks: `tpm-heads-up-read`. Adding, changing or closing risks: `tpm-heads-up-write`. Enrolling an initiative, getting a capability ledger, or moving a RAID log into Heads Up: `tpm-heads-up-onboarding`.
- If it is clearly a standalone log (a RAID log in a named doc or sheet, a pasted RAID table, or a program with no TPMO initiative), continue here as a standalone log.
- Otherwise ask once: **"Do you want this in Heads Up, the shared risk ledger for TPMO initiatives, or as a standalone RAID log?"** Heads Up: hand over as above. Standalone: continue here.

Identify the user's intent from their request and execute the matching task:

| If the user wants to… | Execute |
| --- | --- |
| Start a RAID log for a new program | → Task 1: Generate initial RAID log |
| Review, clean up, or prioritize an existing log | → Task 2: Triage existing RAID log |
| Create a mitigation plan for a specific risk | → Task 3: Draft risk mitigation plan |
| Summarize the RAID log for a status report | → Task 4: Status report summary |
| Close out a program's RAID log | → Task 5: Program close-out summary |

It also answers requests such as "update RAID log", "triage risks", "review the RAID log", "what risks to log", "summarize RAID for status report".

A full program status report goes to `tpm-status-report`; Task 4 here writes only the RAID summary to paste into it.

---

## Prerequisites

- The program context for the task: for a new log, the program name, objective, target delivery date, key milestones, teams and stakeholders, known dependencies (internal and external), technology stack or key technical components, and known constraints or concerns; for triage or a summary, the current RAID log.
- Node 26 or newer to run `scripts/check_raid.ts`; without it, check the log by hand against the same rules and say so.
- A work folder `$WORK` for `raid.json` and the report: a new temporary folder (for example from `mktemp -d`), never inside the skill folder.
- Optional: the Google Drive MCP, to save a Google Doc after the user accepts the offer (see **Write gate**).

## Reference material

- [`references/raid_references.md`](references/raid_references.md): category definitions, entry schemas, the Probability × Impact **Risk Priority Matrix**, the escalation criteria, operating practices, and the JSON shape `check_raid.ts` reads. Load it before Tasks 1, 2, 3 and 5.
- [`references/task_steps.md`](references/task_steps.md): the full steps for each task and how to run `check_raid.ts`. Read the task's section before running it.
- [`references/process-reference.md`](references/process-reference.md): human-oriented prompt templates, failure modes and changelog.

## Available Scripts

| Script | Purpose |
| --- | --- |
| [`scripts/check_raid.ts`](scripts/check_raid.ts) | Checks a RAID log saved as JSON for missing owners and dates, TBD values, priorities that do not match the matrix, unflagged P1s with no plan, stale items and overdue assumptions, and counts entries |
| `scripts/package.json`, `scripts/tsconfig.json` | Module marker and strict TypeScript settings |

---

## Instructions

1. Match the request to a task using Task detection, then read that task's section in [`references/task_steps.md`](references/task_steps.md) and run it.
2. **Check the log with `check_raid.ts`** in Tasks 1, 2 and 5, and in Task 4 when the log has real size (a dozen entries or more, or any log read from a doc or sheet): write it once to `$WORK/raid.json` in the shape in `raid_references.md`, then run `node <skill-dir>/scripts/check_raid.ts --log "$WORK/raid.json" --today <YYYY-MM-DD> --out "$WORK/raid_check.json"` and read `findings` and `counts`. What each check covers: [task_steps.md](references/task_steps.md#checking-the-log-with-check_raidts).
3. **Task 1: Generate initial RAID log.** Ask for the artifact format (Confluence wiki page, Google Doc, or Markdown file) if not given, and wait. Draft 5–8 Risks and 3–5 Assumptions with priority from the matrix, log known Decisions, and produce four RAID tables. Self-check the draft with `check_raid.ts` and fix every finding, then add "Top 3 items to act on this week" and deliver in the chosen format.
4. **Task 2: Triage existing RAID log.** Run `check_raid.ts` first; its findings answer the escalation, completeness, stale-item, assumption-validation and priority checks (steps 1–3, 5, 6). Recommend Risk → Issue promotions from context, then output the categorized findings and a prioritized action list with suggested owners.
5. **Task 3: Draft risk mitigation plan.** Write 3–4 concrete actions with owners and sequencing, a contingency plan, an escalation trigger and a target date, as one Risk entry ready to paste.
6. **Task 4: Status report summary.** Write 3–5 sentences that lead with the most critical named items and flag what needs executive attention, then one count line (from `counts` for a log of real size).
7. **Task 5: Program close-out summary.** Take the totals and the risk-to-issue ratio from `counts`, then summarize mitigated P1/P2 risks, invalidated assumptions and their impact, and 3–5 lessons tied to specific entries.

## Write gate

Writes to **Google Drive** only when the user accepts the offer: in Task 1 step 8, create the Google Doc with the Google Drive MCP `create_file` tool (Claude Code: `mcp__google-drive__create_file`; Cursor: the same tool name on the Google Drive MCP server) after the user confirms. Take parameter names from the tool schema in the host's tool list. If the Google Drive MCP server is not connected, do not offer; output the content to paste. Confluence and Markdown output are never written by the skill; the user creates or saves them.

## Escalation criteria

Refer to `references/raid_references.md` § Escalation Criteria for the full list.

Flag P1 items with no mitigation plan for escalation automatically.

---

## Examples

**Example 1: Standalone log**

- Request: "Create a RAID log for the Atlas program from this charter."
- Result: Asks whether it is for Heads Up or standalone, then produces the RAID tables with owners, dates and escalation flags.

**Example 2: Triage a sheet-sized log**

- Request: "Triage our RAID log" with 30 entries pasted from a sheet.
- Result: Writes the log to `raid.json`, runs `check_raid.ts`, and reports the unflagged P1s, stale items, overdue assumptions and mismatched priorities with an action list.

**Example 3: Heads Up hand-off**

- Request: "Add this risk to Heads Up."
- Result: Does not run here. Hands over to `tpm-heads-up-write`.

## Quality rules

Apply these rules to every output you produce:

1. Every Risk/Issue has a **named individual** as owner — never a team name
2. Every open item has a **concrete target date** — never "TBD"
3. Priority is **derived** from Probability × Impact — never assigned by gut feel
4. Decision entries capture **rationale and options considered**, not just the choice
5. Invalidated assumptions are **immediately converted** to a Risk or Issue
6. P1 items with no mitigation plan are **automatically escalation-flagged**
7. Mitigations describe **specific actions** — "monitor closely" is not acceptable
8. The escalation flag is `Yes` **only** on items that meet at least one escalation criterion in `references/raid_references.md` — never as a general priority marker

---

## Troubleshooting

- **The intent is unclear:** ask one clarifying question: **"Are you starting a new RAID log, updating an existing one, or preparing a summary?"**
- **It is unclear whether the log belongs in Heads Up:** ask once, as in Task detection, and hand over if they say Heads Up.
- **The Google Drive MCP server is not connected:** do not offer to create the Google Doc; output the content in a fenced block to paste (**Write gate**).
- **The Confluence space key or parent page title is unknown:** ask for them before outputting the page content (Task 1 step 8).
- **`check_raid.ts` exits 2:** the message names the bad flag, field or date; fix `raid.json` and run it again. Without Node, check the log by hand against the same rules and say so.
- **Source data is missing or an entry fails validation:** list the entries that lack an owner, date or rating, validate each entry before adding it, and ask the user rather than inventing values.

## Limitations

- It handles a standalone RAID log; risks in Heads Up are read, drafted and enrolled with `tpm-heads-up-read`, `tpm-heads-up-write` and `tpm-heads-up-onboarding`.
- It writes only a Google Doc, and only after the user accepts the offer; Confluence and Markdown output are never written by the skill.
- Entries come from the context the user supplied; owners are named individuals and dates are concrete, so missing ones are asked for, not invented.
- `check_raid.ts` checks fields, not meaning: a team name as owner, a vague mitigation, or a risk that has already happened is still the agent's call.

---

## Related skills

- **`tpm-heads-up-read`**, **`tpm-heads-up-write`** and **`tpm-heads-up-onboarding`** — for risks in Heads Up (the Initiative Risk Ledger) instead of a standalone log; when to hand over is in [Task Detection](#task-detection). See [`../tpm-heads-up-read/SKILL.md`](../tpm-heads-up-read/SKILL.md), [`../tpm-heads-up-write/SKILL.md`](../tpm-heads-up-write/SKILL.md) and [`../tpm-heads-up-onboarding/SKILL.md`](../tpm-heads-up-onboarding/SKILL.md)
- **`tpm-program-plan`** — RAID log receives assumptions, risks, and decisions seeded during program planning; see [`../tpm-program-plan/SKILL.md`](../tpm-program-plan/SKILL.md)
- **`tpm-status-report`** — RAID items feed into status report risk summaries; see [`../tpm-status-report/SKILL.md`](../tpm-status-report/SKILL.md)
- **`tpm-consensus`** — poll multiple analyses on risk prioritization or decision quality before logging; see [`../tpm-consensus/SKILL.md`](../tpm-consensus/SKILL.md)
- **`tpm-debate`** — promote debate open questions to Issues/Assumptions and disagreements to pending Decisions; see [`../tpm-debate/SKILL.md`](../tpm-debate/SKILL.md)
- **`tpm-monday-board-launch-report`** — past-due or stuck launch-board items may become RAID risks or actions; see [`../tpm-monday-board-launch-report/SKILL.md`](../tpm-monday-board-launch-report/SKILL.md)
