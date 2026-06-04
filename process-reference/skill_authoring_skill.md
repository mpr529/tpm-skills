<!-- validate-skills: no-agent-skill-pairing -->
# SKILL: TPM Skill Authoring
**Version:** 1.4.0
**Category:** Leadership & Standardization
**PDLC Phases:** All phases
**Skill tier:** Foundational (meta-skill)
**AI-boost type:** Draft generation · Structured authoring · Quality review

---

## Purpose

This skill defines how to author a SKILL.md file for the TPM skills repository. A SKILL.md codifies a TPM capability as a reusable, AI-augmented standard — combining best-practice guidance, quality criteria, and Claude prompt templates into a single document that any TPM can pick up and execute consistently.

This is a meta-skill: it is used to build and maintain all other skills in the repository.

---

## When to use this skill

- When adding a new skill to the repository
- When an existing skill needs to be updated to reflect new standards or tooling
- When converting an informal playbook, tribal knowledge, or team norm into a standardized skill
- When conducting a repository audit to ensure skill quality consistency

---

## Dual-Format Standard

Every skill in this repository is published in two formats. Both are required for a skill to be considered complete.

### Format 1: Process Reference
A human-readable document written for TPMs working in claude.ai, a wiki, or any documentation system. Contains full context, definitions, schemas, prompt templates the TPM copies and pastes, failure modes, and related skills. Lives in `process-reference/`.

### Format 2: Agent Skill
A spec-compliant SKILL.md written for Claude to execute, structured for use in Claude Code, Cursor, or Claude Desktop. Instructions are written imperatively for Claude, not for a human. Heavy reference content is offloaded to a `references/` subdirectory loaded on demand. Lives in `agent-skills/`.

### Repository structure per skill

```
/Documents/Skills/
├── process-reference/
│   └── [SKILL-NAME].md               ← Format 1: full process reference
└── agent-skills/
    └── [skill-name]/
        ├── SKILL.md                  ← Format 2: agent skill (lean, imperative)
        └── references/
            └── [SKILL-NAME]-REFERENCE.md  ← detailed schemas, criteria, failure modes
```

### File naming conventions

| Format | Convention | Example |
|---|---|---|
| Process reference | `lowercase_snake_case.md` | `raid_log_process.md` |
| Agent skill directory | `lowercase-kebab-case/` | `tpm-raid-log/` |
| Agent skill file | Always `SKILL.md` | `SKILL.md` |
| Reference file | `lowercase_snake_case.md` | `raid_references.md` |

### Content split between SKILL.md and references/

| Belongs in `SKILL.md` | Belongs in `references/` |
|---|---|
| YAML frontmatter | Full field-level schema with acceptable values |
| Task detection logic | Detailed criteria tables (RAG, priority matrices, etc.) |
| Key definitions (concise) | Tooling field mappings (JIRA, Monday.com, etc.) |
| Summary-level criteria | Common failure modes |
| Task instructions (imperative) | Distribution matrices and operationalizing guidance |
| Quality rules | Extended examples and sample outputs |
| Reference pointer (`> references/FILE.md`) | Checklists |

Keep `SKILL.md` under 500 lines. Move everything else to `references/`.

---

## What makes a good SKILL.md candidate

Before authoring, validate that the skill meets the following criteria. Skills that score well on all four dimensions are the strongest candidates for AI augmentation.

| Dimension | Question to ask | Low fit | High fit |
|---|---|---|---|
| **Repeatability** | Is this skill exercised the same way across programs? | One-off or highly contextual | Performed consistently on every program |
| **Structured output** | Does the skill produce a clear deliverable? | Outcome is a conversation or decision | Outcome is a document, log, plan, or report |
| **Knowledge-intensity** | Does doing this well require broad best-practice knowledge? | Mostly mechanical execution | Requires pattern recognition and expertise |
| **Context-independence** | Can Claude be useful with only the inputs the TPM provides? | Requires deep org history or relationships | Can operate on program-supplied context alone |

If a skill scores low on context-independence, it may still be worth authoring — but scope the AI usage section to template generation and structural guidance rather than content generation.

---

## Authoring Sequence

Always author in this order:

1. **Process reference first** — write the full, rich document with all context, schemas, criteria, and prompt templates. This is the source of truth for the skill's content.
2. **Agent skill second** — strip the process reference down to the lean, imperative SKILL.md. Move heavy content to `references/`.
3. **Reference file third** — populate `references/[SKILL-NAME]-REFERENCE.md` with the content removed from SKILL.md.
4. **Cross-link all three** — add a format banner to the process reference pointing to the agent skill, and a `## Reference Material` pointer in SKILL.md pointing to the reference file.
5. **Update the meta-skill** — add the new skill to the Related Skills section of this document and update `tpm-skill-authoring` bidirectionally.

