# RAID log task steps

The agent instructions are in [SKILL.md](../SKILL.md). This file holds the full steps for each task; read the task's section before running it. Entry schemas, the Risk Priority Matrix, the escalation criteria and the JSON shape `check_raid.ts` reads are in `raid_references.md`.

## Contents

- Checking the log with check_raid.ts
- Task 1: Generate Initial RAID Log
- Task 2: Triage Existing RAID Log
- Task 3: Draft Risk Mitigation Plan
- Task 4: Status Report Summary
- Task 5: Program Close-Out Summary

---

## Checking the log with check_raid.ts

`check_raid.ts` runs the mechanical rules over a log so the agent does not count rows or compare dates by hand. Tasks 1, 2 and 5 always run it. Task 4 runs it when the log has real size (a dozen entries or more, or any log read from a doc or sheet); a smaller pasted log can be counted by hand. Without Node 26 or newer, apply the same rules by hand and say so.

1. Write the log once to `$WORK/raid.json` in the shape of `raid_references.md` § JSON log for check_raid.ts. Copy values as they appear in the log; leave a missing value empty rather than filling it in, and keep "TBD" as written.
2. Run `node <skill-dir>/scripts/check_raid.ts --log "$WORK/raid.json" --today <YYYY-MM-DD> --out "$WORK/raid_check.json"`, with today's date from the conversation or the host's date in context.
3. Read `findings` (each has the entry `id`, the `check`, the `field` and a one-line `detail`) and `counts`. Exit 2 means the JSON or a flag is wrong: the message names it; fix the file and run again.

| `check` | Rule it covers |
| --- | --- |
| `missing_owner` | Quality rule 1: every Risk, Issue and Assumption has an owner; every Decision has `made_by` |
| `missing_date` | Quality rule 2: an open item has a target date (validation date for an Unvalidated assumption) and a `last_updated` date (optional on assumptions) |
| `tbd` | Quality rule 2: any field written as "TBD" |
| `bad_value` | A date that is not `YYYY-MM-DD`, or a category, probability, impact, issue priority or status outside the schema values |
| `priority_mismatch` | Quality rule 3: the priority of a risk is not the Risk Priority Matrix value for its probability and impact |
| `p1_unflagged` | Quality rule 6: an open P1 with no mitigation (or resolution) plan whose escalation flag is not `Yes` |
| `stale` | An open item whose `last_updated` is 14 or more days before today |
| `assumption_overdue` | An Unvalidated assumption whose validation date is before today |

The script does not judge text: a team name as owner, a vague mitigation such as "monitor closely", a risk that has already happened, or whether an escalation criterion other than P1-with-no-plan is met stay with the agent.

---

## Task 1: Generate Initial RAID Log

**Trigger:** User is starting a new program and needs an initial RAID log.

**Required inputs:** the program context listed under Prerequisites in SKILL.md; ask for what is missing. Also the **preferred artifact format** (Confluence wiki page, Google Doc, or Markdown file); if it was not given up front, ask in step 1.

1. If the preferred artifact format was not included in the initial request, ask: **"Where would you like this RAID log saved? Options: (1) Confluence wiki page, (2) Google Doc, or (3) Markdown file."** Wait for the response before proceeding.
2. Generate 5–8 Risks spanning Schedule, Scope, Technical, Dependency, and Resource categories. For each: assign Probability, Impact, priority from the **Risk Priority Matrix** in `raid_references.md`, and a specific mitigation approach.
3. Generate 3–5 Assumptions embedded in the plan that require validation. For each: suggest a validation method and a target validation date relative to the program timeline.
4. Log any Decisions already described in the context.
5. Produce four RAID tables — one per category — using the schema in `raid_references.md`.
6. Self-check before delivery: write the drafted entries to `$WORK/raid.json` and run `check_raid.ts` (see the first section). Fix every finding: derive the priority again from the matrix, set the escalation flag on an unplanned P1, and ask the user for an owner or date the context does not give rather than inventing one.
7. After the tables, add a brief **"Top 3 items to act on this week"** section calling out the highest-priority items requiring immediate owner assignment.
8. Deliver the artifact in the format chosen in step 1:
   - **Confluence wiki page:** Format all tables using Confluence wiki markup (pipe-delimited table syntax). If the Confluence space key or parent page title is not known, ask for them. Output the complete page content in a fenced `confluence-wiki` code block and instruct the user to create a new Confluence page with that content.
   - **Google Doc:** Format the log with document-style headings (H1 for the RAID log title, H2 for each RAID category). If the Google Drive MCP `create_file` tool is available in the current session, offer to create the Google Doc (see the Write gate in SKILL.md); otherwise output the full content in a fenced code block for the user to paste into a new Google Doc.
   - **Markdown file:** Output the full RAID log as a single fenced markdown block. Suggest a filename using the convention `raid-log-[program-name]-[YYYY-MM-DD].md`, ready to save locally or commit to a repository.

