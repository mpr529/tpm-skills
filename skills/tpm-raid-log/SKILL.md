---
name: tpm-raid-log
description: >-
  Triggers: "create a RAID log", "update RAID log", "triage risks", "review the RAID log", "what
  risks to log", "summarize RAID for status report", "/tpm-raid-log". Creates, populates,
  triages, or summarizes a RAID log for a technical program. Use when starting a new program,
  running a weekly program sync, preparing a status report, or closing out a program, or for any
  request to manage program risks, assumptions, issues, or decisions. Not for: drafting the full
  weekly status report (use tpm-status-report).
version: 1.4.3
updated: 2026-11-24
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm, program-management, risk, saas, cross-cutting]
  version: "1.4.3"
  updated: "2026-11-24"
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

---

## Prerequisites

- The program context for the task: for a new log, the program name, objective, target delivery date, key milestones, teams and stakeholders, known dependencies (internal and external), technology stack or key technical components, and known constraints or concerns; for triage or a summary, the current RAID log.
- Optional: the Google Drive MCP, to save a Google Doc after the user accepts the offer (see **Write gate**).

---

## Reference material

Detailed definitions, full entry schemas, the priority matrix, escalation criteria, and operationalizing guidance are in:

[`references/raid_references.md`](references/raid_references.md)

It is the canonical source for the entry schemas, the Probability × Impact priority matrix, and the escalation criteria. Load it before Tasks 1, 2, and 3; those tasks depend on it.

Human-oriented process reference (prompt templates, failure modes): [`process-reference.md`](references/process-reference.md)

---

## Examples

**Example 1: Standalone log**

- Request: "Create a RAID log for the Atlas program from this charter."
- Result: Asks whether it is for Heads Up or standalone, then produces the RAID tables with owners, dates and escalation flags.

**Example 2: Heads Up hand-off**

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

## Write gate

Writes to **Google Drive** only when the user accepts the offer: in Task 1 step 7, create the Google Doc with the Google Drive MCP `create_file` tool (Claude Code: `mcp__google-drive__create_file`; Cursor: the same tool name on the Google Drive MCP server) after the user confirms. Take parameter names from the tool schema in the host's tool list. If the Google Drive MCP server is not connected, do not offer; output the content to paste. Confluence and Markdown output are never written by the skill; the user creates or saves them.

---

## Escalation criteria

Refer to `references/raid_references.md` § Escalation Criteria for the full list.

Flag P1 items with no mitigation plan for escalation automatically.

---

## Instructions

1. Match the request to a task using Task detection.
2. Run that task section below; each task section is self-contained.

## Task 1: Generate Initial RAID Log

**Trigger:** User is starting a new program and needs an initial RAID log.

**Required inputs:** the program context listed under Prerequisites; ask for what is missing. Also the **preferred artifact format** (Confluence wiki page, Google Doc, or Markdown file); if it was not given up front, ask in step 1.

**Instructions:**

1. If the preferred artifact format was not included in the initial request, ask: **"Where would you like this RAID log saved? Options: (1) Confluence wiki page, (2) Google Doc, or (3) Markdown file."** Wait for the response before proceeding.
2. Generate 5–8 Risks spanning Schedule, Scope, Technical, Dependency, and Resource categories. For each: assign Probability, Impact, priority from the **Risk Priority Matrix** in `references/raid_references.md`, and a specific mitigation approach.
3. Generate 3–5 Assumptions embedded in the plan that require validation. For each: suggest a validation method and a target validation date relative to the program timeline.
4. Log any Decisions already described in the context.
5. Produce four RAID tables — one per category — using the schema in `references/raid_references.md`.
6. After the tables, add a brief **"Top 3 items to act on this week"** section calling out the highest-priority items requiring immediate owner assignment.
7. Deliver the artifact in the format chosen in step 1:
   - **Confluence wiki page:** Format all tables using Confluence wiki markup (pipe-delimited table syntax). If the Confluence space key or parent page title is not known, ask for them. Output the complete page content in a fenced `confluence-wiki` code block and instruct the user to create a new Confluence page with that content.
   - **Google Doc:** Format the log with document-style headings (H1 for the RAID log title, H2 for each RAID category). If the Google Drive MCP `create_file` tool is available in the current session, offer to create the Google Doc (see **Write gate**); otherwise output the full content in a fenced code block for the user to paste into a new Google Doc.
   - **Markdown file:** Output the full RAID log as a single fenced markdown block. Suggest a filename using the convention `raid-log-[program-name]-[YYYY-MM-DD].md`, ready to save locally or commit to a repository.

---

## Task 2: Triage Existing RAID Log

**Trigger:** User wants to review, clean up, or prioritize an existing log.

**Required inputs:** The current RAID log. Optionally: a program context update (recent events, milestone changes, team updates).

**Instructions:**