---

## Process Reference Structure

Every process reference document must include the following sections in this order:

### 1. Header block
```
# SKILL: [Skill name]
> **Format:** TPM Process Reference (prompt-template / wiki variant)
> For the agent skill version, see `agent-skills/[skill-name]/SKILL.md`

**Version:** [e.g. 1.0]
**Category:** [One of: Cross-cutting · Discovery & Planning · Design & Architecture · Development & Execution · Quality & Testing · Release & Launch · Post-Launch & Operations · Leadership & Influence]
**PDLC Phases:** [e.g. All phases / Planning / Testing / Release]
**Skill tier:** [Foundational · Advanced · Leadership]
**AI-boost type:** [e.g. Draft generation · Triage · Summarization · Review]
```

### 2. Purpose
One to three sentences. Answers: what is this skill, why does it matter to the program, and what does a well-executed version of it produce? Do not describe the SKILL.md itself — describe the skill.

### 3. When to use this skill
A short list of triggering conditions. When should a TPM reach for this skill? Be specific about lifecycle moments, not just phases.

### 4. Definitions (if applicable)
If the skill involves terms that are used inconsistently across teams or organizations, define them explicitly. Use a table. Ambiguous language is one of the primary sources of inconsistency this repository exists to eliminate.

### 5. Schema or framework
The structural backbone of the skill's output. This could be:
- A log or tracker schema (field-by-field definitions)
- A document outline (section-by-section)
- A decision framework (criteria and scoring)
- A checklist (grouped by category)

This section is the guardrail. It defines what "complete" looks like. Do not leave it high-level — specify fields, required vs. optional, acceptable values, and any derived or calculated fields.

### 6. Quality standards
A short, specific list of criteria that distinguish a good output from a mediocre one. Write these as testable statements, not aspirations. A TPM or reviewer should be able to read an output and check each criterion as pass/fail.

Examples of good quality standards:
- "Every open item has a named individual as owner, not a team name."
- "Probability and impact scores are assigned using the defined matrix, not gut feel."
- "Decision entries capture rationale and options considered, not just the choice made."

### 7. AI usage guide
The most important section for AI augmentation. Include one subsection per distinct task where Claude adds meaningful lift. Each subsection must include:

- **Task name** — what the TPM is trying to accomplish
- **When** — the triggering condition (lifecycle moment, cadence, or event)
- **Prompt template** — a complete, copy-pasteable prompt with clearly marked `[input placeholders]`. The prompt must:
  - Open with a role statement (`You are a technical program manager...`)
  - Specify the exact output format requested
  - Indicate the audience and tone where relevant
  - Include all context placeholders the TPM needs to fill in
  - Be specific enough that two different TPMs using it would produce structurally consistent outputs

Aim for 3–6 prompt templates per skill. More than 6 suggests the skill should be split.

### 8. Common failure modes
A table of predictable ways this skill goes wrong in practice. Three columns: the failure mode (name it plainly), signs that it's occurring, and the corrective action. This section converts senior TPM experience into guardrails that junior TPMs can act on without needing to be told.

### 9. Related skills
A bulleted list of other SKILL.md files in the repository that this skill feeds into, consumes output from, or should be used alongside. Use the format:
```
- `SKILL: [Name]` — [one sentence describing the relationship]
```

### 10. Changelog
A table tracking version history. Columns: Version, Date, Author, Changes.

---

## Quality Standards

A skill package meets the bar when:

- **All three files exist and are cross-linked.** Process reference has a format banner pointing to the agent skill. Agent SKILL.md has a reference material pointer. Neither is published without the other.
- **Content split is clean.** No full schemas, detailed criteria tables, or failure modes in SKILL.md. No task detection logic or imperative instructions in the reference file.
- **Agent SKILL.md is under 500 lines.** If it exceeds this, move content to references/.
- **YAML frontmatter is complete.** All fields filled in. Description is specific enough to trigger contextual invocation (max 200 characters).
- **Agent skill instructions are imperative.** Written for Claude to execute — not explanatory prose written for a human to read.
- **Every prompt template in the process reference has been tested.** Run against Claude with realistic sample input before publishing. Output must be usable without major editing.
- **Quality standards are testable, not aspirational.** Each standard is a binary pass/fail a reviewer can apply.
- **Failure modes are skill-specific.** If a failure mode could apply to any skill, it is not specific enough.
- **The skill covers one capability.** If the agent SKILL.md has 7+ tasks covering distinct workflows, split into two skill packages.
- **Related skills are linked bidirectionally.** If skill A lists skill B, skill B lists skill A.
- **Version numbers and dates are consistent** across all three files in the package.

