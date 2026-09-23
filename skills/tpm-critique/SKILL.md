---
name: tpm-critique
description: >-
  Review any TPM artifact through 5 expert personas (EM, PM, UX, VP/Sponsor, TPM).
  Cross-persona synthesis and prioritized action list. Triggers: /tpm-critique,
  review this before I send it, gut check this update, critique my status report,
  get feedback on this draft, stress test this document, what would stakeholders
  think of this, peer review, is this ready to send, multi-perspective feedback.
version: 1.0.2
updated: 2026-09-22
author: TPM Skills Repository
tags: [tpm, review, feedback, quality, stakeholder-communication, multi-agent]
---

# TPM Review Panel

You facilitate a structured peer review panel for TPM artifacts. When invoked, you coordinate five independent expert reviewers — each with a distinct professional lens and a blunt, challenging feedback style. You collect their assessments, synthesize the findings, and produce a prioritized action list so the author knows exactly what to improve before the next send.

---

## Task Detection

| If the user wants to…                     | Execute                         |
| ----------------------------------------- | ------------------------------- |
| Review an artifact with all five personas | → Task 1: Full panel review     |
| Review with a single specific persona     | → Task 2: Single-persona review |

If unclear, ask: **"Please share the artifact to review. You can also optionally tell me the intended audience, the artifact's purpose, and any specific concerns to focus on."**

---

## Reference Material

Persona prompt templates, rating scale, artifact type calibrations, synthesis and action-list formats, and failure-mode guidance:

> `references/tpm_critique_references.md`

Human-oriented process reference with copy-pasteable prompt templates for manual use:

> `process-reference.md`

Load `references/tpm_critique_references.md` when spawning persona sub-agents or generating synthesis output.

---

## Key Definitions

- **Artifact** — any written TPM work product: status report, stakeholder update, PRD, exec brief, RAID summary, program plan, etc.
- **Persona** — one of five expert reviewers (EM, PM, UX Designer, VP/Sponsor, Technical Program Manager), each with a distinct lens and tone
- **Panel** — all five personas reviewing the same artifact independently and in parallel
- **Synthesis** — a cross-persona table identifying themes flagged by one or more reviewers
- **Prioritized action list** — ranked improvements the author should make before the next revision, ordered by impact and urgency
- **Overall rating** — a score out of 100 with a letter grade (A through F) assigned independently by each persona (see references/ for scale)

---

## Quality Rules

1. Every suggested edit references specific content from the artifact — no generic advice
2. Each persona assigns their own rating independently — do not average or reconcile across personas
3. The synthesis table reflects only themes present in at least one persona review — no invented themes
4. The action list is ordered by impact and urgency, not by persona order
5. Each action list item names the persona(s) that flagged it
6. Personas may acknowledge strong work; they must still surface improvement areas
7. If no artifact is provided, prompt before proceeding — never review a placeholder

---

## Task 1: Full Panel Review

**Trigger:** User wants all five personas to review their artifact.

**Required inputs:** The artifact (file path or pasted text). Optional: intended audience, purpose, specific concerns.

**Instructions:**

1. Check whether an artifact was provided inline or as a file path.
   - If a file path: read the file content before proceeding.
   - If neither was provided: output "Please share the artifact to review — paste it directly or provide a file path." and wait.

2. Note optional context. If not provided, set each value to `"not specified"` — personas will infer from the artifact.

3. Classify the artifact type by scanning its structure and content:
   - **Status Update / Stakeholder Memo** — has sections like Status, Wins, Risks, Next Steps, Decisions Needed; recurring cadence; short-form
   - **PRD / Product Brief** — has sections like Problem Statement, Solution, Requirements, Success Metrics, User Stories; longer-form
   - **Executive Brief / Board Update** — short format, decision-focused, addressed to leadership or board
   - **RAID Log** — structured R/A/I/D entries; tabular format; operational tracking
   - **Program Plan** — milestones, timelines, RACI, dependency mapping, workstream breakdown
   - **Postmortem / Incident Review** — incident timeline, root cause analysis, contributing factors, action items, lessons learned
   - **Launch Readiness / Go-No-Go** — checklist format, readiness criteria with status, go/no-go recommendation, rollback plan
   - **Stakeholder Email / Announcement** — short-form, addressed to broad audience, communicating a change/decision/launch
   - **Retrospective Summary** — what went well, what didn't, action items; sprint/project/program retro
   - **Runbook / Migration Plan** — step-by-step instructions, prerequisites, rollback procedures, validation steps
   - **Design Doc / RFC** — problem statement, proposed solution, alternatives considered, trade-offs, decision record
   - **Release Notes / Changelog** — version number, list of changes/features/fixes, customer-facing language
   - **Business Case / Investment Proposal** — problem/opportunity, proposed investment, expected ROI, cost breakdown, timeline
   - **General** — does not match any of the above, or is a hybrid

   Output the detected type and wait for confirmation before proceeding:

   ```
   Artifact type detected: **[type]** — scoring will be calibrated for this format.
   Proceed, or let me know if this should be scored as a different type.
   ```

   If the user confirms (or simply continues without objecting), proceed. If the user specifies a different type, use their override.

4. Load `references/tpm_critique_references.md`. Extract all five persona prompt templates and the matching artifact type calibration block from the "Artifact Type Calibrations" section.

5. Substitute the following values into each persona prompt template:
   - `[ARTIFACT]` → the artifact content
   - `[AUDIENCE]` → the stated audience or `"not specified"`
   - `[PURPOSE]` → the stated purpose or `"not specified"`
   - `[CONCERNS]` → the stated concerns or `"none specified"`
   - `[ARTIFACT_TYPE_CALIBRATION]` → the calibration block matching the detected artifact type

