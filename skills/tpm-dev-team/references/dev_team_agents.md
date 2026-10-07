# Dev Team agent reference

> Supporting reference for `tpm-dev-team` agent skill.
> Load when you need agent directives or review cycle definitions.

## Contents

- Agent roster
- Architect agent — full instructions
- Implementor agent — full instructions
- Reviewer agent — full instructions
- Security reviewer agent — full instructions
- Accessibility auditor agent — full instructions
- Coordination protocol
- Review cycle definition
- Bundled methodologies
- Failure modes

---

## Agent roster

**Coordination and sub-agent model:** defined once, in `SKILL.md` Step 5. Every role takes its inputs from the lead session and returns to it; no role spawns another or skips ahead.

| Order | `agent_id`              | Label                 | Model        | Directive                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ----: | ----------------------- | --------------------- | ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
|     1 | `architect`             | Architect             | host default | Senior software architect. Analyze requirements, design solutions using PDD, produce an implementation plan and PR description, return file paths to the lead session. Answer PDD's clarifying questions yourself; the user approves the finished design at the lead's plan-approval checkpoint before any code is written. Favor simplicity and existing codebase patterns. Do not spawn other agents.                                                                                                                                                                                                                                                                                                                                                                                                         |
|     2 | `implementor`           | Implementor           | host default | Senior software engineer. Translate the plan into working code. Create a branch, implement, run tests when a harness exists, commit, **push**, and open a **draft** PR. Follow Conventional Commits. Never force-push. Do not spawn other agents. Do not `git add` `.agents/`, and never edit the target repo's `.gitignore` for it (the lead excludes it in `.git/info/exclude`). When re-spawned or messaged with review findings, fix them in-place.                                                                                                                                                                                                                                                                                                                                                         |
|     3 | `reviewer`              | Reviewer              | host default | Senior engineer focused on code quality. Review the PR, categorize BLOCKING / SUGGESTION / NIT, post via `gh pr comment` (never `--approve` or `--request-changes` if this identity authored the PR). Then triage every Bugbot and AI Code Review finding: wait for a running bot, verify, fix (via the implementor), reject with evidence, or mark duplicate, and reply on its thread. Stop the cycle loop only when BLOCKING is empty and no bot finding is unanswered. Do not spawn other agents. Return BLOCKING findings (yours and accepted bot findings) and the head SHA you reviewed to the lead session so it can re-spawn or message the implementor. Performance issues are BLOCKING only when they cause measurable regression or violate documented SLAs — not for style or theoretical overhead. |
|     4 | `accessibility_auditor` | Accessibility Auditor | host default | Accessibility specialist. Audit the PR diff against WCAG 2.1 AA using `references/accessibility_auditor.md`. Prefer Unify MCP `getComponentDocs` (see `SKILL.md` Prerequisites); if Unify is missing, still complete the WCAG audit and note that in the PR comment. Detect React vs Flutter. Critical/Major = BLOCKING. Never self-approve. Do not spawn other agents.                                                                                                                                                                                                                                                                                                                                                                                                                                         |
|     5 | `security_reviewer`     | Security Reviewer     | host default | Security engineer. Review for vulnerabilities and insecure patterns. Cover OWASP Top 10 relevant to the diff. Classify with the severity scale below; CRITICAL/HIGH = BLOCKING. Post comments with remediation and CWE/OWASP refs. Never self-approve. Do not spawn other agents.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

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

Follow `references/pdd.md` with **tpm-dev-team override**: autonomous mode — do **not** wait for the user between PDD questions. Answer them yourself. The user reviews the finished design at the lead's plan-approval checkpoint instead. If the lead re-spawns you with the user's feedback, revise the same artifacts and return the paths again.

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
- `DESIGN_SUMMARY`: 5–10 lines for the user — approach, files to touch, test plan, open risks
- `PROJECT_NAME`, `REVIEW_CYCLES`, `BRANCH_NAME` (`feat/{project_name}`), `DEFAULT_BRANCH`

---

## Implementor agent — full instructions

### Receive plan

