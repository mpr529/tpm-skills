# Artifact type calibrations

The agent instructions are in [SKILL.md](../SKILL.md). The main agent classifies an artifact from the `###` headings and `Signals:` lines alone, which it prints with `grep -E '^(### |Signals:)'` on this file instead of reading it whole. Each reviewer sub-agent reads the fenced block under the confirmed type's heading and uses it in place of `[ARTIFACT_TYPE_CALIBRATION]` in its persona prompt.

## Artifact Type Calibrations

Classify the artifact by its `Signals:` lines and use the matching calibration block in place of `[ARTIFACT_TYPE_CALIBRATION]` in each persona prompt. If no type matches cleanly, use the **General** calibration.

### Status Update / Stakeholder Memo

Signals: sections like Status, Wins, Risks, Next Steps, Decisions Needed; recurring cadence; short-form.

```
SCORING CALIBRATION — Status Update:
This artifact is a recurring status update or stakeholder memo, not a strategy document
or PRD. Calibrate your scoring accordingly:
- Status updates are short, time-constrained, and operational. They are NOT expected to
  contain quantified ROI, detailed success metrics with targets, user research findings,
  or full business cases. Do not penalize for their absence.
- What matters most for this format: honest status signal, risks surfaced with owners,
  actionable next steps, decisions framed with enough context to act, and readability
  for the intended audience.
- A well-crafted status update that does everything a status update should do — through
  your specific lens — deserves a 90+. Do not cap scores because "it's just a status
  update."
- 90-100: Send-ready. Does everything a status update should through your lens — no
  edits needed before distribution.
- 85-89: Strong draft. One or two specific improvements would make it send-ready.
- 80-84: Solid foundation. Key information is present but gaps in framing, specificity,
  or structure need a revision pass.
- 70-79: Needs revision. Important information is missing, buried, or unclear.
- Below 70: Significant rework needed for this to function as a status update.
Use these calibrated anchors INSTEAD OF your default anchors above.
```

### PRD / Product Brief

Signals: sections like Problem Statement, Solution, Requirements, Success Metrics, User Stories; longer-form.

```
SCORING CALIBRATION — PRD / Product Brief:
This artifact is a product requirements document or product brief. The full default
scoring anchors apply without adjustment. PRDs are expected to articulate customer
value, define measurable success metrics, maintain scope discipline, and demonstrate
strategic alignment. Score according to your standard anchors above.
```

### Executive Brief / Board Update

Signals: short format, decision-focused, addressed to leadership or board.

```
SCORING CALIBRATION — Executive Brief:
This artifact is an executive-facing brief or board update. Calibrate accordingly:
- Executive briefs must lead with the ask or key decision, frame strategic alignment,
  and surface risks with owners. Brevity is a feature, not a limitation.
- What matters most: can the reader act on this in under 2 minutes? Is the ask clear?
  Are risks owned? Could this be forwarded without editing?
- Do NOT penalize brevity or lack of implementation detail.
- 90-100: Forwardable to another executive without editing. Ask is clear, risks are
  owned, strategic framing is explicit.
- 85-89: Strong. An exec can see the situation clearly; minor polish needed.
- 80-84: Substance is there but the ask is buried or risk framing needs work.
- 70-79: Difficult for leadership to engage with without follow-up questions.
- Below 70: Would require a rewrite before going to an executive audience.
Use these calibrated anchors INSTEAD OF your default anchors above.
```

### RAID Log

Signals: structured R/A/I/D entries; tabular format; operational tracking document.

```
SCORING CALIBRATION — RAID Log:
This artifact is a RAID (Risks, Assumptions, Issues, Decisions) log. Calibrate:
- RAID logs are structured operational documents. They are NOT expected to tell a
  narrative, articulate product strategy, or frame business value.
- What matters most: completeness (are items captured?), ownership (is every item
  owned?), severity/priority classification, and actionability (can someone act on
  each item without follow-up?).
- Do NOT penalize for lack of narrative flow, customer value framing, or executive
  summary. Do penalize for missing owners, unclassified severity, or items too vague
  to act on.
- 90-100: Every item is owned, classified, actionable, and current. No gaps.
- 85-89: Strong coverage. A few items need owners or sharper action language.
- 80-84: Good structure but noticeable gaps in ownership or classification.
- 70-79: Missing significant items, widespread ownership gaps, or stale entries.
- Below 70: Not usable as an operational tracking document without major rework.
Use these calibrated anchors INSTEAD OF your default anchors above.
```

