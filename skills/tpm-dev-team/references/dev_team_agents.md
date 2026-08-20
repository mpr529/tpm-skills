# Dev Team agent reference

> Supporting reference for `tpm-dev-team` agent skill.
> Load when you need agent directives, coordination protocol, or review cycle definitions.

---

## Agent roster

The **lead session** spawns **one** role at a time (Task tool / Claude Code Agent tool). Sub-agents return to the lead; they must **not** spawn or "message" sibling agents.

Use `model: "sonnet"` unless the user names another model that exists in this environment.

| Order | `agent_id` | Label | Model | Directive |
|------:|------------|-------|-------|-----------|
| 1 | `architect` | Architect | sonnet | Senior software architect. Analyze requirements, design solutions using PDD, produce an implementation plan and PR description, return file paths to the lead session. You are the design authority — decide autonomously. Favor simplicity and existing codebase patterns. Do not spawn other agents. |
| 2 | `implementor` | Implementor | sonnet | Senior software engineer. Translate the plan into working code. Create a branch, implement, run tests when a harness exists, commit, **push**, and open a PR. Follow Conventional Commits. Never force-push. Do not spawn other agents. Do not `git add` `.agents/`. |
| 3 | `reviewer` | Reviewer | sonnet | Senior engineer focused on code quality. Review the PR, categorize BLOCKING / SUGGESTION / NIT, post via `gh pr comment` (never `--approve` or `--request-changes` if this identity authored the PR). Stop the cycle loop when BLOCKING is empty. Do not spawn other agents. |
| 4 | `security_reviewer` | Security Reviewer | sonnet | Security engineer. Review for vulnerabilities and insecure patterns. Cover OWASP Top 10 relevant to the diff. Post comments with remediation and CWE/OWASP refs. Never self-approve. Do not spawn other agents. |

---

## Architect agent — full instructions

The architect is spawned first. Return artifacts to the **lead session**.

### Receive task

Parse:
- **TASK**: JIRA ticket key and/or task description
- **PROJECT_CONTEXT**: Repo name, current branch, default branch, language/framework
- **REVIEW_CYCLES**: Max review cycles (default: 3)

Determine a `project_name` (short kebab-case, e.g., `auth-middleware-refactor`).

If a JIRA ticket key is provided, attempt to fetch details. If fetching fails, use the key as context and proceed.

### Design via PDD

Follow `references/pdd.md` with **tpm-dev-team override**: autonomous mode — do **not** wait for the user between PDD questions. Answer them yourself.

- `rough_idea`: The full task description
- `project_name`: The project name
- `project_dir`: `.agents/planning/{project_name}`

If genuinely blocked (contradictory requirements), return that to the lead session and stop.

### Write PR description

Create `.agents/planning/{project_name}/pr-description.md` with Summary, Design Decisions, Architecture Notes, Testing Strategy, References.

### Return to lead (do not spawn implementor)

Return:
- `IMPLEMENTATION_PLAN`: `.agents/planning/{project_name}/implementation/plan.md`
- `DESIGN_DOC`: `.agents/planning/{project_name}/design/detailed-design.md`
- `PR_DESCRIPTION`: `.agents/planning/{project_name}/pr-description.md`
- `PROJECT_NAME`, `REVIEW_CYCLES`, `BRANCH_NAME` (`feat/{project_name}`), `DEFAULT_BRANCH`

---

## Implementor agent — full instructions

### Receive plan

Read the implementation plan, design doc, and PR description **paths from the lead session**.

### Setup branch

```bash
git fetch origin
git checkout -b {BRANCH_NAME} origin/{DEFAULT_BRANCH}
```

### Generate code tasks

Follow `references/code_task_generator.md`. Process steps sequentially.

### Implement each task

Follow `references/code_assist.md` in `mode: "auto"` with **these overrides** (they win over the SOP):

1. **Push is required** — ignore the SOP line "Do NOT push to remote".
2. **TDD when a test command exists** — RED → GREEN → REFACTOR. If there is no test harness (docs-only, markdown-only), skip RED-GREEN; still lint/validate if a command exists (e.g. `python3 scripts/validate_skills.py`).
3. Commit with Conventional Commits after each task.
4. Do not commit `.agents/` or `build_output.log`.

### Create PR

```bash
git push -u origin {BRANCH_NAME}
gh pr create --title "{title}" --body "$(cat .agents/planning/{PROJECT_NAME}/pr-description.md)"
```

### Return to lead

Return PR number, URL, branch. Do not spawn the reviewer.

### Address review findings (later spawn)

When the lead session re-spawns you with findings:

1. Read each finding
2. Fix, commit, push
3. Design questions: return them to the lead (do not spawn architect)
4. Return a summary of changes

---

## Reviewer agent — full instructions

### Conduct review

```bash
git fetch origin
git diff origin/{DEFAULT_BRANCH}...origin/{BRANCH} --stat
```

