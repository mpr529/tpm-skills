# Prompt-Driven Development (PDD)

> Bundled dependency for `tpm-dev-team`. This is the complete PDD methodology
> used by the architect agent during the design phase.
> Source: [strands-agents/agent-sop](https://github.com/strands-agents/agent-sop) (pdd.sop.md)
> License: Apache 2.0 — see `references/third_party_notices.md`.
>
> **tpm-dev-team modification:** run in **autonomous mode**. Do not wait for
> the user between clarifying questions. Answer them yourself from the task,
> codebase, and documented rationale. The lead session is the only human loop.

## Contents

- Overview
- Parameters
- Steps

---

## Overview

This reference guides the process of transforming a rough idea into a detailed design document with an implementation plan and todo list. It follows the Prompt-Driven Development methodology to systematically refine the idea, conduct necessary research, create a comprehensive design, and develop an actionable implementation plan.

## Parameters

- **rough_idea** (required): The initial concept or idea to develop into a detailed design
- **project_name** (optional): Short, descriptive name. If not provided, generate a kebab-case name prefixed with the current date (e.g., `2026-01-30-template-manager`)
- **project_dir** (optional, default: `.agents/planning/{project_name}`): Base directory for all project files

**Constraints:**

- Ask for all required parameters upfront in a single prompt
- Support multiple input methods: direct text, file path, URL
- Confirm successful acquisition before proceeding
- Do NOT overwrite existing project directories

## Steps

### 1. Create Project Structure

Create the project directory with:

- `{project_dir}/rough-idea.md` (the provided rough idea)
- `{project_dir}/idea-honing.md` (for requirements clarification)
- `{project_dir}/research/` (research notes)
- `{project_dir}/design/` (design documents)
- `{project_dir}/implementation/` (implementation plans)

### 2. Initial Process Planning

Make these calls yourself; this step has no user check-in. Decide whether to:

- Start with requirements clarification (default)
- Start with preliminary research
- Provide additional context first

### 3. Requirements Clarification

Guide through questions to refine the idea into a thorough specification.

**Constraints:**

- **tpm-dev-team:** do **not** wait for the user. Write each PDD question and your own answer into `idea-honing.md` in one pass.
- Continue until sufficient detail is gathered
- Cover edge cases, UX, technical constraints, success criteria
- Record that requirements are complete in `idea-honing.md` (do not pause for a human confirmation)

### 4. Research Relevant Information

Research technologies, libraries, or existing code that informs the design.

**Constraints:**

- Propose a research plan listing topics to investigate
- Document findings in separate files under `{project_dir}/research/`
- Include mermaid diagrams for architectures, data flows, component relationships
- Include links to references and sources
- Use the host tools that gather information (code search, web/documentation readers, file readers)
- Document decisions in research notes; do not pause for a user check-in

### 5. Iteration Checkpoint

Determine if further clarification or research is needed before design.

- Summarize current state of requirements and research in the planning files
- Proceed to design unless genuinely blocked (contradictory requirements) — then return that to the lead session

### 6. Create Detailed Design

Create `{project_dir}/design/detailed-design.md` as a standalone document with:

- Overview
- Detailed Requirements (consolidated from idea-honing.md)
- Architecture Overview
- Components and Interfaces
- Data Models
- Error Handling
- Testing Strategy
- Appendices (Technology Choices, Research Findings, Alternative Approaches)

**Portability constraint:** The design doc must NOT reference or link to local project file paths (e.g., files under `{project_dir}/research/`, `idea-honing.md`, `rough-idea.md`). These files are unavailable when the design is shared, published to a review system, or read outside the local environment. Instead, inline any needed content (findings, diagrams, data, rationale) directly into the design. Links to durable external references (public docs, internal wikis, articles, URLs) are fine.

Include mermaid diagrams for architecture, data flow, and component relationships.

### 7. Develop Implementation Plan

Create `{project_dir}/implementation/plan.md` with:

- A checklist at the beginning to track progress
- Numbered implementation steps, each with:
  - Clear objective
  - General implementation guidance
  - Test requirements
  - Integration with previous work
  - **Demo** — working functionality demonstrable after this step

**Key constraint:** Each step must result in a working, demoable increment. No hanging or orphaned code. Tests are part of each step, not separate testing-only steps.

### 8. Summarize and Present Results

Create `{project_dir}/summary.md` listing all artifacts, a brief overview, and suggested next steps.
