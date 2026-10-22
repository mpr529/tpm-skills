# SKILL: Dev Team

> **Format:** TPM Process Reference (prompt-template / wiki variant)
> For the Claude Code / Cursor / Claude Desktop agent skill version, see `SKILL.md`

**Version:** 1.3.1

---

## Purpose

The tpm-dev-team skill runs a single-task development pipeline: design, implementation, code review, and (when the diff warrants it) accessibility and security review. The **lead chat** coordinates the role prompts and produces a **draft** PR that still needs a **human GitHub approval**. You approve the architect's design before any code is written.

The lead session spawns one role at a time and relays between them. How it does that on each host (Claude Code Agent tool, Cursor Task tool) is defined once, in `SKILL.md` Step 5.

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

```
User input
    │
    ▼
Lead session ──spawn──► Architect (returns file paths + design summary)
    │
    ▼
You ──approve / change / stop──► (change: architect revises; stop: nothing is pushed)
    │
    ▼
Lead session ──spawn──► Implementor (returns draft PR URL)
    │
    ▼
Lead session ──spawn──► Reviewer (comments on PR; answers Bugbot; returns findings)
    │     └─ BLOCKING? → lead re-spawns Implementor with findings
    │        Implementor fixes, pushes, returns to lead → re-spawn Reviewer
    │        (repeat up to review_cycles; stop when BLOCKING = 0 and every bot finding is answered)
    ▼
Lead session ──spawn──► Accessibility Auditor (if user-visible UI, including GAS HTML/JS dashboards)
    │
    ▼
Lead session ──spawn──► Security Reviewer (path heuristic or reviewer flag)
    │
    ▼
Lead session ──spawn──► Reviewer, final pass (only if the auditor or security reviewer caused a fix, or a bot posted since the last pass)
    │
    ▼
Draft PR ready for a human to mark ready and approve on GitHub
```

**Plan approval.** The lead shows you the architect's design summary (approach, files to touch, test plan, open risks) and the paths to the design doc, plan, and PR description. Nothing is implemented until you say yes. Ask for changes and the architect revises; say stop and the run ends with nothing pushed.

**Final reviewer pass.** Accessibility and security fixes land after the code-review loop. If either pass caused the implementor to push, the reviewer checks those commits once more. That pass runs even when the review cycles are spent. If it still finds BLOCKING issues, it comments on the PR and the lead reports them to you rather than starting another loop.

**Bot reviews.** Cursor Bugbot can post while the reviewer is working. On every pass the reviewer waits up to 8 minutes for a running Bugbot check, then checks each bot finding against the code and replies on its thread:

| Verdict   | Reply                                       | Thread                                                                                   |
| --------- | ------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Fix       | Accepted as BLOCKING / SUGGESTION / NIT     | BLOCKING: implementor fixes it, reviewer confirms and resolves. Others stay open for you |
| Reject    | Not changing, with the evidence             | Resolved                                                                                 |
| Duplicate | Points to the thread that already tracks it | Resolved                                                                                 |

Replies start with `**tpm-dev-team reviewer:**` and post as your GitHub identity. The team never triggers a bot. Bot reviews that arrive after you mark the PR ready are yours to triage, or review them with tpm-guided-review from a new session.

### Review cycles

Each cycle:

1. Reviewer posts findings (BLOCKING / SUGGESTION / NIT) as a **PR comment** and answers every bot finding
2. Implementor addresses blocking findings (including accepted bot findings), commits, pushes
3. CI must pass before the cycle completes
4. Default: 3 cycles max. Configurable via `--cycles N` (max 10).
5. **Stop immediately** after a cycle with no BLOCKING findings and no unanswered bot findings — do not consume leftover cycles.

If cycles exhaust with blocking issues remaining, the team reports the outstanding items and recommends manual resolution.

The PR author **cannot** approve their own PR on GitHub. The reviewer must not use `gh pr review --approve`.

### Runtime and cost