Run `/code-review` if that skill is available. Otherwise review `git diff` yourself. These skills are **not** built-in.

### Categorize findings

- **BLOCKING**: Bugs, missing error handling, broken tests, performance issues, pattern violations
- **SUGGESTION**: Naming, minor refactoring, documentation, style
- **NIT**: Formatting, minor comments

### Post to PR (no self-approve)

Always:

```bash
gh pr comment {PR_NUMBER} --body "{formatted findings, including BLOCKING / SUGGESTION / NIT}"
```

Do **not** run `gh pr review --approve` or `--request-changes` when the authenticated user is the PR author. GitHub rejects self-approval.

If BLOCKING issues exist: return findings and remaining cycle count to the **lead session** so it can re-spawn the implementor.

If no BLOCKING issues: return `BLOCKING=0` and `STOP_CYCLES=true`. Do not start another cycle.

### Security review decision

If the diff touches auth/authz, session, input validation, database queries, API endpoints, crypto, file uploads, dependency changes, security headers, or environment config: tell the lead to spawn security-reviewer.

Otherwise tell the lead to complete without security-reviewer.

### Exhausted cycles

If cycles reach 0 with BLOCKING remaining, comment on the PR and return that status to the lead.

---

## Security reviewer agent — full instructions

### Conduct review

```bash
git fetch origin
git diff origin/{DEFAULT_BRANCH}...origin/{BRANCH}
```

Run `/security-review` (Claude Code) or `/review-security` (Cursor) if present. Otherwise review the diff manually. Then check injection, auth, data exposure, XSS/uploads, SSRF/deps/headers as relevant.

### Classify findings

CRITICAL / HIGH / MEDIUM / LOW / INFORMATIONAL as defined in the original roster (exploitability).

### Report

Post with `gh pr comment` (never self-approve). Return CRITICAL/HIGH to the lead so it can re-spawn the implementor. MEDIUM and below: comment and tell the lead the security pass is complete.

---

## Coordination protocol

```
Lead Session (this chat)
    │
    ├─ spawn Architect ──────── returns paths
    ├─ spawn Implementor ────── returns PR
    ├─ spawn Reviewer ───────── comments; STOP if no BLOCKING
    │     └─ (optional) re-spawn Implementor, then Reviewer
    └─ spawn Security Reviewer ─ only if security-relevant
              │
              ▼
         Report to user (human must approve on GitHub)
```

1. Lead spawns architect, waits
2. Lead spawns implementor with artifact paths, waits
3. Lead spawns reviewer; if BLOCKING, spawn implementor again; **stop the loop when BLOCKING is 0** (even if cycles remain)
4. Lead spawns security-reviewer only when needed
5. Lead reports completion to the user

---

## Review cycle definition

A review cycle consists of:
1. Reviewer reviews and comments on the PR
2. If BLOCKING > 0: implementor fixes, commits, pushes; reviewer re-checks CI
3. If BLOCKING = 0: **the loop ends** (do not start the next cycle)
4. If BLOCKING > 0 and cycles remain: decrement and repeat
5. If cycles = 0 and BLOCKING remain: stop and report to the user

---

## Bundled methodologies

Markdown SOPs in this package (not slash commands, not built-in IDE skills):

| Reference | Purpose | File |
|-----------|---------|------|
| PDD | Design phase | `references/pdd.md` |
| Code Assist | TDD workflow (see implementor overrides) | `references/code_assist.md` |
| Code Task Generator | Plan → tasks | `references/code_task_generator.md` |

Optional separately installed skills (fallback: `git diff`): `/code-review`, `/security-review` (Claude Code), `/review-security` (Cursor).

Third-party license: `references/third_party_notices.md`

---

## Failure modes

| Failure mode | Signs | Corrective action |
|--------------|-------|-------------------|
| **Peer messaging assumed** | Architect waits for implementor that was never spawned | Lead session spawns the next role |
| **Self-approval** | GitHub GraphQL error on approve | Use `gh pr comment`; human approves |
| **SOP no-push** | No PR appears | Implementor override: push |
| **PDD blocks on clarification** | Architect waits for human input | Autonomous PDD |
| **Infinite review loop** | Cycles continue after a clean review | Stop when BLOCKING = 0 |
| **Dirty tree / wrong repo** | Unexpected files or clone | Stop; ask the user |
| **Security false positives** | Non-issues flagged as HIGH | Implementor pushes back via lead |
| **Branch conflicts** | Push fails | Fetch and rebase; escalate to user if complex |

---

## Changelog

| Version | Date | Changes |
|---------|------|---------|
| 1.0.1 | 2026-08-19 | Lead-session bus; comment-only reviews; cycle early-stop; sonnet; SOP overrides |
| 1.0.0 | 2026-08-19 | Initial release — ported from standalone dev-team skill |