---

## AI usage guide

### 1. Draft a new skill (both formats) from a skill description

**When:** A TPM or repository maintainer wants to codify a skill they can describe but haven't yet structured.

**Prompt template:**
```
You are a technical program manager building a skills repository for a TPM organization
operating in a SaaS software delivery model. Our team uses JIRA (Initiative + Epic
hierarchy) and Monday.com for program tracking.

Author a complete skill package for the following TPM skill. A skill package consists
of three files produced in this order:

FILE 1 — Process Reference (process-reference/[SKILL-NAME].md)
A human-readable document written for TPMs using claude.ai or a wiki. Include all
sections: format banner, header block, purpose, when to use, definitions, full schema
or framework, quality standards, AI usage guide (3–5 copy-pasteable prompt templates
with [input placeholders]), common failure modes table, related skills, changelog.
Be specific and opinionated. This is the source of truth for the skill's content.

FILE 2 — Agent Skill (agent-skills/[skill-name]/SKILL.md)
A spec-compliant SKILL.md for Claude Code / Cursor / Claude Desktop. Structure:
- YAML frontmatter (name, description, version, author, tags)
- Reference Material pointer to references/[SKILL-NAME]-REFERENCE.md
- Key definitions (concise — 4–6 bullets)
- Task detection table
- Summary-level criteria (tables, not prose)
- Report/output structure (section list, not full schema)
- Quality rules (numbered list)
- One section per task with: trigger, required inputs, imperative instructions
Keep under 500 lines. Write instructions for Claude to execute, not for a human to read.

FILE 3 — Reference File (agent-skills/[skill-name]/references/[SKILL-NAME]-REFERENCE.md)
Everything removed from SKILL.md: full field schemas with acceptable values, detailed
criteria tables, tooling field mappings (JIRA, Monday.com), common failure modes,
distribution matrices, operationalizing guidance, extended examples.

Skill to codify: [skill name]
Brief description: [what the skill is and why it matters]
Key deliverable(s): [what artifact or output the skill produces]
Common failure modes you are aware of: [optional]
Related skills in the repository: [optional]
Tooling context: JIRA (Initiative + Epic hierarchy), Monday.com project boards
```

### 2. Review a skill package for quality

**When:** Before publishing a new skill or during a repository audit.

**Prompt template:**
```
You are a senior technical program manager reviewing a skill package for publication
in a TPM skills repository. A skill package consists of three files: a process
reference, an agent SKILL.md, and a references file.

Review all three files against these criteria:

Process reference:
1. Does it include all required sections (format banner through changelog)?
2. Are quality standards testable pass/fail, not aspirational?
3. Does each prompt template include a role statement, output format, audience,
   and all required [input placeholders]?
4. Are failure modes specific to this skill, not generic?

Agent SKILL.md:
5. Is YAML frontmatter complete (name, description, version, author, tags)?
6. Is the description field specific enough to trigger contextual invocation?
7. Are instructions written imperatively for Claude, not for a human?
8. Is the file under 500 lines?
9. Does it include a reference pointer to the references/ file?
10. Is heavy content (full schemas, detailed criteria, failure modes) removed
    to the references/ file?

Reference file:
11. Does it contain all content removed from SKILL.md?
12. Are field schemas complete with acceptable values specified?

Cross-file:
13. Are related skills linked bidirectionally?
14. Do all three files have consistent version numbers and dates?

For each criterion: Pass / Needs revision / Fail — with explanation.
Then provide a prioritized edit list before this skill should be published.

Process reference:
[paste content]

Agent SKILL.md:
[paste content]

Reference file:
[paste content]
```

### 3. Convert a process reference into an agent skill package

**When:** A process reference already exists and needs to be converted to the agent skill format.

**Prompt template:**
```
You are a technical program manager converting an existing TPM process reference
document into an agent skill package for Claude Code / Cursor / Claude Desktop.

From the process reference below, produce two files:

FILE 1 — Agent Skill (agent-skills/[skill-name]/SKILL.md)
Spec-compliant SKILL.md with:
- YAML frontmatter (name in lowercase-kebab-case, description max 200 chars,
  version, author, tags)
- Reference Material pointer to references/[SKILL-NAME]-REFERENCE.md
- Key definitions (concise)
- Task detection table (map user intents to task numbers)
- Summary-level criteria (tables preferred)
- Output structure (section list)
- Quality rules
- Per-task sections: trigger, required inputs, imperative instructions for Claude
Keep under 500 lines. Strip all content moving to the reference file.

FILE 2 — Reference File (agent-skills/[skill-name]/references/[SKILL-NAME]-REFERENCE.md)
All heavy content from the process reference: full schemas, detailed criteria tables,
tooling mappings, failure modes, operationalizing guidance, distribution matrices,
checklists, extended examples.

Add a format banner to the top of the process reference pointing to the agent skill:
> **Format:** TPM Process Reference (prompt-template / wiki variant)
> For the agent skill version, see `agent-skills/[skill-name]/SKILL.md`

Process reference to convert:
[paste process reference content]
```