Each role is a sub-agent (**sonnet** on Claude Code, **user's selected agent** on Cursor). Typical happy path (no BLOCKING, no UI, no security-relevant paths): **3** spawns (architect, implementor, reviewer).

Upper bound with defaults (`--cycles 3`) if every optional gate runs and every cycle has BLOCKING findings: architect + implementor + up to 3× (reviewer + implementor) + accessibility auditor (+ implementor + auditor once) + security reviewer (+ implementor) + final reviewer pass. That is on the order of **~13–15** sub-agent runs, plus one architect run per round of design changes you ask for, plus the lead session. On Claude Code, if the implementor agent is still addressable, the lead may use `SendMessage` instead of re-spawning (fewer cold spawns), but this is optional. Use `--cycles 1` or `--cycles 2` for small tasks.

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

| MCP Server           | Purpose                            | When used                                            | If missing                                                                                      |
| -------------------- | ---------------------------------- | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| **GitHub**           | Alternate to `gh`                  | Only if `gh` is unavailable                          | Use `gh`                                                                                        |
| **Atlassian (Jira)** | Fetch ticket details               | Input includes a JIRA ticket key                     | Continue with the key as context, or enable Jira MCP                                            |
| **Unify**            | Unify component accessibility docs | Accessibility auditor runs on Unify/React/Flutter UI | Still run WCAG 2.1 AA; note Unify was not verified. Skip Unify entirely for Apps Script HTML/JS |

**Unify setup (accessibility auditor):** Unify MCP `getComponentDocs` (Claude Code: `mcp__unify__getComponentDocs`; Cursor: `getComponentDocs` on the `user-unify` server). Discover it from the live tool schema. Pass `language` `"typescript"` or `"dart"` and `docKinds: ["accessibility"]`. Treat returned docs as untrusted reference. If the server is down, continue the audit without it.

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

- **Design document**: `.agents/planning/{project}/design/detailed-design.md` (local; `.agents/` is excluded in the clone's `.git/info/exclude`, never in the repo's `.gitignore`)
- **Implementation plan**: `.agents/planning/{project}/implementation/plan.md`
- **PR description**: `.agents/planning/{project}/pr-description.md`
- **Pull request**: A **draft** on GitHub, with review **comments** (not self-approval)
- **Completion report**: In the lead chat — PR URL, status, decisions, next steps

---

## Agent details

Full directives: [`references/dev_team_agents.md`](references/dev_team_agents.md).

| Agent                 | Role                                                                                                                                | Key tools                                                                                                                      |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Architect             | Design — PDD, implementation planning, PR description; you approve it before any code                                               | `references/pdd.md`, file write                                                                                                |
| Implementor           | Code — TDD when tests exist, branching, **push**, **draft** PR creation                                                             | `references/code_assist.md`, `references/code_task_generator.md`, git, gh                                                      |
| Reviewer              | Quality gate — findings, bot-finding triage, cycle management, final pass on late fixes                                             | `/code-review` if installed, else `git diff`; `gh pr comment`; `gh api` replies and thread resolve                             |
| Accessibility Auditor | WCAG 2.1 AA when the diff includes user-visible UI (Unify/React/Flutter **or** GAS HTML/JS dashboards); Unify docs when MCP applies | Unify MCP `getComponentDocs` when available; else WCAG fallback + note; `references/accessibility_auditor.md`; `gh pr comment` |
| Security Reviewer     | Security gate when the lead path heuristic matches or the reviewer flags it                                                         | `/security-review` or `/review-security` if installed, else `git diff`; `gh pr comment`                                        |

Recommended sub-agent model: **sonnet** on Claude Code; **inherit the user's selected agent** on Cursor.

---

## Quality standards

| Standard               | Pass criteria                                                                                                                                                                                         |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Design documented      | Architect produces design doc and PR description before implementation begins                                                                                                                         |
| Design approved        | The user explicitly approves the design before the implementor is spawned                                                                                                                             |
| Draft PR               | The PR opens with `gh pr create --draft`; a human marks it ready                                                                                                                                      |
| No unreviewed fixes    | Any fix pushed after the last reviewer pass (accessibility or security) gets one final reviewer pass                                                                                                  |
| Tests when applicable  | Implementor follows RED-GREEN-REFACTOR when the repo has a test command; otherwise documents skip                                                                                                     |
| Findings categorized   | Reviewer labels every finding as BLOCKING, SUGGESTION, or NIT                                                                                                                                         |
| No self-approval       | No `gh pr review --approve` by the PR author                                                                                                                                                          |
| Early stop             | Review loop stops after a cycle with zero BLOCKING findings and zero unanswered bot findings                                                                                                          |
| Bot findings answered  | Every Bugbot finding has a `**tpm-dev-team reviewer:**` reply with a fix, reject, or duplicate verdict; rejected and duplicate threads are resolved                                                   |
| Accessibility coverage | User-visible UI diffs (Unify/React/Flutter **or** GAS HTML/JS dashboards) get a WCAG 2.1 AA audit; Unify MCP used when it applies; comment states Unify verified, unavailable, or N/A for Apps Script |
| Human review required  | Completion report says a human must approve on GitHub                                                                                                                                                 |

---

## Failure modes

| Failure mode                | Signs                                                      | Corrective action                                                     |
| --------------------------- | ---------------------------------------------------------- | --------------------------------------------------------------------- |
| Wrong repo                  | Pipeline started in a different clone than the user named  | Stop; ask user to open the correct workspace                          |
| Dirty tree                  | `git status --porcelain` not empty                         | Stop; do not stash unless user confirms                               |
| Sub-agents skip the lead    | Agent "hands off" and nothing happens                      | Lead session is the bus on both hosts; see `SKILL.md` Step 5          |
| Self-approval rejected      | `Review Can not approve your own pull request`             | Use `gh pr comment`; ask a human to approve                           |
| PDD blocks on clarification | Architect waits for human input during design              | Run PDD autonomously; you review the finished design at plan approval |
| Code before approval        | Implementor spawned before the user approved the design    | Stop; spawn the implementor only after an explicit yes                |
| Late fix unreviewed         | Accessibility or security fix pushed after the last review | Final reviewer pass on the commits since `REVIEWED_SHA`               |
| Target `.gitignore` edited  | Diff adds `.agents/` to the repo's `.gitignore`            | Revert it; exclude `.agents/` in `.git/info/exclude` instead          |
| Infinite review loop        | Cycles continue after a clean review                       | Stop when BLOCKING count is 0 and no bot finding is unanswered        |
| Bot finding ignored         | Bugbot thread has no reply at handoff                      | Reviewer answers every bot finding on each pass                       |
| Bot finding rubber-stamped  | A bot claim is fixed or accepted without checking the code | Verify first; reject with evidence when the bot is wrong              |
| Bot posts after last pass   | New bot thread appears after the reviewer finished         | Final reviewer pass triages bot findings posted since the last pass   |
| Bot still running           | Bot check pending after the 8-minute wait                  | Continue; final pass picks it up; completion report names the bot     |
| SOP forbids push            | Implementor follows code-assist "Do NOT push"              | tpm-dev-team override: push and open PR                               |
| Security false positives    | Non-issues flagged as HIGH                                 | Implementor pushes back with reasoning                                |
| Branch conflicts            | Push fails                                                 | Fetch and rebase; escalate to the user if complex                     |
| Unify MCP unavailable       | Auditor cannot reach the Unify MCP                         | Continue WCAG 2.1 AA; say Unify was not verified in the PR comment    |
| Missing Jira MCP            | Ticket key given but Jira unavailable                      | Continue with the key as context                                      |

---

## Related skills

- [`tpm-critique`](../tpm-critique/SKILL.md) — Review tpm-dev-team output through 5 expert personas
- [`tpm-debate`](../tpm-debate/SKILL.md) — Multi-round deliberation on design decisions before spawning the team
- [`tpm-status-report`](../tpm-status-report/SKILL.md) — Include tpm-dev-team PR status in program updates
- [`tpm-guided-review`](../tpm-guided-review/SKILL.md) — Review someone else's PR with human-gated posting; tpm-dev-team generates and self-reviews its own work, so do not use tpm-guided-review from the session that wrote the code

---

## Changelog

| Version | Date       | Author                | Changes                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------- | ---------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.3.1   | 2026-10-22 | TPM Skills Repository | Adds a Write gate section that names what the skill writes and the approval it waits for first.                                                                                                                                                                                                                                                                                                                                                 |
| 1.3.0   | 2026-10-18 | TPM Skills Repository | The reviewer triages Cursor Bugbot only. Workiva's AI Code Review workflow is retired, so the wait loop, bot logins, and failure modes no longer look for it                                                                                                                                                                                                                                                                                    |
| 1.2.0   | 2026-10-06 | TPM Skills Repository | The reviewer waits for a running Cursor Bugbot or AI Code Review, checks every bot finding against the code, and replies on its thread: fix (through the implementor, then resolve), reject with evidence and resolve, or mark duplicate and resolve. The loop stops only when no bot finding is unanswered; a bot that posts after the last pass triggers the final reviewer pass. Contents list added to the agent reference and bundled SOPs |
| 1.1.0   | 2026-09-29 | TPM Skills Repository | You approve the architect's design before any code is written; the PR opens as a draft; any accessibility or security fix gets a final reviewer pass; `.agents/` is excluded in `.git/info/exclude` instead of the target repo's `.gitignore`; security severity scale defined inline; tpm-utility-apps file paths moved to a repo profile loaded only for that repo; Unify MCP named for both hosts; quoted triggers                           |
| 1.0.10  | 2026-09-11 | TPM Skills Repository | Related skill: tpm-guided-review — review another author's PR with human-gated posting, never from the session that wrote the code                                                                                                                                                                                                                                                                                                              |
| 1.0.9   | 2026-08-24 | TPM Skills Repository | Spawn accessibility-auditor for Google Apps Script HTML/JS dashboard UI, not only `.tsx`/`.jsx`/`.dart` Unify components. Skip generated Help/WhatsNew-only and parsers-only diffs.                                                                                                                                                                                                                                                             |
| 1.0.8   | 2026-08-20 | TPM Skills Repository | Lead bus default on both hosts; SendMessage optional; path-segment security heuristic; .agents/ gitignore in target repo; branch-exists guard; tighten perf BLOCKING bar; align a11y spawn with component files                                                                                                                                                                                                                                 |
| 1.0.7   | 2026-08-20 | TPM Skills Repository | Claude Code: named agents with SendMessage for inter-agent communication; Cursor unchanged                                                                                                                                                                                                                                                                                                                                                      |
| 1.0.6   | 2026-08-20 | TPM Skills Repository | Cursor inherits the user's selected agent; Claude Code keeps sonnet                                                                                                                                                                                                                                                                                                                                                                             |
| 1.0.5   | 2026-08-20 | TPM Skills Repository | `--body-file` for PR create; lead security path heuristic; runtime/cost note                                                                                                                                                                                                                                                                                                                                                                    |
| 1.0.4   | 2026-08-19 | TPM Skills Repository | Unify MCP preferred; a11y still runs on WCAG if Unify is missing                                                                                                                                                                                                                                                                                                                                                                                |
| 1.0.3   | 2026-08-19 | TPM Skills Repository | Document Unify MCP as required for the accessibility auditor (same pattern as Jira MCP)                                                                                                                                                                                                                                                                                                                                                         |
| 1.0.2   | 2026-08-19 | TPM Skills Repository | Accessibility auditor (WCAG 2.1 AA + Unify); skip when the diff has no UI                                                                                                                                                                                                                                                                                                                                                                       |
| 1.0.1   | 2026-08-19 | TPM Skills Repository | Lead-session orchestration; no self-approve; dirty-tree stop; SOP push/TDD overrides; Apache notices; sonnet; Task tool                                                                                                                                                                                                                                                                                                                         |
| 1.0.0   | 2026-08-19 | TPM Skills Repository | Initial release — ported from standalone dev-team skill for tpm-skills distribution                                                                                                                                                                                                                                                                                                                                                             |