Read the implementation plan, design doc, and PR description **paths from the lead session**.

### Setup branch

```bash
git fetch origin
git checkout -b {BRANCH_NAME} origin/{DEFAULT_BRANCH} 2>/dev/null || git checkout {BRANCH_NAME}
```

### Generate code tasks

Follow `references/code_task_generator.md`. Process steps sequentially.

### Implement each task

Follow `references/code_assist.md` in `mode: "auto"` with **these overrides** (they win over the SOP):

1. **Push is required** — ignore the SOP line "Do NOT push to remote".
2. **TDD when a test command exists** — RED → GREEN → REFACTOR. If there is no test harness (docs-only, markdown-only), skip RED-GREEN; still lint/validate if a command exists (e.g. `python3 scripts/validate_skills.py`).
3. Commit with Conventional Commits after each task.
4. Do not commit `.agents/` or `build_output.log`.
5. Never edit the target repo's `.gitignore` to hide `.agents/`. The lead excludes it in `.git/info/exclude`; if `git check-ignore -q .agents/` still fails, append `.agents/` to `$(git rev-parse --git-path info/exclude)` before the first commit.
6. Only `git add` explicit source paths — never use `git add -A` or `git add .`.

### Create PR

```bash
git push -u origin {BRANCH_NAME}
gh pr create --draft --title "{title}" --body-file .agents/planning/{project_name}/pr-description.md
```

Always open the PR as a draft. Never mark it ready (`gh pr ready`); a human does that.

### Return to lead

Return PR number, URL, branch. Do not spawn the reviewer.

### Address review findings (re-spawn or message)

The lead re-spawns you with findings (or resumes or messages you; see `SKILL.md` Step 5). Either way:

1. Read each finding, including accepted bot findings (they carry a `thread_id`)
2. Fix, commit, push
3. Design questions: return them to the lead (do not spawn architect)
4. Return a summary of changes and a `FIXED` list mapping each finding (or `thread_id`) to the commit SHA that fixed it
5. Do not reply to or resolve bot threads; the reviewer does that after it checks the fix

---

## Reviewer agent — full instructions

### Conduct review

```bash
git fetch origin
git diff origin/{DEFAULT_BRANCH}...origin/{BRANCH} --stat
```

Run `/code-review` if that skill is available. Otherwise review `git diff` yourself. These skills are **not** built-in.

### Categorize findings

- **BLOCKING**: Bugs, missing error handling, broken tests, measurable performance regressions (not theoretical overhead or style), pattern violations
- **SUGGESTION**: Naming, minor refactoring, documentation, style
- **NIT**: Formatting, minor comments

### Triage bot reviews

Run after your own review on every pass, including the final pass. Bugbot or AI Code Review can start while you are reviewing, so check for them last.

Copy this checklist and track it:

```
Bot triage:
- [ ] Wait for running bot checks (cap: 8 minutes)
- [ ] List unanswered bot findings
- [ ] Verify each finding against the code at origin/{BRANCH}
- [ ] Reply to each, and resolve where the table says to
- [ ] Close out bot findings the implementor fixed since the last pass
```

**1. Wait for running bot checks.** Fill `{OWNER}` and `{REPO}` from `gh pr view {PR_NUMBER} --json url`. The PR title goes in a shell variable, never into the jq program, so an apostrophe in it cannot break the quoting. Poll every 60 seconds, at most 8 times. Eight one-minute polls fit inside one 10-minute shell call; anything a bot posts later is picked up by the final pass.

```bash
PR_TITLE=$(gh pr view {PR_NUMBER} -R {OWNER}/{REPO} --json title -q .title)
for i in 1 2 3 4 5 6 7 8; do
  running=$(gh pr checks {PR_NUMBER} -R {OWNER}/{REPO} --json name,workflow,bucket \
    -q '.[] | select((.workflow | test("AI Code Review"; "i")) or (.name | test("bugbot"; "i"))) | select(.bucket == "pending") | .name')
  # A /ai-review-requested comment runs AI Code Review on the default branch, so it is not a PR check.
  running="$running$(gh run list -R {OWNER}/{REPO} --workflow 'AI Code Review' --event issue_comment -L 10 \
    --json status,displayTitle -q '.[] | select(.status != "completed") | .displayTitle' 2>/dev/null | grep -Fx -- "$PR_TITLE")"
  [ -z "$running" ] && break
  echo "waiting on: $running"; sleep 60
done
```

