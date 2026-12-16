---
name: tpm-critique
description: >-
  Triggers: "/tpm-critique", "review this before sending it". Reviews a TPM artifact through 5
  personas. Not for: code review, polls (tpm-consensus).
metadata:
  author: TPM Skills Repository <tech-pmo@workiva.com>
  tags: [tpm, review, feedback, quality, stakeholder-communication, multi-agent]
  version: "1.2.3"
  updated: "2026-12-14"
---

# TPM Review Panel

Human context, manual use and failure modes: [`process-reference.md`](references/process-reference.md).

## Purpose

- Run a structured peer review of a TPM artifact by five independent expert reviewers, each with a distinct professional lens and a blunt, challenging style.
- Collect their assessments, synthesize the findings, and produce a prioritized action list so the author knows what to improve before the next send.

<!-- shared-block:judgment-skill-chooser -->

## Which skill?

| Skill | Use it to |
| --- | --- |
| `tpm-critique` | Score an existing artifact before you send it |
| `tpm-consensus` | Poll one judgment question N ways in a single shot |
| `tpm-debate` | Work through a contested decision that needs rebuttal rounds |

<!-- /shared-block:judgment-skill-chooser -->

## Task detection

| If the user wants to… | Execute |
| --- | --- |
| Review an artifact with all five personas | → Task 1: Full panel review |
| Review with a single specific persona | → Task 2: Single-persona review |

It also answers requests such as "gut check this update", "critique this status report", "get feedback on this draft", "stress test this document", "what would stakeholders think of this", "persona panel review", "is this ready to send", "multi-perspective feedback". Stress-testing a finished artifact, such as a status report, belongs here. A decision to argue out goes to `tpm-debate`, and one judgment call to poll goes to `tpm-consensus`.

## Prerequisites

- **The artifact** to review: a file path or pasted text. Optional: intended audience, purpose, and concerns to focus on.
- For Task 2, the persona: Engineering Manager, Product Manager, UX Designer, VP/Sponsor, or Technical Program Manager.
- Sub-agents (Claude Code **Agent**, Cursor **Task**), a shell with a scratch folder, and Node 26 or newer for `scripts/check_flags.ts`; without sub-agents, the sequential fallback in Subagent dispatch applies.
- `<skill-dir>` is this skill's folder; give sub-agents its absolute path in every brief.

## Reference material

- [`references/tpm_critique_references.md`](references/tpm_critique_references.md): key definitions, work folder, reviewer brief, Flags check, progress and score lines, rating scale, synthesis and action-list formats; the only reference the main agent reads in full.
- [`references/artifact_calibrations.md`](references/artifact_calibrations.md): the 14 type calibrations; the main agent reads only the headings and `Signals:` lines.
- One prompt per persona, read only by its own sub-agent: `persona_engineering_manager.md`, `persona_product_manager.md`, `persona_ux_designer.md`, `persona_vp_sponsor.md`, `persona_technical_program_manager.md` in `references/`.

## Available Scripts

| Script | Purpose |
| --- | --- |
| [`scripts/check_flags.ts`](scripts/check_flags.ts) | Checks each review file is usable and every Flags quote is in the artifact; with `--themes`, prints the synthesis table with cells and priority derived from the Flags |
| `scripts/package.json`, `scripts/tsconfig.json` | Module marker and strict TypeScript settings |

`run_script` means running the file with `node` in the host shell (Claude Code `Bash`, Cursor `Shell`).

## Examples

- "Review this before I send it" with a pasted weekly status update: detects the type (Status Update), waits for confirmation, runs the five personas, then outputs the Cross-Persona Synthesis table and a Prioritized Action List ordered High, Med, Low with a suggested rewrite for each item.
- "Have the VP/Sponsor look at this product brief": runs only the VP/Sponsor persona and returns that review as written, with no synthesis table or action list.

## Quality rules

1. Every suggested edit references specific content from the artifact (a section name, quoted phrase, or named item) — no generic advice that could apply to any document, such as "be clearer" or "add more detail"; every Flags quote passes `check_flags.ts`
2. Each persona assigns their own rating independently — do not average or reconcile across personas
3. The synthesis table reflects only themes present in at least one persona review — no invented themes
4. The action list is ordered by impact and urgency, not by persona order
5. Each action list item names the persona(s) that flagged it
6. Personas may acknowledge strong work; every completed review still lists at least one improvement area
7. If no artifact is provided, prompt before proceeding — never review a placeholder

<!-- shared-block:subagent-dispatch -->

## Subagent dispatch

Apply these rules to every subagent this skill spawns.

1. **Pick the tool by host.** In Claude Code, use the **Agent** tool. In Cursor, use the **Task** tool. Omit `model` in both hosts so each subagent runs on the host's default model, unless the user names one; never hardcode a model name.
2. **Dispatch in parallel.** Send every subagent for one step in a single message so they run at the same time.
3. **Check each result.** A result is usable only if it contains every section its prompt requires. If a subagent errors or returns malformed output, retry it once with the same prompt. If the retry also fails, mark that subagent as not completed and continue without it.
4. **Require a minimum.** Continue only if at least 2 subagents in the step return usable results (or the only subagent, when the step spawns one). If fewer do, report which ones failed and stop.
5. **Fall back to sequential.** If the host cannot run parallel subagents, run each subagent's prompt yourself in this conversation, one at a time. Before each pass, print a `---` separator and the line "New analyst; do not reuse prior pass wording, numbering, or conclusions; derive this pass only from the input given to this pass." Write "Mode: sequential fallback" in the report header.

<!-- /shared-block:subagent-dispatch -->