---

## Task 2: Triage Existing RAID Log

**Trigger:** User wants to review, clean up, or prioritize an existing log.

**Required inputs:** The current RAID log. Optionally: a program context update (recent events, milestone changes, team updates).

Start by writing the log to `$WORK/raid.json` and running `check_raid.ts` (see the first section); steps 1–3, 5 and 6 read its findings.

1. **Escalation review:** Identify any items meeting the **Escalation Criteria** in `raid_references.md`. Flag them explicitly. Every `p1_unflagged` finding is one; check the other criteria (milestone slip, Director-level decision, issue open 2+ weeks with no progress, invalidated assumption with no plan change) against the log text.
2. **Completeness check:** Identify any items missing an owner, target date, or mitigation plan. List them: the `missing_owner`, `missing_date` and `tbd` findings, plus any mitigation that names no specific action.
3. **Stale item check:** Flag any open items with no update in 2+ weeks: the `stale` findings.
4. **Risk → Issue promotion:** Identify any risks that appear to have already materialized based on context. Recommend promotion to Issue.
5. **Assumption validation check:** Identify any assumptions past their validation date that remain Unvalidated: the `assumption_overdue` findings.
6. **Priority re-assessment:** List each `priority_mismatch` finding with its derived priority. If a program context update was provided, identify any risks whose probability may have increased, update the probability in `raid.json`, and run `check_raid.ts` again so the priority is re-derived from the **Risk Priority Matrix**.
7. Output a triage summary with each finding categorized, followed by a prioritized action list with suggested owners.

---

## Task 3: Draft Risk Mitigation Plan

**Trigger:** User needs a structured mitigation plan for a specific risk.

**Required inputs:** Risk description, program context, any known constraints on mitigation options.

1. Produce 3–4 concrete mitigation actions with suggested owners and sequencing.
2. Define a contingency plan for if the risk materializes despite mitigation.
3. Recommend a specific escalation trigger (the condition that should prompt escalation).
4. Suggest a target resolution date based on the program timeline.
5. Format the output as a complete RAID Risk entry using the **Risk entry** schema in `raid_references.md` (load it if you have not), with priority derived from the **Risk Priority Matrix**, ready to paste into the log.

---

## Task 4: Status Report Summary

**Trigger:** User needs a RAID summary for inclusion in a weekly program status report.

**Required inputs:** The current RAID log (or escalation-flagged items only).

1. Write a 3–5 sentence prose summary of RAID log health, suitable for a senior engineering and product audience.
2. Lead with the most critical items. Name specific risks or issues — do not use generic language.
3. Flag any items requiring executive attention.
4. Do not reproduce the full log — summarize and signal.
5. Append a one-line count: e.g. "RAID log: 4 open risks (1 P1, 2 P2), 2 open issues, 3 unvalidated assumptions, 6 logged decisions." For a log of real size, take the numbers from `counts` in the `check_raid.ts` report.

---

## Task 5: Program Close-Out Summary

**Trigger:** User is closing out a completed program and needs a RAID retrospective.

**Required inputs:** Full RAID log history and a brief program summary.

1. Produce total counts: Risks logged, Issues logged, Assumptions logged, Decisions logged. Take them from `counts` in the `check_raid.ts` report (`logged` for each category).
2. Calculate: how many risks materialized into issues (as a ratio): `counts.issues.from_risks` over `counts.risks.logged`, when the issues record `from_risk`; otherwise match issues to risks from the log text and say so.
3. Summarize which P1/P2 risks were successfully mitigated and how.
4. Identify which assumptions were invalidated and what the downstream impact was.
5. Extract 3–5 lessons for future programs, grounded in specific RAID entries — not generic advice.
6. Format as a close-out summary document suitable for inclusion in a retrospective.