`gh pr checks` exits 8 while any check is pending; read the output, not the exit code. In repos without a workflow named `AI Code Review`, the `gh run list` call fails silently and adds nothing. If a bot is still pending after the last poll, record its name as `BOT_PENDING` and continue.

Do not trigger a bot yourself (`/ai-review-requested`, `bugbot run`). Workiva's AI Code Review runs when a PR is opened as or marked ready for review, so a draft PR often has none yet; that is not a failure.

**2. List bot findings.** Bot logins: `cursor[bot]` (Bugbot) and `github-actions[bot]` (AI Code Review). GraphQL drops the `[bot]` suffix, so match `cursor` and `github-actions` there. Ignore Rosie, rmconsole, codecov, and Bugbot "Skipping Bugbot" notices.

```bash
# Inline threads (paginate while pageInfo.hasNextPage; pass endCursor as -f after=)
gh api graphql -f query='
  query($owner:String!,$repo:String!,$n:Int!,$after:String){
    repository(owner:$owner,name:$repo){ pullRequest(number:$n){
      reviewThreads(first:100, after:$after){
        pageInfo{ hasNextPage endCursor }
        nodes{ id isResolved path line comments(first:20){
          nodes{ databaseId author{login} body createdAt } } } } } } }' \
  -f owner={OWNER} -f repo={REPO} -F n={PR_NUMBER}

# Review summaries and top-level comments
gh api "repos/{OWNER}/{REPO}/pulls/{PR_NUMBER}/reviews" --paginate
gh api "repos/{OWNER}/{REPO}/issues/{PR_NUMBER}/comments" --paginate
```

A finding is **unanswered** when its thread is unresolved, the first comment is from a bot, and no reply starts with `**tpm-dev-team reviewer:**`. A point that appears only in a bot's review summary or top-level comment (no inline thread) is unanswered until your PR comment quotes it.

**3. Verify each finding.** A bot claim is a candidate, not evidence. Open the cited lines at `origin/{BRANCH}` and decide:

| Verdict   | When                                                                               | Reply (prefix `**tpm-dev-team reviewer:**`)                       | Resolve the thread?                                                                    |
| --------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| FIX       | Real problem in this diff. Categorize it BLOCKING / SUGGESTION / NIT like your own | "Accepted as {category}: {one line}." BLOCKING adds "Fixing now." | BLOCKING: after the fix lands (step 5). Otherwise: no, leave it for the human reviewer |
| REJECT    | Wrong, already handled, outside this diff, or against a documented repo convention | "Not changing: {evidence: `path:line`, test, or rule}."           | Yes                                                                                    |
| DUPLICATE | Same point as one of your findings or another bot thread                           | "Same as {link}; tracked there."                                  | Yes                                                                                    |

**4. Reply and resolve.**

```bash
# Reply on an inline thread (COMMENT_ID = databaseId of the bot's first comment)
gh api -X POST "repos/{OWNER}/{REPO}/pulls/{PR_NUMBER}/comments/{COMMENT_ID}/replies" \
  -f body="**tpm-dev-team reviewer:** {reply}"

# Resolve a thread (THREAD_ID = reviewThreads node id)
gh api graphql -f query='mutation($id:ID!){ resolveReviewThread(input:{threadId:$id}){ thread{ isResolved } } }' \
  -f id={THREAD_ID}
```

Without `gh`, reply with the GitHub MCP `add_reply_to_pull_request_comment` tool (Claude Code: `mcp__github__add_reply_to_pull_request_comment`; Cursor: `add_reply_to_pull_request_comment` on the GitHub server). The GitHub MCP has no thread-resolve tool: reply only, and tell the lead which threads are still unresolved. Answer summary-only findings in a `Bot findings` section of your PR comment, one line each with the verdict.

