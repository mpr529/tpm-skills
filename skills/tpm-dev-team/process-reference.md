# SKILL: Dev Team

> **Format:** TPM Process Reference (prompt-template / wiki variant)
> For the Claude Code / Cursor / Claude Desktop agent skill version, see `SKILL.md`

**Version:** 1.0.10

---

## Purpose

The tpm-dev-team skill runs a single-task development pipeline: design, implementation, code review, and (when the diff warrants it) accessibility and security review. The **lead chat** coordinates the role prompts and produces a PR that still needs a **human GitHub approval**.

**Both hosts:** The **lead session is the coordination bus**. It spawns one role at a time, collects the return, then spawns the next. For review cycles, the lead re-spawns the implementor with findings.

**Claude Code:** Sub-agents are spawned as named agents. If an agent is still addressable, the lead _may_ use `SendMessage` to relay findings instead of re-spawning — this is an optional optimization, not required.

**Cursor:** Sub-agents are spawned via the Task tool. The lead can resume a Task by its ID to pass follow-up findings instead of cold-starting a new agent.

---

## When to use it

| Scenario                                                                                  | Fit                                                |
| ----------------------------------------------------------------------------------------- | -------------------------------------------------- |
| You have a well-scoped JIRA ticket or task description and want end-to-end implementation | High                                               |
| You need a quick prototype or proof-of-concept with proper test coverage                  | High                                               |
| The task requires cross-cutting architectural decisions that need human judgment first    | Use `/tpm-debate` first, then tpm-dev-team         |
| The task is purely exploratory ("what could we do about X?")                              | Low — have a conversation instead                  |
| The codebase has no test infrastructure or CI                                             | Medium — implementor skips TDD; you still get a PR |

---

## How it works

### Pipeline

**Both hosts** — lead session is the coordination bus:

```
User input
    │
    ▼
Lead session ──spawn──► Architect (returns file paths)
    │
    ▼
Lead session ──spawn──► Implementor (returns PR URL)
    │
    ▼
Lead session ──spawn──► Reviewer (comments on PR; returns findings)
    │     └─ BLOCKING? → lead re-spawns Implementor with findings
    │        (or SendMessage on Claude Code if agent is still alive)
    │        Implementor fixes, pushes, returns to lead → re-spawn Reviewer
    │        (repeat up to review_cycles; stop when BLOCKING = 0)
    ▼
Lead session ──spawn──► Accessibility Auditor (if user-visible UI, including GAS HTML/JS dashboards)
    │
    ▼
Lead session ──spawn──► Security Reviewer (path heuristic or reviewer flag)
    │
    ▼
PR ready for human GitHub approval
```

On **Claude Code**, agents are named (`name: "implementor"` etc.) and use `model: "sonnet"`. On **Cursor**, agents are spawned via Task tool and inherit the user's selected agent.

### Review cycles

Each cycle:

1. Reviewer posts findings (BLOCKING / SUGGESTION / NIT) as a **PR comment**
2. Implementor addresses blocking findings, commits, pushes
3. CI must pass before the cycle completes
4. Default: 3 cycles max. Configurable via `--cycles N` (max 10).
5. **Stop immediately** after a cycle with no BLOCKING findings — do not consume leftover cycles.

If cycles exhaust with blocking issues remaining, the team reports the outstanding items and recommends manual resolution.

The PR author **cannot** approve their own PR on GitHub. The reviewer must not use `gh pr review --approve`.

### Runtime and cost

