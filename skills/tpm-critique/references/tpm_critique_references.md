# TPM Review — Reference Material

Companion to [`SKILL.md`](../SKILL.md) and [`process-reference.md`](../process-reference.md).

Persona prompt templates, rating scale, artifact type calibrations, cross-persona synthesis format, and prioritized action list format have been extracted to [`critique-agents.md`](../../../agents/critique-agents.md). Load that file when spawning persona sub-agents or generating synthesis output.

This file retains only failure mode guidance for self-correction during review runs.

---

## Common Failure Modes

| Failure mode | Signs | Corrective action |
|---|---|---|
| **Generic feedback** | Suggested edits say "be clearer" or "add more detail" without referencing specific content | Update the persona prompt template in this reference file to include: "Every suggested edit must quote or reference a specific section of the artifact" |
| **Inflated scores** | Every persona gives a 90+ with minimal critique | A 90+ should require genuine substance through that persona's lens — but don't force critique where it doesn't exist. A solid working draft with clear intent and some gaps should land in the 80s, not the 70s. |
| **Synthesis restates individual reviews** | Synthesis table rows are just the same bullet points from each review with no cross-cutting theme identified | Re-run synthesis with explicit instruction: "Identify themes that span multiple reviews — do not re-list individual bullet points" |
| **Action list ordered by persona** | EM items appear first, then PM, then UX, then VP — not by impact | Re-run action list generation and emphasize: "Order strictly by impact and urgency, not by which persona raised it" |
| **Persona bleed** | All five personas produce nearly identical feedback | Persona prompts may be insufficiently differentiated; verify each prompt's role statement and tone calibration are specific to that persona |
| **Context ignored** | Reviews don't reference the stated audience or purpose when provided | Move context to the top of the persona prompt above the artifact, not below it |
| **Overly long synthesis** | Synthesis table has 12+ rows duplicating every bullet from every review | Consolidate related items; aim for 4–8 high-signal themes that represent the most important cross-cutting patterns |