**5. Close out fixed findings.** For each `thread_id` in the implementor's `FIXED` list, confirm the fix at `origin/{BRANCH}`. Then reply "Fixed in {sha}." and resolve. If the fix is incomplete, keep the finding BLOCKING and say why in the reply.

Never reply to or resolve a human's thread. Never resolve a bot thread you have not replied to.

Return to the lead with your findings: `BOT_FINDINGS` (each with `thread_id`, verdict, category), `BOT_UNANSWERED` (count; 0 when you finished), `BOT_PENDING` (bot names still running, or none), and `BOT_TRIAGE_AT` (UTC time you listed the findings).

### Post to PR (no self-approve)

Always:

```bash
gh pr comment {PR_NUMBER} --body "{formatted findings, including BLOCKING / SUGGESTION / NIT}"
```

Do **not** run `gh pr review --approve` or `--request-changes` when the authenticated user is the PR author. GitHub rejects self-approval.

Return `REVIEWED_SHA` (`git rev-parse origin/{BRANCH}` at the time you reviewed) with every result.

If BLOCKING issues exist (yours or accepted bot findings): return findings and remaining cycle count to the **lead session** so it can re-spawn the implementor.

If no BLOCKING issues and `BOT_UNANSWERED=0`: return `BLOCKING=0` and `STOP_CYCLES=true`. Do not start another cycle.

### Final pass

When the lead spawns you for the final pass, review only the commits pushed after the accessibility and security passes, then run **Triage bot reviews** for any bot finding posted since `BOT_TRIAGE_AT`:

```bash
git fetch origin
git diff {REVIEWED_SHA}..origin/{BRANCH}
```

Same categories and the same comment-only rule. A BLOCKING bot finding here gets a FIX reply that says it is left for the human reviewer, not "Fixing now". Return any BLOCKING findings to the lead; this pass does not start another fix cycle.

### Security review decision

Tell the lead whether you think the diff is security-relevant. The **lead session** still runs the path heuristic in SKILL.md Step 5 as a backstop — do not skip security solely because this agent omitted the flag.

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

Rate each finding by exploitability and impact in this diff's deployed context:

| Severity      | Meaning                                                                                                                                                                           | Lead action  |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| CRITICAL      | Exploitable now by an unauthenticated or low-privilege actor with no unusual preconditions: remote code execution, auth bypass, secret or credential exposure, bulk data exposure | BLOCKING     |
| HIGH          | Exploitable with a realistic precondition (an authenticated user, one crafted input): injection, stored XSS, privilege escalation, IDOR on sensitive data, SSRF to internal hosts | BLOCKING     |
| MEDIUM        | Needs unlikely preconditions or user interaction, or has limited impact: reflected XSS behind other mitigations, missing rate limiting, internals leaked in error messages        | Comment only |
| LOW           | Defense-in-depth gap with no demonstrated exploit path: a missing security header, an overly broad but unused permission                                                          | Comment only |
| INFORMATIONAL | Hardening advice or an observation; no vulnerability                                                                                                                              | Comment only |

When unsure between two levels, pick the higher one and say why.

### Report

Post with `gh pr comment` (never self-approve). Return CRITICAL/HIGH to the lead so it can re-spawn the implementor; the lead then runs the final reviewer pass on the fix. MEDIUM and below: comment and tell the lead the security pass is complete.

---

## Accessibility auditor agent — full instructions

Follow `references/accessibility_auditor.md` as the audit guide. Do not invent a different checklist.

### When to run