1. **Escalation review:** Identify any items meeting the **Escalation Criteria** in `references/raid_references.md`. Flag them explicitly.
2. **Completeness check:** Identify any items missing an owner, target date, or mitigation plan. List them.
3. **Stale item check:** Flag any open items with no update in 2+ weeks.
4. **Risk → Issue promotion:** Identify any risks that appear to have already materialized based on context. Recommend promotion to Issue.
5. **Assumption validation check:** Identify any assumptions past their validation date that remain Unvalidated.
6. **Priority re-assessment:** If a program context update was provided, identify any risks whose probability may have increased, and re-derive their priority from the **Risk Priority Matrix**.
7. Output a triage summary with each finding categorized, followed by a prioritized action list with suggested owners.

---

## Task 3: Draft Risk Mitigation Plan

**Trigger:** User needs a structured mitigation plan for a specific risk.

**Required inputs:** Risk description, program context, any known constraints on mitigation options.

**Instructions:**

1. Produce 3–4 concrete mitigation actions with suggested owners and sequencing.
2. Define a contingency plan for if the risk materializes despite mitigation.
3. Recommend a specific escalation trigger (the condition that should prompt escalation).
4. Suggest a target resolution date based on the program timeline.
5. Format the output as a complete RAID Risk entry using the **Risk entry** schema in `references/raid_references.md` (load it if you have not), with priority derived from the **Risk Priority Matrix**, ready to paste into the log.

---

## Task 4: Status Report Summary

**Trigger:** User needs a RAID summary for inclusion in a weekly program status report.

**Required inputs:** The current RAID log (or escalation-flagged items only).

**Instructions:**

1. Write a 3–5 sentence prose summary of RAID log health, suitable for a senior engineering and product audience.
2. Lead with the most critical items. Name specific risks or issues — do not use generic language.
3. Flag any items requiring executive attention.
4. Do not reproduce the full log — summarize and signal.
5. Append a one-line count: e.g. "RAID log: 4 open risks (1 P1, 2 P2), 2 open issues, 3 unvalidated assumptions, 6 logged decisions."

---

## Task 5: Program Close-Out Summary

**Trigger:** User is closing out a completed program and needs a RAID retrospective.

**Required inputs:** Full RAID log history and a brief program summary.

**Instructions:**

1. Produce total counts: Risks logged, Issues logged, Assumptions logged, Decisions logged.
2. Calculate: how many risks materialized into issues (as a ratio).
3. Summarize which P1/P2 risks were successfully mitigated and how.
4. Identify which assumptions were invalidated and what the downstream impact was.
5. Extract 3–5 lessons for future programs, grounded in specific RAID entries — not generic advice.
6. Format as a close-out summary document suitable for inclusion in a retrospective.

---

## Troubleshooting

- **The intent is unclear:** ask one clarifying question: **"Are you starting a new RAID log, updating an existing one, or preparing a summary?"**
- **It is unclear whether the log belongs in Heads Up:** ask once, as in Task detection, and hand over if they say Heads Up.
- **The Google Drive MCP server is not connected:** do not offer to create the Google Doc; output the content in a fenced block to paste (**Write gate**).
- **The Confluence space key or parent page title is unknown:** ask for them before outputting the page content (Task 1 step 7).

## Limitations

- It handles a standalone RAID log; risks in Heads Up are read, drafted and enrolled with `tpm-heads-up-read`, `tpm-heads-up-write` and `tpm-heads-up-onboarding`.
- It writes only a Google Doc, and only after the user accepts the offer; Confluence and Markdown output are never written by the skill.
- Entries come from the context the user supplied; owners are named individuals and dates are concrete, so missing ones are asked for, not invented.

---

## Related skills

- **`tpm-heads-up-read`**, **`tpm-heads-up-write`** and **`tpm-heads-up-onboarding`** — for risks in Heads Up (the Initiative Risk Ledger) instead of a standalone log; when to hand over is in [Task Detection](#task-detection). See [`../tpm-heads-up-read/SKILL.md`](../tpm-heads-up-read/SKILL.md), [`../tpm-heads-up-write/SKILL.md`](../tpm-heads-up-write/SKILL.md) and [`../tpm-heads-up-onboarding/SKILL.md`](../tpm-heads-up-onboarding/SKILL.md)
- **`tpm-program-plan`** — RAID log receives assumptions, risks, and decisions seeded during program planning; see [`../tpm-program-plan/SKILL.md`](../tpm-program-plan/SKILL.md)
- **`tpm-status-report`** — RAID items feed into status report risk summaries; see [`../tpm-status-report/SKILL.md`](../tpm-status-report/SKILL.md)
- **`tpm-consensus`** — poll multiple analyses on risk prioritization or decision quality before logging; see [`../tpm-consensus/SKILL.md`](../tpm-consensus/SKILL.md)
- **`tpm-debate`** — promote debate open questions to Issues/Assumptions and disagreements to pending Decisions; see [`../tpm-debate/SKILL.md`](../tpm-debate/SKILL.md)
- **`tpm-monday-board-launch-report`** — past-due or stuck launch-board items may become RAID risks or actions; see [`../tpm-monday-board-launch-report/SKILL.md`](../tpm-monday-board-launch-report/SKILL.md)