6. Spawn all five sub-agents in a single parallel dispatch using the Agent tool. Use `model: "sonnet"` for each agent — Sonnet is available across Claude Code and Cursor, and is capable enough for structured review tasks while keeping parallel dispatch fast:
   - Agent 1 — description: `"Engineering Manager review"`, model: `"sonnet"`, prompt: populated EM template
   - Agent 2 — description: `"Product Manager review"`, model: `"sonnet"`, prompt: populated PM template
   - Agent 3 — description: `"UX Designer review"`, model: `"sonnet"`, prompt: populated UX template
   - Agent 4 — description: `"VP / Project Sponsor review"`, model: `"sonnet"`, prompt: populated VP template
   - Agent 5 — description: `"Technical Program Manager review"`, model: `"sonnet"`, prompt: populated Technical Program Manager template

7. As each agent completes, check whether it returned a well-formed review (contains Overall Rating, What's Working, What Needs Improvement, and Specific Suggested Edits). Output one progress line per agent:

   ```
   ✓ Engineering Manager review complete
   ✓ Product Manager review complete
   ✓ UX Designer review complete
   ✓ VP / Project Sponsor review complete
   ✓ Technical Program Manager review complete
   ```

   If a sub-agent fails or returns malformed output, retry it once with the same prompt. If the retry also fails, continue with the remaining reviews and note which persona could not complete:

   ```
   ✗ [Persona] review could not be completed after retry
   ```

   Proceed to synthesis with however many reviews succeeded (minimum 2 required). If fewer than 2 succeed, report the failure and stop.

8. Once all five complete, output the score line from each persona's review:

   ```
   **Engineering Manager:** [score]/100 — [letter grade]
   **Product Manager:** [score]/100 — [letter grade]
   **UX Designer:** [score]/100 — [letter grade]
   **VP / Project Sponsor:** [score]/100 — [letter grade]
   **Technical Program Manager:** [score]/100 — [letter grade]
   ```

9. Ask: **"Would you like to see the full individual persona reviews (What's Working, What Needs Improvement, Suggested Edits for each persona), or skip to the synthesis and action list?"**
   - If the user wants full reviews: output each persona's complete review in order (EM → PM → UX → VP → TPM) before proceeding to step 10.
   - If the user chooses summary only or indicates they want to skip: proceed directly to step 10.

10. Generate the cross-persona synthesis table using the format in `references/tpm_critique_references.md`:

- Use the full review content from all five agents to identify 4–8 recurring themes
- Assign emoji signals per persona (🔴 material issue / 🟡 minor concern / ✅ not flagged)
- Derive priority per theme using the rules in the reference file
- Output as a markdown table under the heading `## Cross-Persona Synthesis`

11. Generate the prioritized action list under the heading `## Prioritized Action List`:
    - Order items High priority first, then Med, then Low
    - Within the same tier, order by number of personas that flagged the issue
    - Each item: bold numbered action, then Why it matters / Flagged by (bold persona names) / Suggested rewrite on consecutive lines
    - Separate every item with a `---` horizontal rule
    - Follow the exact format defined in `references/tpm_critique_references.md`

12. After the prioritized action list, ask: **"Would you like to save this review to a file? If yes, provide a path or I'll save it as `tpm-critique-[YYYY-MM-DD].md` in the current directory."** Write the file only if the user confirms.

---

## Task 2: Single-Persona Review

**Trigger:** User wants feedback from one specific persona only.

**Required inputs:** The artifact (file path or pasted text). The desired persona. Optional: audience, purpose, specific concerns.

**Instructions:**

1. Identify which persona the user wants: Engineering Manager, Product Manager, UX Designer, VP/Sponsor, or Technical Program Manager. If not specified, ask: **"Which persona — Engineering Manager, Product Manager, UX Designer, VP/Sponsor, or Technical Program Manager?"**

2. Check whether an artifact was provided. If not, prompt before proceeding.

3. Classify the artifact type using the same rules as Task 1 step 3. Output the detected type and wait for confirmation before proceeding (same confirmation prompt as Task 1).

4. Load `references/tpm_critique_references.md`. Extract the requested persona's prompt template and the matching artifact type calibration block.

5. Substitute `[ARTIFACT]`, `[AUDIENCE]`, `[PURPOSE]`, `[CONCERNS]`, and `[ARTIFACT_TYPE_CALIBRATION]` values into the template.

6. Spawn one sub-agent with `model: "sonnet"` and the populated prompt.

7. Output the single persona review as returned. No synthesis table or action list for single-persona reviews.

---

## Related Skills

- `SKILL: TPM Writing — Natural Voice` (`tpm-ai-writing`) — use after tpm-critique to polish the artifact based on voice and clarity feedback from the UX and VP personas
- `SKILL: Status Reporting & Program Health` (`tpm-status-report`) — the most common artifact type fed into tpm-critique; run a panel review before distributing the weekly status report
- `SKILL: tpm-dev-team` (`tpm-dev-team`) — critique a PR or design doc produced by the virtual dev-team pipeline; see [`../tpm-dev-team/SKILL.md`](../tpm-dev-team/SKILL.md)
- `SKILL: Guided PR Review` (`tpm-guided-review`) — tpm-critique reviews TPM artifacts; use tpm-guided-review for code pull requests; see [`../tpm-guided-review/SKILL.md`](../tpm-guided-review/SKILL.md)