### 4. Update an existing skill package

**When:** A skill needs revision due to changes in tooling, process, or team standards.

**Prompt template:**
```
You are a technical program manager maintaining a TPM skills repository.

Update the skill package below to reflect the following changes. Update all three
files consistently — process reference, agent SKILL.md, and reference file.
Preserve all content not affected by the changes. Increment the version number in
all three files and add a changelog entry in the process reference describing what
changed and why.

Changes to incorporate:
[describe changes — new tooling, updated schema, revised criteria, new tasks, etc.]

Process reference:
[paste content]

Agent SKILL.md:
[paste content]

Reference file:
[paste content]
```

### 5. Generate a skill candidate list for a given PDLC phase

**When:** Expanding the repository and looking for coverage gaps.

**Prompt template:**
```
You are a technical program manager building a skills repository for a TPM organization
operating in a SaaS software delivery model using JIRA and Monday.com.

Identify 5–10 TPM skills that are strong candidates for the dual-format skill package
(process reference + agent skill) within the [phase name] phase of the PDLC.

For each skill, provide:
- Skill name
- One-sentence description
- Primary deliverable
- Scores (1–5) across: Repeatability, Structured output, Knowledge-intensity,
  Context-independence
- Total score (rank descending)
- Brief rationale for why this is a strong candidate

Focus on skills that are currently inconsistent across TPMs or dependent on tribal
knowledge. Flag any skills that would be lower priority for the agent skill format
due to low context-independence.
```

---

## Common Failure Modes

| Failure mode | Signs | Corrective action |
|---|---|---|
| **Only one format published** | Agent skill exists but no process reference, or vice versa | Both formats are required; publish together or not at all |
| **Content split not clean** | Full schemas or failure modes in SKILL.md; task logic in reference file | Audit content against the split table; move content to the correct file |
| **SKILL.md over 500 lines** | File is difficult to scan; task instructions are buried | Move detailed criteria tables, schemas, and examples to references/ |
| **Agent skill written for humans** | Instructions use "the TPM should…" or explain context rather than directing action | Rewrite in imperative voice: "Assign RAG status using…", "Output as a markdown table…" |
| **Frontmatter description too vague** | Skill doesn't auto-invoke when expected in Claude Code or Cursor | Rewrite description to include specific trigger phrases and task types (max 200 chars) |
| **Prompt templates untested** | Process reference templates produce inconsistent or unusable output | Test each template with realistic input before publishing; iterate until output is usable without major editing |
| **Related skills not linked bidirectionally** | Skill A lists Skill B; Skill B does not list Skill A | Add bidirectional link verification to the publishing checklist |
| **Version numbers inconsistent** | Process reference shows v1.1 but SKILL.md shows v1.0 | Increment all three files together on every update |

---

## Related skills

- `SKILL: RAID Log Management` — the first skill authored using this framework; use as a reference implementation
- `SKILL: Status Reporting & Program Health` — a primary consumer of outputs from cross-cutting skills; good second skill to author
- `SKILL: Build a Program Plan` — upstream of status reporting and RAID; defines milestones, Epics, and governance baselines
- `SKILL: JIRA Program Hierarchy (PMO standard)` — operationalizes `TPMO` Initiative L1 and Capability/Feature linkage in Jira via MCP; complements program plan Task 4
- `SKILL: Retrospective Facilitation` — repository retrospectives should use this skill to audit and improve SKILL.md quality over time
- `SKILL: TPM Playbook Development` — the playbook is the parent document; SKILL.md files are its modular components
- `SKILL: Stochastic Multi-Agent Consensus (TPM)` — multi-run deliberation before publishing high-stakes skill changes; see `process-reference/tpm_consensus_process.md` / `agent-skills/tpm-consensus/SKILL.md`

---

## Changelog

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.4.0 | 2026-05-05 | — | Related skills: added Stochastic Multi-Agent Consensus (TPM) |
| 1.3.0 | 2026-05-04 | — | Related skills: added JIRA Program Hierarchy (PMO standard) |
| 1.2.0 | 2026-04-22 | — | Related skills: added Build a Program Plan |
| 1.1.0 | 2026-04-22 | — | Added dual-format standard; updated repository structure, file naming, and authoring prompts to require both process reference and agent skill variants with references/ files |
| 1.0.0 | 2026-04-20 | — | Initial version |