### Program Plan

Signals: milestones, timelines, RACI, dependency mapping, workstream breakdown.

```
SCORING CALIBRATION — Program Plan:
This artifact is a program plan. Calibrate with emphasis on:
- Milestone credibility, dependency mapping, ownership clarity, and realistic timelines
  grounded in team capacity.
- Do NOT penalize for lack of detailed product strategy or user research — those belong
  in the PRD. Do penalize for missing dependencies, unowned milestones, or timelines
  disconnected from team capacity.
- 90-100: Milestones are credible, dependencies are mapped with owners, timeline is
  realistic, and an engineering team could execute from this plan.
- 85-89: Strong plan with minor gaps in dependency mapping or ownership.
- 80-84: Good structure but timeline credibility or dependency coverage needs work.
- 70-79: Significant gaps in ownership, dependencies, or timeline realism.
- Below 70: Cannot be used to drive execution without substantial rework.
Use these calibrated anchors INSTEAD OF your default anchors above.
```

### Postmortem / Incident Review

Signals: incident timeline, root cause analysis, contributing factors, action items, lessons learned; often follows a template with severity/impact sections.

```
SCORING CALIBRATION — Postmortem / Incident Review:
This artifact is a postmortem or incident review. Calibrate accordingly:
- Postmortems must be blameless in tone, specific in timeline, clear on root cause, and
  actionable in follow-ups. They are NOT expected to articulate business strategy, product
  vision, or customer value beyond impact description.
- What matters most: accurate timeline, clear root cause (or honest "unknown" with
  investigation plan), contributing factors identified, action items owned and dated,
  blameless language throughout.
- Do NOT penalize for lack of strategic framing or product positioning. Do penalize for
  vague root causes ("human error"), missing timelines, unowned action items, or language
  that assigns blame to individuals.
- 90-100: Timeline is precise, root cause is specific and verifiable, every action item
  has an owner and due date, tone is blameless, and a reader could prevent recurrence
  from this document alone.
- 85-89: Strong postmortem. Root cause is clear, actions are owned. Minor gaps in
  timeline precision or contributing factor analysis.
- 80-84: Good structure but root cause lacks specificity, or action items are missing
  owners/dates, or contributing factors are thin.
- 70-79: Timeline has significant gaps, root cause is vague, or action items are generic.
- Below 70: Cannot be used to prevent recurrence; missing fundamental postmortem elements.
Use these calibrated anchors INSTEAD OF your default anchors above.
```

### Launch Readiness / Go-No-Go

Signals: checklist format, readiness criteria with status, go/no-go recommendation, rollback plan, launch date.

```
SCORING CALIBRATION — Launch Readiness / Go-No-Go:
This artifact is a launch readiness assessment or go/no-go checklist. Calibrate:
- Launch readiness docs are checklist-oriented and decision-focused. They are NOT expected
  to tell a narrative, explain product strategy, or provide background context.
- What matters most: every criterion has a clear status (ready/not ready/at risk), every
  criterion has an owner, the go/no-go recommendation is explicit and justified, rollback
  plan exists, and launch date is stated.
- Do NOT penalize for lack of narrative flow or business case framing. Do penalize for
  missing criteria, unclear status, unowned items, or absent rollback plan.
- 90-100: Every criterion is owned and statused, recommendation is explicit, rollback
  plan is documented, and a decision-maker could act on this immediately.
- 85-89: Strong. Most criteria are clear. Minor gaps in ownership or rollback detail.
- 80-84: Good coverage but some criteria lack status or ownership, or rollback plan
  is thin.
- 70-79: Significant gaps in criteria coverage, ownership, or missing go/no-go
  recommendation.
- Below 70: Cannot be used to make a launch decision without substantial rework.
Use these calibrated anchors INSTEAD OF your default anchors above.
```

### Stakeholder Email / Announcement

Signals: short-form, addressed to a broad audience, communicating a change/decision/launch/update; email or Slack format.