In this skill, the step is the five persona reviews (Task 1) or the one review (Task 2). A review is usable when it contains Overall Rating, What's Working, What Needs Improvement, and Specific Suggested Edits, and a Flags table of at least one row; `check_flags.ts` checks this on the review files.

## Instructions

1. Match the request to a task using Task detection.
2. Run that task section below; each task section is self-contained.

## Task 1: Full panel review

**Inputs:** the artifact and optional context under Prerequisites.

1. **Get the artifact.** A path: use that file. Pasted: make the work folder and write it once, verbatim, to `<work>/artifact.md`. Neither: output "Please share the artifact to review — paste it directly or provide a file path." and wait.
2. **Note optional context**; a value not given is `"not specified"` (concerns: `"none specified"`).
3. Classify the artifact type from the headings and `Signals:` lines of `references/artifact_calibrations.md` (`grep -E '^(### |Signals:)'` on the file; 14 types; use **General** when none matches or the artifact is a hybrid). Output this and wait; proceed when the user confirms or continues, and use their type if they name another:

   ```
   Artifact type detected: **[type]** — scoring will be calibrated for this format.
   Proceed, or let me know if this should be scored as a different type.
   ```

4. **Read** `references/tpm_critique_references.md` in full. Make `<work>/reviews`.
5. **Spawn five persona subagents** per **Subagent dispatch**, one per row of the reference's persona table, each with the reviewer brief (prompt file, calibration heading, artifact path, context, review file `<work>/reviews/<id>.md`). Paste no artifact, prompt or calibration into a brief except in the inline fallback.
6. Print each progress line as its answer arrives. Run `scripts/check_flags.ts` on the review files and fix what it reports per the reference's Flags check (one retry of an unusable review, one fix-up for quotes not found). A review still unusable prints the `✗` line; continue or stop per **Subagent dispatch** rule 4.
7. Print each completed review's score line, and `not completed` for any persona that failed.
8. Ask: **"Would you like to see the full individual persona reviews (What's Working, What Needs Improvement, Suggested Edits for each persona), or skip to the synthesis and action list?"** If full reviews, read and output each completed review file in order (EM → PM → UX → VP → TPM); otherwise go on.
9. **Synthesis.** Group the found flags into 4–8 themes in `<work>/themes.txt`, run `check_flags.ts --themes` and fix `themes.txt` until it prints no `problem:` line, and output the `## Cross-Persona Synthesis` table it prints, unchanged.
10. **Action list.** Write `## Prioritized Action List` in the reference's exact format, one item per synthesis row in printed order (High, Med, Low; ties by persona count), naming the flagging personas in bold, with each rewrite drawn from their reviews' Specific Suggested Edits.
11. Ask: **"Would you like to save this review to a file? If yes, provide a path or I'll save it as `tpm-critique-[YYYY-MM-DD].md` in the current directory."** Write the file only if the user confirms. If that file exists, append `-2`, `-3`, and so on; never overwrite a prior review.

## Task 2: Single-persona review

**Inputs:** the artifact, the persona, and optional context under Prerequisites.

1. Identify the persona. If not specified, ask: **"Which persona — Engineering Manager, Product Manager, UX Designer, VP/Sponsor, or Technical Program Manager?"**
2. Get the artifact and context, and classify and confirm its type, as in Task 1 steps 1–3.
3. **Read** `references/tpm_critique_references.md`, then spawn one subagent per **Subagent dispatch** with that persona's reviewer brief.
4. Run `scripts/check_flags.ts` on its review file and fix problems as in Task 1 step 6.
5. Output the review file as written. No synthesis table or action list for single-persona reviews.

## Troubleshooting

- **No artifact, or only a placeholder:** ask: **"Please share the artifact to review. You can also optionally tell me the intended audience, the artifact's purpose, and any specific concerns to focus on."** Never review a placeholder.
- **`check_flags.ts` exits 3** (unusable review, quote not found, grade mismatch, or with `--themes` a grouping error): follow the reference's Flags check and run it again. Once its one retry and one fix-up are spent, exit 3 with no `problem:` line is expected (a review left unusable, a quote left out, a grade mismatch): go on. **Exit 2** (bad input): check the paths and that review files are named `em.md`, `pm.md`, `ux.md`, `vp.md` or `tpm.md`.
- **No shell, or Node older than 26:** do the Flags check by hand: a review is usable when it has every section the reference names and a Flags table, and a quote counts only when it appears word for word in the artifact. Build the synthesis table yourself by the reference's Cross-Persona Synthesis Format rules, and write "Flags checked by hand" in the header.
- **A persona fails after one retry:** mark it `not completed` (`—` in the synthesis) and continue with at least 2 reviews (Subagent dispatch rules 3 and 4); never invent its feedback.
- **Sub-agents cannot read or write files:** use the reference's inline fallback. **No parallel subagents:** run each persona in turn; write "Mode: sequential fallback" in the header.

## Limitations

- Reviews text artifacts only; it does not open links, images or recordings the artifact points to.
- Each persona rates independently on a 0–100 scale; there is no combined score, and ratings are a prompt for revision, not an approval.
- Findings come from the artifact alone; personas cannot check facts against Jira or Monday.
- To poll a judgment question use `tpm-consensus`; for a contested decision use `tpm-debate`.

## Related skills

- [`tpm-release-announcements`](../tpm-release-announcements/SKILL.md): critique a drafted release message before it is posted
- [`tpm-status-report`](../tpm-status-report/SKILL.md): the most common artifact reviewed here; review the weekly report before distributing it
- [`tpm-consensus`](../tpm-consensus/SKILL.md): poll one judgment question N ways instead of scoring an artifact
- [`tpm-debate`](../tpm-debate/SKILL.md): argue out a contested decision over rebuttal rounds