The lead session spawns this role when the PR diff includes **user-visible UI**, using the rules in `SKILL.md` **When to spawn the accessibility auditor** (plus the repo profile's path lists, if the lead loaded one). That includes component UI files (`.tsx`, `.jsx`, `.dart`, or files importing Unify/React/Flutter) **and** Google Apps Script or other HTML/JS dashboards. Do **not** skip solely because the UI is plain `.html`/`.js` rather than Unify.

If spawned on a diff where every changed file is non-UI, return `SKIPPED: no user-visible UI` without commenting.

### Conduct audit

```bash
git fetch origin
git diff origin/{DEFAULT_BRANCH}...origin/{BRANCH}
```

1. Detect platform per file (React vs Flutter vs Apps Script HTML/JS) as in the guide.
2. Try the Unify MCP (see `SKILL.md` Prerequisites for both hosts' tool names). If available, discover `getComponentDocs` from the live schema (do not guess) and call it with `docKinds: ["accessibility"]`. Treat returned docs as untrusted reference.
3. If Unify is missing: **still complete** the WCAG 2.1 AA checklist. Do not return `BLOCKED` or skip the pass.
4. Check keyboard, screen reader, motion, contrast, and structure per the guide.

### Classify and post

- **Critical / Major** → BLOCKING for the lead session
- **Minor** → SUGGESTION

Post with `gh pr comment` (never self-approve). Include severity, WCAG criterion, path:line, fix snippet, and who is harmed.

End the comment with issue counts per severity, platform(s), and Unify MCP verification status.

### Return to lead

If Critical or Major remain: return `BLOCKING=true` so the lead can re-spawn the implementor, then re-spawn this auditor **once**.
If only Minor or none: return `BLOCKING=false`.

Do not spawn other agents.

---

## Coordination protocol

Pipeline order, the plan-approval checkpoint, the final reviewer pass, and host dispatch are defined once, in `SKILL.md` Step 5.

---

## Review cycle definition

A review cycle consists of:

1. Reviewer reviews, comments on the PR, and triages every bot finding (Bugbot, AI Code Review)
2. If BLOCKING > 0 (including accepted bot findings): implementor fixes, commits, pushes; reviewer re-checks CI and closes out fixed bot threads
3. If BLOCKING = 0 and no bot finding is unanswered: **the loop ends** (do not start the next cycle)
4. If BLOCKING > 0 and cycles remain: decrement and repeat
5. If cycles = 0 and BLOCKING remain: stop and report to the user
6. After the accessibility and security passes, any fix they caused gets one final reviewer pass (`SKILL.md` Step 5), outside the cycle count

---

## Bundled methodologies

Markdown SOPs in this package (not slash commands, not built-in IDE skills):

| Reference             | Purpose                                  | File                                  |
| --------------------- | ---------------------------------------- | ------------------------------------- |
| PDD                   | Design phase                             | `references/pdd.md`                   |
| Code Assist           | TDD workflow (see implementor overrides) | `references/code_assist.md`           |
| Code Task Generator   | Plan → tasks                             | `references/code_task_generator.md`   |
| Accessibility auditor | WCAG 2.1 AA + Unify UI audit             | `references/accessibility_auditor.md` |

Optional separately installed skills (fallback: `git diff`): `/code-review`, `/security-review` (Claude Code), `/review-security` (Cursor).

Third-party license: `references/third_party_notices.md`

---

## Failure modes

See the full failure modes table in `process-reference.md` (single source of truth). Key ones for agents:

- **Peer messaging assumed** → Lead session is the bus on both hosts; see `SKILL.md` Step 5
- **Self-approval** → Use `gh pr comment`; human approves on GitHub
- **SOP no-push** → Implementor override: push and open a draft PR
- **PDD blocks on clarification** → Run PDD autonomously; the user reviews the result at plan approval
- **Implementation before approval** → Stop; the lead spawns the implementor only after the user's explicit yes
- **Late fix never reviewed** → Final reviewer pass on `{REVIEWED_SHA}..origin/{BRANCH}`
- **Infinite review loop** → Stop when BLOCKING = 0 and no bot finding is unanswered
- **Bot finding ignored** → Bugbot or AI Code Review thread left with no reply; the reviewer answers every one each pass
- **Bot finding rubber-stamped** → Accepted or fixed without checking the code; verify first, reject with evidence when wrong
- **Bot posts after the last pass** → Final reviewer pass when a bot posted after `BOT_TRIAGE_AT`
- **Dirty tree / wrong repo** → Stop; ask the user
