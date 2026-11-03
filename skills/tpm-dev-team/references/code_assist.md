# Code Assist (TDD Implementation)

> Bundled dependency for `tpm-dev-team`. This is the complete code-assist methodology
> used by the implementor agent during the coding phase.
> Source: [strands-agents/agent-sop](https://github.com/strands-agents/agent-sop) (code-assist.sop.md)
> License: Apache 2.0 — see `references/third_party_notices.md`.
>
> **tpm-dev-team modifications (these override the SOP below):**
>
> 1. **Do push** to origin and open a draft PR (`git push -u`, `gh pr create --draft`).
> 2. Skip RED-GREEN-REFACTOR when the repo has no test command (docs-only is OK).
> 3. Do not commit `.agents/` scratch files.

## Contents

- Overview
- Parameters
- Mode Behavior
- Steps
- Build Output Management
- Artifacts

---

## Overview

Guides the implementation of code tasks using test-driven development principles, following a structured Explore → Plan → Code → Commit workflow. Balances automation with user collaboration while adhering to existing package patterns and prioritizing readability and extensibility.

## Parameters

- **task_description** (required): Description of the task, detailed spec, or path to a `.code-task.md` file
- **additional_context** (optional): Supplementary information
- **documentation_dir** (optional, default: `.agents/scratchpad/{project_name}`): Directory for planning documents
- **repo_root** (optional, default: current working directory): Repository root
- **project_name** (optional): Project name for organizing files
- **task_name** (optional): Short descriptive name for the task
- **mode** (optional, default: `auto`): `interactive` or `auto`

## Mode Behavior

**Interactive:** Present actions, ask for confirmation, explain pros/cons, pause at decision points.

**Auto:** Execute autonomously, document all decisions in progress.md, select best approach and document why.

## Steps

### 1. Setup

- Create documentation directory: `{documentation_dir}/{task_name}/` with `logs/` subdirectory
- Discover instruction files: `find . -maxdepth 3 ...` for CODEASSIST.md, README, CONTRIBUTING, etc.
- Read CODEASSIST.md if found; apply its constraints throughout
- Create `context.md` (project structure, requirements, patterns, dependencies)
- Create `progress.md` (execution tracking with markdown checklists)
- NEVER place code files in the documentation directory

### 2. Explore Phase

**2.1 Analyze Requirements:** Create functional requirements list, determine file paths and language, align with existing project structure.

**2.2 Research Existing Patterns:** Search repository for relevant code and patterns, create dependency map, update context.md.

**2.3 Create Code Context Document:** Compile findings into context.md with requirements, patterns, and dependencies.

### 3. Plan Phase

**3.1 Design Test Strategy:** Create test scenarios covering normal operation, edge cases, and errors. Save to `plan.md`. Design tests that will initially fail.

**3.2 Implementation Planning:** Outline high-level structure, create implementation plan in `plan.md`. Track progress with markdown checklists in `progress.md`.

### 4. Code Phase

**4.1 Implement Test Cases:**

- Save tests to appropriate test directories in repo_root
- Implement tests for ALL requirements before ANY implementation code
- Follow existing testing framework conventions
- Execute tests to verify they fail as expected (RED)

**4.2 Develop Implementation Code:**

- Follow strict TDD: RED → GREEN → REFACTOR
- Document each cycle in progress.md
- Implement only what's needed to pass current tests
- Follow existing codebase style and conventions
- YAGNI, KISS, SOLID principles
- Execute tests after each step to verify they pass (GREEN)

**4.3 Refactor and Optimize:**

- Examine code around changes for convention alignment
- Check naming, organization, error handling, documentation patterns
- Refactor to align with codebase conventions
- Maintain test passing throughout (REFACTOR)

**4.4 Validate Implementation:**

- Run test command — all tests must pass
- Run build command — build must succeed
- Verify code coverage meets requirements
- Verify all checklist items are complete

### 5. Commit Phase

- Verify builds AND tests pass before committing
- Follow Conventional Commits specification
- Use `git status`, `git add`, `git commit`
- Document commit hash in progress.md
- Do NOT push to remote _(tpm-dev-team override: the implementor **must** push and open a PR)_

## Build Output Management

- Pipe build output to log files: `[command] > build_output.log 2>&1`
- Search for success/failure indicators instead of displaying full output
- Save logs to `{documentation_dir}/{task_name}/logs/`

## Artifacts

- `{documentation_dir}/{task_name}/context.md` — requirements, patterns, dependencies
- `{documentation_dir}/{task_name}/plan.md` — test scenarios and implementation planning
- `{documentation_dir}/{task_name}/progress.md` — execution tracking, TDD cycles, commit status
- `{documentation_dir}/{task_name}/logs/` — build outputs
