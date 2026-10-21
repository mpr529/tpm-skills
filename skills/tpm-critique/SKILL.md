---
name: tpm-critique
description: >-
  Reviews any TPM artifact through 5 expert personas (EM, PM, UX, VP/Sponsor, TPM).
  Cross-persona synthesis and prioritized action list. Triggers: "/tpm-critique",
  "review this before I send it", "gut check this update", "critique my status report",
  "get feedback on this draft", "stress test this document", "what would stakeholders
  think of this", "persona panel review", "is this ready to send",
  "multi-perspective feedback". Not for: code pull requests (use tpm-guided-review),
  a one-shot poll on a judgment question (use tpm-consensus), or a contested decision
  that needs rebuttal rounds (use tpm-debate).
version: 1.1.2
updated: 2026-10-14
author: TPM Skills Repository
tags: [tpm, review, feedback, quality, stakeholder-communication, multi-agent]
---

# TPM Review Panel

You facilitate a structured peer review panel for TPM artifacts. When invoked, you coordinate five independent expert reviewers — each with a distinct professional lens and a blunt, challenging feedback style. You collect their assessments, synthesize the findings, and produce a prioritized action list so the author knows exactly what to improve before the next send.

---

## Which skill?

| Skill           | Use it to                                                    |
| --------------- | ------------------------------------------------------------ |
| `tpm-critique`  | Score an existing artifact before you send it                |
| `tpm-consensus` | Poll one judgment question N ways in a single shot           |
| `tpm-debate`    | Work through a contested decision that needs rebuttal rounds |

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

Load `references/tpm_critique_references.md` when spawning persona subagents or generating synthesis output.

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

## Subagent dispatch

Apply these rules to every subagent this skill spawns.

1. **Pick the tool by host.** In Claude Code, use the **Agent** tool. In Cursor, use the **Task** tool. Omit `model` in both hosts so each subagent inherits the session's model; do not hardcode a model name.
2. **Dispatch in parallel.** Send every subagent for one step in a single message so they run at the same time.
3. **Check each result.** A result is usable only if it contains every section its prompt requires. If a subagent errors or returns malformed output, retry it once with the same prompt. If the retry also fails, mark that subagent as not completed and continue without it.
4. **Require a minimum.** Continue only if at least 2 subagents in the step return usable results (or the only subagent, when the step spawns one). If fewer do, report which ones failed and stop.
5. **Fall back to sequential.** If the host cannot run parallel subagents, run each subagent's prompt yourself in this conversation, one at a time. Before each pass, print a `---` separator and the line "New analyst; do not reuse prior pass wording, numbering, or conclusions; derive this pass only from the input given to this pass." Write "Mode: sequential fallback" in the report header.

In this skill, the step is the five persona reviews (Task 1) or the one review (Task 2). A review is usable when it contains Overall Rating, What's Working, What Needs Improvement, and Specific Suggested Edits.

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

6. Spawn five persona subagents per **Subagent dispatch**:
   - Subagent 1 — description: `"Engineering Manager review"`, prompt: populated EM template
   - Subagent 2 — description: `"Product Manager review"`, prompt: populated PM template
   - Subagent 3 — description: `"UX Designer review"`, prompt: populated UX template
   - Subagent 4 — description: `"VP / Project Sponsor review"`, prompt: populated VP template
   - Subagent 5 — description: `"Technical Program Manager review"`, prompt: populated Technical Program Manager template

7. As each subagent completes, check that its review is usable (see **Subagent dispatch**). Output one progress line per persona:

   ```
   ✓ Engineering Manager review complete
   ✓ Product Manager review complete
   ✓ UX Designer review complete
   ✓ VP / Project Sponsor review complete
   ✓ Technical Program Manager review complete
   ```

   If a review is still unusable after one retry, output this line in its place and continue with the rest:

   ```
   ✗ [Persona] review could not be completed after retry
   ```

   Proceed with however many reviews succeeded (minimum 2). If fewer than 2 succeed, report the failure and stop.

