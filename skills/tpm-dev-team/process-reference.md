# Dev Team — Process Reference

> Human-readable companion to [`SKILL.md`](SKILL.md).

**Version:** 1.0.0

---

## Purpose

The dev-team skill automates the full software development lifecycle for a single task: design, implementation, code review, and security review. It spawns four AI agents that coordinate autonomously, producing a PR ready for human review.

---

## When to use it

| Scenario | Fit |
|----------|-----|
| You have a well-scoped JIRA ticket or task description and want end-to-end implementation | High |
| You need a quick prototype or proof-of-concept with proper test coverage | High |
| The task requires cross-cutting architectural decisions that need human judgment first | Use `/tpm-debate` first, then dev-team |
| The task is purely exploratory ("what could we do about X?") | Low — have a conversation instead |
| The codebase has no test infrastructure or CI | Low — implementor relies on TDD |

---

## How it works

### Pipeline

```
User input (JIRA key / description / both)
    │
    ▼
┌─────────────┐
│  Architect   │  Designs solution via PDD, writes implementation plan
└──────┬──────┘
       │
       ▼
┌─────────────┐
│ Implementor  │  Builds code with TDD (code-assist), opens PR
└──────┬──────┘
       │
       ▼
┌─────────────┐
│  Reviewer    │  Reviews PR, loops with implementor for N cycles
└──────┬──────┘
       │ (if security-relevant changes detected)
       ▼
┌─────────────┐
│  Security    │  OWASP/CWE-focused review, remediation guidance
│  Reviewer    │
└──────┬──────┘
       │
       ▼
PR ready for human review
```

### Review cycles

Each cycle:
1. Reviewer posts findings (BLOCKING / SUGGESTION / NIT) to the PR
2. Implementor addresses blocking findings, commits, pushes
3. CI must pass before the cycle completes
4. Default: 3 cycles. Configurable via `--cycles N` (max 10).

If cycles exhaust with blocking issues remaining, the team reports the outstanding items and recommends manual resolution.

---

## Invocation

```
/tpm-dev-team PROJ-123
/tpm-dev-team PROJ-123 --cycles 5
/tpm-dev-team implement a REST endpoint for user preferences
/tpm-dev-team PROJ-123 add caching to the auth middleware --cycles 2
```

### Parameters

| Parameter | Required | Default | Description |
|-----------|----------|---------|-------------|
| Task / JIRA key | Yes | — | What to build. JIRA key pattern: `[A-Z]+-[0-9]+` |
| `--cycles N` | No | 3 | Number of review cycles (1–10) |
| `--iterations N` | No | 3 | Alias for --cycles |

---

## Prerequisites

### Environment

| Requirement | Check |
|-------------|-------|
| Git repository | `git rev-parse --git-dir` succeeds |
| GitHub CLI authenticated | `gh auth status` shows logged in |
| Clean working tree | `git status --porcelain` is empty |

### MCP servers

| MCP Server | Purpose | When needed |
|------------|---------|-------------|
| **GitHub** | PR creation, review comments, repo operations | Always |
| **Atlassian (Jira)** | Fetch ticket details for task context | When input includes a JIRA ticket key |

### Bundled methodologies (no install needed)

These are embedded in `references/` and installed automatically with this skill — no separate setup required:

| Methodology | Reference file | Used by |
|-------------|----------------|---------|
| PDD (Prompt-Driven Development) | `references/pdd.md` | Architect |
| Code Assist (TDD workflow) | `references/code_assist.md` | Implementor |
| Code Task Generator | `references/code_task_generator.md` | Implementor |

### Code review skills (must be installed separately)

The reviewer and security-reviewer agents depend on code review skills. These are **not** built-in and must be installed in the user's environment. The skill name varies by agent:

| Capability | Claude Code | Cursor | Fallback |
|------------|-------------|--------|----------|
| Code review | `/code-review` | `/code-review` | Manual review via `git diff` |
| Security review | `/security-review` | `/review-security` | Manual review via `git diff` |

If the expected skill is not available, agents will fall back to manual review using `git diff` output.

---

## What the team produces

- **Design document**: `.agents/planning/{project}/design/detailed-design.md`
- **Implementation plan**: `.agents/planning/{project}/implementation/plan.md`
- **PR description**: `.agents/planning/{project}/pr-description.md`
- **Pull request**: On GitHub, with review comments and approval/status
- **Completion report**: Sent to the user with PR URL, status, decisions, and next steps

---

## Agent details

Each agent has a specific role and set of responsibilities. Full directives and instructions are in [`references/dev_team_agents.md`](references/dev_team_agents.md).

| Agent | Role | Key tools |
|-------|------|-----------|
| Architect | Design authority — PDD, implementation planning, PR description | `/pdd`, file read/write |
| Implementor | Code authority — TDD, branching, PR creation | `/code-assist`, `/code-task-generator`, git, gh |
| Reviewer | Quality gate — code review, finding categorization, cycle management | `/code-review`, gh |
| Security Reviewer | Security gate — vulnerability scanning, OWASP/CWE coverage | `/security-review`, gh |

---

## Quality standards

| Standard | Pass criteria |
|----------|--------------|
| Design documented | Architect produces design doc and PR description before implementation begins |
| Tests written first | Implementor follows RED-GREEN-REFACTOR for every code task |
| Findings categorized | Reviewer labels every finding as BLOCKING, SUGGESTION, or NIT |
| Security coverage | Security reviewer checks all OWASP Top 10 categories relevant to the diff |
| Human review recommended | Completion report explicitly states that human review is recommended |

---

## Failure modes

| Failure mode | Signs | Corrective action |
|--------------|-------|-------------------|
| PDD blocks on clarification | Architect waits for human input during design | Ensure architect runs PDD autonomously |
| Infinite review loop | Cycle count drops but blocking issues persist | Architect intervenes; cycles exhaust gracefully |
| Security false positives | Non-issues flagged as HIGH | Implementor pushes back with reasoning |
| Branch conflicts | Push fails | Fetch and rebase; escalate to architect if complex |
| Missing MCP server | GitHub or Jira MCP not configured | Install and authenticate the required MCP server |

---

## Related skills

- [`tpm-critique`](../tpm-critique/SKILL.md) — Review dev-team output through 5 expert personas
- [`tpm-debate`](../tpm-debate/SKILL.md) — Multi-round deliberation on design decisions before spawning the team
- [`tpm-status-report`](../tpm-status-report/SKILL.md) — Include dev-team PR status in program updates

---

## Changelog

| Version | Date | Changes |
|---------|------|---------|
| 1.0.0 | 2026-08-19 | Initial release — ported from standalone dev-team skill for tpm-skills distribution |
