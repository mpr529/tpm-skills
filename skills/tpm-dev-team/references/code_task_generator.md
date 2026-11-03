# Code Task Generator

> Bundled dependency for `tpm-dev-team`. This is the complete code-task-generator methodology
> used by the implementor agent to break PDD plans into executable code tasks.
> Source: [strands-agents/agent-sop](https://github.com/strands-agents/agent-sop) (code-task-generator.sop.md)
> License: Apache 2.0 — see `references/third_party_notices.md`.

## Contents

- Overview
- Parameters
- Steps
- Code Task Format

---

## Overview

Generates structured code task files from rough descriptions, ideas, or PDD implementation plans. Automatically detects the input type and creates properly formatted code task files. For PDD plans, it processes implementation steps one at a time.

## Parameters

- **input** (required): Task description, file path, or PDD plan path
- **step_number** (optional): For PDD plans — specific step to process. If omitted, auto-determines the next uncompleted step
- **output_dir** (optional, default: `.agents/tasks/{project_name}`): Output directory
- **project_name** (optional): Inferred from PDD plan path or generated from description

## Steps

### 1. Detect Input Mode

- Check if input is an existing file path
- If file contains PDD checklist format (numbered steps, checkboxes): mode = `pdd`
- Otherwise: mode = `description`

### 2. Analyze Input

- **PDD mode:** Parse plan, extract steps and checklist status, determine target step
- **Description mode:** Identify core functionality, extract technical requirements
- Determine complexity level (Low/Medium/High)

### 3. Structure Requirements

- **PDD mode:** Extract target step's title, description, demo requirements, constraints; preserve integration notes
- **Description mode:** Identify functional requirements, infer technical constraints
- Create measurable acceptance criteria (Given-When-Then format)

### 4. Plan Tasks

- Identify logical sub-tasks for implementation
- Present one-line summary per planned task with sequence and dependencies
- Get approval before generating (auto mode: proceed autonomously)

### 5. Generate Tasks

**PDD mode:**

- Create folder: `step{NN}` (zero-padded)
- Create sequential task files: `task-01-{title}.code-task.md`, `task-02-{title}.code-task.md`, etc.
- Break down by functional components, NOT separate testing tasks
- Include "Reference Documentation" with path to `design/detailed-design.md`

**Description mode:**

- Create single or multiple tasks as planned
- Use kebab-case naming with `.code-task.md` extension

### 6. Report Results

- List generated files with paths
- Suggest running code-assist on each task in sequence

## Code Task Format

Each task file follows this structure:

```markdown
# Task: [Task Name]

## Description

[What needs to be implemented and why]

## Background

[Relevant context]

## Reference Documentation

**Required:**

- Design: [path to detailed design]

**Additional References (if relevant):**

- [Specific research documents]

**Note:** Read the detailed design document before beginning implementation.

## Technical Requirements

1. [Requirement]

## Dependencies

- [Dependency with details]

## Implementation Approach

1. [Step or approach]

## Acceptance Criteria

1. **[Criterion Name]**
   - Given [precondition]
   - When [action]
   - Then [expected result]

## Metadata

- **Complexity**: [Low/Medium/High]
- **Labels**: [Comma-separated labels]
- **Required Skills**: [Skills needed]
```

**Key constraint:** Unit test requirements are part of each functional task's acceptance criteria, NOT separate testing-only tasks.