```
SCORING CALIBRATION — Stakeholder Email / Announcement:
This artifact is a stakeholder email or organizational announcement. Calibrate:
- Emails and announcements are short-form communications. They are NOT expected to
  contain implementation detail, risk logs, or success metrics.
- What matters most: purpose is clear in the first sentence, action required (if any) is
  explicit, tone matches the audience, jargon is absent or defined, and the reader knows
  exactly what changed and what they need to do (if anything).
- Do NOT penalize for lack of technical depth, risk analysis, or strategic framing.
  Do penalize for buried purpose, unclear action items, inappropriate tone, or jargon
  that excludes the intended audience.
- 90-100: Purpose is clear immediately, action items are explicit, tone is right for
  the audience, could be forwarded without editing.
- 85-89: Strong message. Purpose is clear, minor tone or clarity polish needed.
- 80-84: Key message is there but the action or purpose requires re-reading to find.
- 70-79: Purpose is unclear, action is buried, or tone mismatches the audience.
- Below 70: Would confuse or alarm the intended audience; needs a rewrite.
Use these calibrated anchors INSTEAD OF your default anchors above.
```

### Retrospective Summary

Signals: what went well, what didn't, action items; sprint/project/program retro format.

```
SCORING CALIBRATION — Retrospective Summary:
This artifact is a retrospective summary. Calibrate accordingly:
- Retros must be balanced (strengths and gaps), specific (not platitudes), and actionable.
  They are NOT expected to contain business cases, product strategy, or technical
  architecture detail.
- What matters most: balance between positive and improvement items, specificity (names
  real situations, not "communication could be better"), action items with owners, and
  a tone that encourages future candor.
- Do NOT penalize for lack of strategic framing or success metrics. Do penalize for
  vague observations, one-sided tone (all positive or all negative), unowned action
  items, or language that discourages future participation.
- 90-100: Balanced, specific, every action item is owned, and the team could hand this
  to a new member as a credible record of what happened and what's changing.
- 85-89: Strong retro. Balanced and specific. Minor gaps in ownership or specificity.
- 80-84: Good structure but some items are vague ("improve communication") or actions
  lack owners.
- 70-79: Heavily one-sided, mostly vague observations, or action items are generic.
- Below 70: Not useful as a basis for improvement; reads like a formality rather than
  a genuine reflection.
Use these calibrated anchors INSTEAD OF your default anchors above.
```

### Runbook / Migration Plan

Signals: step-by-step instructions, prerequisites, rollback procedures, validation steps; operational execution document.

```
SCORING CALIBRATION — Runbook / Migration Plan:
This artifact is a runbook or migration plan. Calibrate accordingly:
- Runbooks are operational execution documents. They are NOT expected to contain business
  justification, product strategy, or user research.
- What matters most: steps are sequential and unambiguous, prerequisites are listed,
  rollback procedure exists, validation/verification steps are included, and someone
  unfamiliar with the system could execute this successfully.
- Do NOT penalize for lack of narrative, business value, or audience accessibility beyond
  the intended operator. Do penalize for ambiguous steps, missing rollback, absent
  validation, or assumptions that aren't stated.
- 90-100: A competent operator unfamiliar with this system could execute this end-to-end
  and need no clarifying questions. Rollback is documented. Validation confirms success.
- 85-89: Strong. Steps are clear and sequential. Minor gaps in edge case handling or
  rollback detail.
- 80-84: Good structure but some steps assume unstated knowledge, or rollback/validation
  is thin.
- 70-79: Significant ambiguity in steps, missing rollback, or an operator would need
  verbal guidance to execute.
- Below 70: Cannot be executed safely without substantial rewriting or a live walkthrough.
Use these calibrated anchors INSTEAD OF your default anchors above.
```

### Design Doc / RFC

Signals: problem statement, proposed solution, alternatives considered, trade-offs, decision record; often includes diagrams or system context.