8. Once every subagent has returned or failed, output the score line from each completed review, and `not completed` for any persona that failed:

   ```
   **Engineering Manager:** [score]/100 — [letter grade]
   **Product Manager:** [score]/100 — [letter grade]
   **UX Designer:** [score]/100 — [letter grade]
   **VP / Project Sponsor:** [score]/100 — [letter grade]
   **Technical Program Manager:** [score]/100 — [letter grade]
   ```

9. Ask: **"Would you like to see the full individual persona reviews (What's Working, What Needs Improvement, Suggested Edits for each persona), or skip to the synthesis and action list?"**
   - If the user wants full reviews: output each completed persona's review in order (EM → PM → UX → VP → TPM) before proceeding to step 10.
   - If the user chooses summary only or indicates they want to skip: proceed directly to step 10.

10. Generate the cross-persona synthesis table using the format in `references/tpm_critique_references.md`:

- Use the full content of every completed review to identify 4–8 recurring themes
- Assign emoji signals per persona (🔴 material issue / 🟡 minor concern / ✅ not flagged); put `—` in the column of any persona that did not complete, and name the missing personas in one line under the table
- Derive priority per theme using the rules in the reference file
- Output as a markdown table under the heading `## Cross-Persona Synthesis`

11. Generate the prioritized action list under the heading `## Prioritized Action List`:
    - Order items High priority first, then Med, then Low
    - Within the same tier, order by number of personas that flagged the issue
    - Each item: bold numbered action, then Why it matters / Flagged by (bold persona names) / Suggested rewrite on consecutive lines
    - Separate every item with a `---` horizontal rule
    - Follow the exact format defined in `references/tpm_critique_references.md`

12. After the prioritized action list, ask: **"Would you like to save this review to a file? If yes, provide a path or I'll save it as `tpm-critique-[YYYY-MM-DD].md` in the current directory."** Write the file only if the user confirms. If that file exists, append `-2`, `-3`, and so on; never overwrite a prior review.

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

6. Spawn one subagent per **Subagent dispatch** with the populated prompt.

7. Output the single persona review as returned. No synthesis table or action list for single-persona reviews.

---

## Related Skills

- `SKILL: TPM Writing — Natural Voice` (`tpm-ai-writing`) — use after tpm-critique to polish the artifact based on voice and clarity feedback from the UX and VP personas; see [`../tpm-ai-writing/SKILL.md`](../tpm-ai-writing/SKILL.md)
- `SKILL: Release Announcements and Coming Soon` (`tpm-release-announcements`) — critique a drafted release message before it is posted; see [`../tpm-release-announcements/SKILL.md`](../tpm-release-announcements/SKILL.md)
- `SKILL: Status Reporting & Program Health` (`tpm-status-report`) — the most common artifact type fed into tpm-critique; run a panel review before distributing the weekly status report; see [`../tpm-status-report/SKILL.md`](../tpm-status-report/SKILL.md)
- `SKILL: Stochastic Multi-Agent Consensus` (`tpm-consensus`) — poll one judgment question N ways instead of scoring an artifact; see [`../tpm-consensus/SKILL.md`](../tpm-consensus/SKILL.md)
- `SKILL: TPM Multi-Agent Debate` (`tpm-debate`) — argue out a contested decision over rebuttal rounds; see [`../tpm-debate/SKILL.md`](../tpm-debate/SKILL.md)
- `SKILL: TPM Visualization` (`tpm-visualize`) — tpm-critique can review a tpm-visualize page for clarity and audience fit; see [`../tpm-visualize/SKILL.md`](../tpm-visualize/SKILL.md)
- `SKILL: tpm-dev-team` (`tpm-dev-team`) — critique a PR or design doc produced by the virtual dev-team pipeline; see [`../tpm-dev-team/SKILL.md`](../tpm-dev-team/SKILL.md)
- `SKILL: Guided PR Review` (`tpm-guided-review`) — tpm-critique reviews TPM artifacts; use tpm-guided-review for code pull requests; see [`../tpm-guided-review/SKILL.md`](../tpm-guided-review/SKILL.md)