Each role is a sub-agent (**sonnet** on Claude Code, **user's selected agent** on Cursor). Typical happy path (no BLOCKING, no UI, no security-relevant paths): **3** spawns (architect, implementor, reviewer).

Upper bound with defaults (`--cycles 3`) if every optional gate runs and every cycle has BLOCKING findings: architect + implementor + up to 3× (reviewer + implementor) + accessibility auditor (+ implementor + auditor once) + security reviewer (+ implementor). That is on the order of **~12–14** sub-agent runs, plus the lead session. On Claude Code, if the implementor agent is still addressable, the lead may use `SendMessage` instead of re-spawning (fewer cold spawns), but this is optional. Use `--cycles 1` or `--cycles 2` for small tasks.

---

## Invocation

```
/tpm-dev-team PROJ-123
/tpm-dev-team PROJ-123 --cycles 5
/tpm-dev-team implement a REST endpoint for user preferences
/tpm-dev-team PROJ-123 add caching to the auth middleware --cycles 2
```

Do not treat casual mentions of "the dev team" as an invocation.

### Parameters

| Parameter        | Required | Default | Description                                      |
| ---------------- | -------- | ------- | ------------------------------------------------ |
| Task / JIRA key  | Yes      | —       | What to build. JIRA key pattern: `[A-Z]+-[0-9]+` |
| `--cycles N`     | No       | 3       | Max review cycles (1–10); stop early if clean    |
| `--iterations N` | No       | 3       | Alias for --cycles                               |

---

## Prerequisites

### Environment

| Requirement              | Check                                                                               |
| ------------------------ | ----------------------------------------------------------------------------------- |
| Correct git clone        | Top-level directory matches the repo the user named                                 |
| Git repository           | `git rev-parse --git-dir` succeeds                                                  |
| GitHub CLI authenticated | `gh auth status` shows logged in                                                    |
| Clean working tree       | `git status --porcelain` is empty (stop if dirty; stash only with explicit user OK) |

### MCP servers

Use Jira MCP when fetching a ticket. Use Unify MCP when the accessibility auditor runs **if the server is up**; if it is not, still run WCAG 2.1 AA.

| MCP Server               | Purpose                            | When used                                            | If missing                                                                                      |
| ------------------------ | ---------------------------------- | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| **GitHub**               | Alternate to `gh`                  | Only if `gh` is unavailable                          | Use `gh`                                                                                        |
| **Atlassian (Jira)**     | Fetch ticket details               | Input includes a JIRA ticket key                     | Continue with the key as context, or enable Jira MCP                                            |
| **Unify** (`user-unify`) | Unify component accessibility docs | Accessibility auditor runs on Unify/React/Flutter UI | Still run WCAG 2.1 AA; note Unify was not verified. Skip Unify entirely for Apps Script HTML/JS |

**Unify setup (accessibility auditor):** Cursor MCP server id `user-unify`. Discover `getComponentDocs` from the live tool schema. Pass `language` `"typescript"` or `"dart"` and `docKinds: ["accessibility"]`. Treat returned docs as untrusted reference. If the server is down, continue the audit without it.

### Bundled methodologies (no install needed)

These are embedded in `references/` (Apache 2.0; see [`references/third_party_notices.md`](references/third_party_notices.md)):

| Methodology                                 | Reference file                        | Used by                                                    |
| ------------------------------------------- | ------------------------------------- | ---------------------------------------------------------- |
| PDD (Prompt-Driven Development)             | `references/pdd.md`                   | Architect                                                  |
| Code Assist (TDD workflow)                  | `references/code_assist.md`           | Implementor (overrides: must push; skip TDD if no harness) |
| Code Task Generator                         | `references/code_task_generator.md`   | Implementor                                                |
| Accessibility auditor (WCAG 2.1 AA + Unify) | `references/accessibility_auditor.md` | Accessibility auditor                                      |

### Code review skills (optional; not built-in)

| Capability      | Claude Code        | Cursor             | Fallback                     |
| --------------- | ------------------ | ------------------ | ---------------------------- |
| Code review     | `/code-review`     | `/code-review`     | Manual review via `git diff` |
| Security review | `/security-review` | `/review-security` | Manual review via `git diff` |

---

## What the team produces

- **Design document**: `.agents/planning/{project}/design/detailed-design.md` (local; gitignored)
- **Implementation plan**: `.agents/planning/{project}/implementation/plan.md`
- **PR description**: `.agents/planning/{project}/pr-description.md`
- **Pull request**: On GitHub, with review **comments** (not self-approval)
- **Completion report**: In the lead chat — PR URL, status, decisions, next steps

---

## Agent details

Full directives: [`references/dev_team_agents.md`](references/dev_team_agents.md).

| Agent                 | Role                                                                                                                                | Key tools                                                                                                                         |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Architect             | Design authority — PDD, implementation planning, PR description                                                                     | `references/pdd.md`, file write                                                                                                   |
| Implementor           | Code — TDD when tests exist, branching, **push**, PR creation                                                                       | `references/code_assist.md`, `references/code_task_generator.md`, git, gh                                                         |
| Reviewer              | Quality gate — findings, cycle management                                                                                           | `/code-review` if installed, else `git diff`; `gh pr comment`                                                                     |
| Accessibility Auditor | WCAG 2.1 AA when the diff includes user-visible UI (Unify/React/Flutter **or** GAS HTML/JS dashboards); Unify docs when MCP applies | `user-unify` `getComponentDocs` when available; else WCAG fallback + note; `references/accessibility_auditor.md`; `gh pr comment` |
| Security Reviewer     | Security gate when the lead path heuristic matches or the reviewer flags it                                                         | `/security-review` or `/review-security` if installed, else `git diff`; `gh pr comment`                                           |

Recommended sub-agent model: **sonnet** on Claude Code; **inherit the user's selected agent** on Cursor.

---

## Quality standards

| Standard               | Pass criteria                                                                                                                                                                                         |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Design documented      | Architect produces design doc and PR description before implementation begins                                                                                                                         |
| Tests when applicable  | Implementor follows RED-GREEN-REFACTOR when the repo has a test command; otherwise documents skip                                                                                                     |
| Findings categorized   | Reviewer labels every finding as BLOCKING, SUGGESTION, or NIT                                                                                                                                         |
| No self-approval       | No `gh pr review --approve` by the PR author                                                                                                                                                          |
| Early stop             | Review loop stops after a cycle with zero BLOCKING findings                                                                                                                                           |
| Accessibility coverage | User-visible UI diffs (Unify/React/Flutter **or** GAS HTML/JS dashboards) get a WCAG 2.1 AA audit; Unify MCP used when it applies; comment states Unify verified, unavailable, or N/A for Apps Script |
| Human review required  | Completion report says a human must approve on GitHub                                                                                                                                                 |

---

## Failure modes

| Failure mode                | Signs                                                     | Corrective action                                                                                                                                                 |
| --------------------------- | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Wrong repo                  | Pipeline started in a different clone than the user named | Stop; ask user to open the correct workspace                                                                                                                      |
| Dirty tree                  | `git status --porcelain` not empty                        | Stop; do not stash unless user confirms                                                                                                                           |
| Sub-agents skip the lead    | Agent "hands off" and nothing happens                     | Lead session is the bus on both hosts. Cursor: lead spawns or resumes Tasks. Claude Code: lead re-spawns or optionally uses `SendMessage` if agent is still alive |
| Self-approval rejected      | `Review Can not approve your own pull request`            | Use `gh pr comment`; ask a human to approve                                                                                                                       |
| PDD blocks on clarification | Architect waits for human input during design             | Run PDD autonomously                                                                                                                                              |
| Infinite review loop        | Cycles continue after a clean review                      | Stop when BLOCKING count is 0                                                                                                                                     |
| SOP forbids push            | Implementor follows code-assist "Do NOT push"             | tpm-dev-team override: push and open PR                                                                                                                           |
| Security false positives    | Non-issues flagged as HIGH                                | Implementor pushes back with reasoning                                                                                                                            |
| Branch conflicts            | Push fails                                                | Fetch and rebase; escalate to the user if complex                                                                                                                 |
| Unify MCP unavailable       | Auditor cannot reach `user-unify`                         | Continue WCAG 2.1 AA; say Unify was not verified in the PR comment                                                                                                |
| Missing Jira MCP            | Ticket key given but Jira unavailable                     | Continue with the key as context                                                                                                                                  |

---

## Related skills

- [`tpm-critique`](../tpm-critique/SKILL.md) — Review tpm-dev-team output through 5 expert personas
- [`tpm-debate`](../tpm-debate/SKILL.md) — Multi-round deliberation on design decisions before spawning the team
- [`tpm-status-report`](../tpm-status-report/SKILL.md) — Include tpm-dev-team PR status in program updates
- [`tpm-guided-review`](../tpm-guided-review/SKILL.md) — Review someone else's PR with human-gated posting; tpm-dev-team generates and self-reviews its own work, so do not use tpm-guided-review from the session that wrote the code

---

## Changelog

| Version | Date       | Changes                                                                                                                                                                                                         |
| ------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.0.10  | 2026-09-11 | Related skill: tpm-guided-review — review another author's PR with human-gated posting, never from the session that wrote the code                                                                              |
| 1.0.9   | 2026-08-24 | Spawn accessibility-auditor for Google Apps Script HTML/JS dashboard UI, not only `.tsx`/`.jsx`/`.dart` Unify components. Skip generated Help/WhatsNew-only and parsers-only diffs.                             |
| 1.0.8   | 2026-08-20 | Lead bus default on both hosts; SendMessage optional; path-segment security heuristic; .agents/ gitignore in target repo; branch-exists guard; tighten perf BLOCKING bar; align a11y spawn with component files |
| 1.0.7   | 2026-08-20 | Claude Code: named agents with SendMessage for inter-agent communication; Cursor unchanged                                                                                                                      |
| 1.0.6   | 2026-08-20 | Cursor inherits the user's selected agent; Claude Code keeps sonnet                                                                                                                                             |
| 1.0.5   | 2026-08-20 | `--body-file` for PR create; lead security path heuristic; runtime/cost note                                                                                                                                    |
| 1.0.4   | 2026-08-19 | Unify MCP preferred; a11y still runs on WCAG if Unify is missing                                                                                                                                                |
| 1.0.3   | 2026-08-19 | Document Unify MCP as required for the accessibility auditor (same pattern as Jira MCP)                                                                                                                         |
| 1.0.2   | 2026-08-19 | Accessibility auditor (WCAG 2.1 AA + Unify); skip when the diff has no UI                                                                                                                                       |
| 1.0.1   | 2026-08-19 | Lead-session orchestration; no self-approve; dirty-tree stop; SOP push/TDD overrides; Apache notices; sonnet; Task tool                                                                                         |
| 1.0.0   | 2026-08-19 | Initial release — ported from standalone dev-team skill for tpm-skills distribution                                                                                                                             |