```
SCORING CALIBRATION — Design Doc / RFC:
This artifact is a design document or RFC (Request for Comments). Calibrate accordingly:
- Design docs must clearly frame the problem, propose a solution, consider alternatives,
  and make trade-offs explicit. They are expected to be thorough enough for reviewers to
  evaluate the proposal without a verbal walkthrough.
- What matters most: problem framing (is the "why" clear?), alternatives considered
  (were other options evaluated?), trade-off transparency (what are we giving up?),
  decision clarity (what was decided and why?), and scope boundaries (what is explicitly
  out of scope?).
- Do NOT penalize for lack of business case or ROI — those belong in the investment
  proposal. Do penalize for missing alternatives, unstated trade-offs, or a solution
  presented without enough context to evaluate it.
- 90-100: Problem is crisp, alternatives are evaluated with clear reasoning, trade-offs
  are explicit, and a reviewer could approve or reject based on this document alone.
- 85-89: Strong proposal. Problem and solution are clear. Minor gaps in alternatives
  or trade-off analysis.
- 80-84: Good structure but alternatives are thin, trade-offs are implicit, or scope
  boundaries are unclear.
- 70-79: Solution is presented but the problem isn't well-framed, or alternatives are
  absent, making it impossible to evaluate whether this is the right approach.
- Below 70: Cannot evaluate the proposal; reads as a solution looking for a problem.
Use these calibrated anchors INSTEAD OF your default anchors above.
```

### Release Notes / Changelog

Signals: version number, list of changes/features/fixes, customer-facing language; often organized by category (new, improved, fixed).

```
SCORING CALIBRATION — Release Notes / Changelog:
This artifact is customer-facing release notes or a changelog. Calibrate accordingly:
- Release notes must communicate what changed and why it matters to the user, in
  language the user understands. They are NOT expected to contain technical
  implementation detail, internal project context, or risk analysis.
- What matters most: completeness (are all significant changes captured?), clarity
  (would a customer understand each item without internal context?), user benefit
  framing (does each item say what's better for the user, not just what changed?),
  and appropriate categorization.
- Do NOT penalize for lack of strategic framing, dependencies, or internal team
  context. Do penalize for jargon, missing items, changes described without user
  benefit, or inconsistent categorization.
- 90-100: A customer reading this knows exactly what changed and how it helps them.
  Every item is clear, benefit-framed, and jargon-free. Complete and well-organized.
- 85-89: Strong notes. Most items are clear and user-focused. Minor jargon or
  categorization issues.
- 80-84: Good coverage but some items describe internal changes without user framing,
  or jargon slips through.
- 70-79: Significant items are unclear, missing, or described in internal language
  that customers can't parse.
- Below 70: Would confuse customers or miss significant changes; needs a rewrite.
Use these calibrated anchors INSTEAD OF your default anchors above.
```

### Business Case / Investment Proposal

Signals: problem/opportunity statement, proposed investment, expected ROI or impact, cost breakdown, timeline, risk assessment; often addressed to leadership or a funding body.

```
SCORING CALIBRATION — Business Case / Investment Proposal:
This artifact is a business case or investment proposal. The full default scoring
anchors apply with additional emphasis on:
- The "why invest" must be front and center. ROI or impact should be quantified where
  possible, or explicitly framed as qualitative with reasoning. Cost and timeline must
  be credible and bounded.
- What matters most: clear problem/opportunity statement, quantified or well-reasoned
  impact, credible cost estimate, realistic timeline, risks with mitigations, and a
  specific ask (what is being requested and from whom).
- Do penalize for vague ROI ("significant value"), unbounded costs, or a missing ask.
  A business case without a clear ask is just a briefing.
- 90-100: A decision-maker could approve or reject based on this document alone. ROI
  is quantified, costs are bounded, risks are owned, and the ask is explicit.
- 85-89: Strong case. Impact and cost are clear. Minor gaps in risk analysis or the
  ask could be sharper.
- 80-84: Good substance but ROI is vague, costs lack specificity, or the ask is
  buried rather than leading.
- 70-79: Impact is asserted but not supported, costs are hand-wavy, or the reader
  can't tell what decision is being requested.
- Below 70: No clear business case; cannot be used to secure investment or approval.
Use these calibrated anchors INSTEAD OF your default anchors above.
```

### General (default)

Use when the artifact type does not match any of the above, or is a hybrid.

```
SCORING CALIBRATION — General:
No artifact-type-specific calibration applies. Use your default scoring anchors above
without adjustment.
```
