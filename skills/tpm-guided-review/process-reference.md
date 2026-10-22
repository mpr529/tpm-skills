# SKILL: Guided PR Review

> **Format:** TPM Process Reference
> For the Claude Code / Cursor agent skill version, see [`SKILL.md`](SKILL.md)

**Version:** 1.3.2
**Category:** Engineering collaboration
**Skill tier:** Advanced
**AI-boost type:** Curated code review · Human-gated posting · Repo-aware checklists

---

## Purpose

This skill turns a pull request into **one** posted GitHub review that you walked, item by item, before any of it reached the author.

It is not a bug finder. A model pointed at a diff already finds more than anyone wants. What actually costs a team rounds — and, per the source blog, friendships — is the cost of _receiving_ that output: twenty comments of uneven severity, no ranking, no indication of which ones the reviewer actually wants changed, and a few that one sentence of the PR description already answered.

So the product of this skill is the **gap between what it found and what it posted**, and that gap prints at the end of every run. A pass that finds thirty-four things and posts three did its job. A pass that posts everything it found has rebuilt the problem it exists to prevent.

Three properties define it. Losing any one of them makes this a worse version of a vendor tool:

| Property                          | Mechanism                                                                       |
| --------------------------------- | ------------------------------------------------------------------------------- |
| You stay the reviewer             | Two interactive gates, and no path from discovery to the PR that skips the walk |
| It knows how _these_ repos review | One repo profile per target repo, read from that repo's own authoritative docs  |
| It is cheap to receive            | Prune bar, severity ladder, folds, permalinks, dedup against existing threads   |

---

## When to use it

- Reviewing a teammate's PR in `Workiva/tpm-skills` or `Workiva/tpm-utility-apps`, where the skill carries a repo checklist
- Reviewing a PR in any other repo, accepting that repo conventions will not be checked (the skill says so at setup and in the footer)
- Before requesting review on **your own** PR — Task 2, pre-flight, which cannot post anything
- A PR you already reviewed that has moved — Task 3, re-review, which ratchets rather than opening a new round

---

## When not to use it

| Situation                                                 | Use instead                                                                                                                        |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Reviewing code this session wrote                         | A fresh session. Every aspect is compromised at once, because they all inherit the same belief about what the code was meant to do |
| Reviewing a TPM artifact — status report, plan, brief     | [`tpm-critique`](../tpm-critique/SKILL.md)                                                                                         |
| Generating new work and reviewing it in the same pipeline | [`tpm-dev-team`](../tpm-dev-team/SKILL.md), which self-reviews by design                                                           |

---

## The three tasks

| Task                 | Posts?                     | Use                                      |
| -------------------- | -------------------------- | ---------------------------------------- |
| **1. Guided review** | one review, after the walk | Reviewing someone else's PR              |
| **2. Pre-flight**    | never                      | Your own PR, before you request review   |
| **3. Re-review**     | one review or one line     | A PR you already reviewed that has moved |

Tasks 2 and 3 both start from Task 1 rather than a shortcut. Task 2 runs **setup, plan dispatch, and discovery** — it does not open Gate 1 or Gate 2, and it never posts. Opted-in `qa`/`security` still dispatch in Phase 2 with the pasted repo checklist; Gate 1 is the invoker edit of the agenda, not the brief. Task 3 runs Task 1's phases including both gates. When Task 3's delta touches nothing reviewed, Gate 2 still asks whether to **refresh** the prior `APPROVE` (one-line review, no inline comments) or **withhold** (one issue comment, no review). An issue comment does not satisfy Rosie; that is why refresh is a review.

---

## Workflow walkthrough

Eight phases. Two of them stop for you, and those two are the skill.

### Phase 0 — provenance

Before any review work, the skill checks whether this session wrote the code. If it did, it says so and offers a fresh session. You can override; the override is noted once in the output.

This is a check on **provenance, not authorship**. Reviewing your own PR from a session that did not write it is Task 2 and fires no warning.

The rule also runs outbound: once a session has reviewed a diff, it does not edit that code and does not offer to. A reviewer who writes the fix leaves no reviewer.

### Phase 1 — setup (stops for you)

Gathered once, for every aspect: the change, `$GH_REPO` from the PR URL, `$REVIEWED` from `headRefOid`, the repo profile, the ticket and PR description, CI state (`gh pr checks -R`), merge state (`mergeable` / `mergeStateStatus`), the existing conversation including bot reviews (paginated `reviewThreads`, not `gh pr view --comments`), and scope sanity. Then aspect selection with the cost quoted.

**What you contribute:** confirmation that the setup is right, and a correction when it is not — most often on CI state (that red check is a known flake) or on scope (only the parser changes matter, ignore the generated files).

**Merge state is read before anything expensive runs.** A conflicted PR's diff changes when the conflict is resolved, so a deep pass is partly spent on code that is about to move. When the PR is conflicted, that leads the setup summary and the skill recommends waiting or scoping down. It recommends; you decide.

Two values get mixed up at a glance, and the skill names which one fired: `dirty` is real conflicts, `blocked` is unmet checks or reviews. Without `gh` installed you only get `mergeable_state`, so `dirty` is the only conflict evidence available. Drafts are a third trap: a draft reports `blocked`, not `draft`, so draft status has to come from the separate `draft` field.

Dependency-bot PRs are the expensive case. Renovate and Dependabot rebase to resolve a conflict, which moves the head SHA, so an approval you already granted stops covering the head commits without anything announcing it.

### Phase 2 — plan dispatch (silent)

Cheap analysis only. Each selected aspect produces an agenda of what it intends to investigate. No findings yet. This is the phase that makes the expensive phase avoidable.

### Phase 3 — Gate 1: approve the plan (stops for you)

One merged agenda is presented. You edit it, and — this is the highest-leverage thing you do in the whole run — **you add your own hypotheses**. The questions you would have asked anyway: _check the `build:version` hashing, we broke that in March._

Each hypothesis you add becomes a first-class agenda item that **must** resolve into exactly one of three terminal states:

- a **finding**,
- a **cleared** result — investigated, nothing wrong, evidence recorded, or
- **not settled** — honest, and stated.

**An open question cannot become a sign-off by silence.** If a hypothesis is unresolved at Gate 2, the walk says so and your sign-off decision accounts for it.

### Phase 4 — discovery (silent, long)

Aspects execute. Every candidate finding is verified before it becomes a draft, with a falsification clause recorded (`wrong if:`) that was actually checked, not imagined.

### Phase 5 — reconcile and prune (silent)

Reconciliation runs only when two or more aspects ran: duplicates merge, taking the highest severity of the merged inputs, and contradictions surface. Two aspects disagreeing is information neither produces alone, and resolving it before posting is the point.

Then pruning, in order: drop what the description or ticket already answers, drop what an existing thread already covers (those become reply or position **drafts**, still walked), drop what cannot survive its own `wrong if:`, then cut from the bottom tier up until at most **twelve** findings remain. The pre-prune count is kept — it is half of the closing counter.

### Phase 6 — Gate 2: the walk (stops for you)

Every surviving finding **and** every reply or position draft, one at a time, shown **exactly as it would post**. Publication confirmation is not a substitute for walking reply bodies. Your options per item: `keep`, `edit`, `drop`, `re-rank`, or `investigate` — which spawns a followup and comes back to the same item.

Then the sign-off decision, then the publication confirmation.

Two mechanics matter here:

- **Conversation is non-destructive.** Only an explicit gate action advances a gate. A question, or ambiguous free text, re-renders the same gate with a line saying its decision is still outstanding. You cannot accidentally approve something by asking about it.
- **Outcomes are reported, not checks.** Anchor verification, contract-field validation, and _the PR did not move_ are silent when they pass. A check that reports success every run teaches you to skim. When one fails, the skill says what it caught and what it did about it.

### Phase 7 — post

Exactly one GitHub review, through `gh -R "$GH_REPO"`, under your account. Replies the walk kept go in that same pass. On a Task 3 withhold, one issue comment instead, and no review.

### Phase 8 — close

```
Found 34 · shown 12 · posted 3.
Cost: code review ~180k, qa ~90k, orchestration ~40k. 41 min wall-clock.
```

Per aspect, not just a total. A total says the pass was expensive; the breakdown says which aspect was, which is the number you need to decide whether to select it next time.

**Drift guard:** when `posted / found` exceeds 0.5, one line prints saying curation may have stopped happening.

---

## Aspects and cost

| Aspect        | Default | Offered when                                                               |
| ------------- | ------- | -------------------------------------------------------------------------- |
| `code-review` | **on**  | always                                                                     |
| `qa`          | off     | the diff changes behavior and the repo has a verification gate to point at |
| `security`    | off     | the mechanical trigger below fires                                         |

Code review alone, first round, is the documented default. QA and security are opt-in **and their cost is quoted before you agree**, because the expensive aspects are the ones most likely to be thrown away by a round-one code review finding.

**`qa` here is not manual test execution.** It asks whether the repo's own gate passes, whether the tests the repo requires exist for the paths touched, and whether committed generated output matches its source. That is concrete in both target repos, and especially valuable in `tpm-utility-apps`, where stale codegen is the most common CI failure.

Code review runs inline in the main session — the default pass should not pay for orchestration it does not use. When two or more aspects are selected, each non-default aspect gets one subagent briefed with the finding contract. QA and security briefs also include the loaded repo profile's checklist and gate — those checks live in the profile, not the contract, and a green QA result that never saw them is a miss.

### Security trigger

Evaluated mechanically at setup. Any yes and the aspect is offered, naming which question fired. All no and the skill states that security review does not apply and **does not offer it** — an offer you have to decline is also a cost.

1. Credentials, tokens, OAuth scopes, or script properties?
2. A new or changed outbound network call, or a new external dependency?
3. User- or Jira-supplied text rendered into HTML? (A real XSS surface in the Apps Script dashboards, which build markup as strings.)
4. A GitHub Actions workflow's `permissions`, secrets map, or pinned action ref?
5. A change to who can access something — deployment target, sharing setting, web app execution identity?

---

## Sign-offs in these repos

Neither target repo has a per-aspect approval marker — no separate QA or security plus-one convention exists in either one. Importing one from another team's process would assert a sign-off that no process here recognizes, which is worse than having none, because the author cannot tell it is decorative.

**There is exactly one sign-off mechanic: the GitHub review verdict**, submitted under your own account.

| Verdict           | When                                                                   |
| ----------------- | ---------------------------------------------------------------------- |
| `REQUEST_CHANGES` | at least one 🔴, and you chose to block                                |
| `COMMENT`         | findings worth posting, none blocking, or you are not ready to approve |
| `APPROVE`         | no 🔴, and you explicitly approve                                      |

You choose. The skill recommends and explains; it never selects `APPROVE` for you.

QA and security conclusions are **verdict lines in the body**, explicitly marked advisory:

> **QA:** no blockers. The repo's documented CI command passes on the head SHA. This repo has no separate QA sign-off — this is a statement, not a marker.

Repo merge requirements are **named, not granted**:

- **Both target repos** — Rosie requires all commits reviewed, so a push after approval leaves the new commits unreviewed and `merge-requirements` goes unmet. On a re-review the skill refreshes deliberately, or withholds and says which.
- `tpm-utility-apps` — a Jira key is expected in the PR title.
- `tpm-skills` — the Jira workflow adds the key itself once the PR is ready, and CI runs `pnpm validate:skills`.

---

## Reading a posted review

For the author's benefit as much as the reviewer's. One body, one comment.

**The body** is about fourteen visible lines, each fold counting as one:

```markdown
**Code review:** 2 suggestions, 1 nit. No blockers.
**QA:** advisory — the repo's documented CI command passes at 8fc21ab. No separate QA sign-off in this repo.

3 findings posted inline. 34 candidates considered.

Replied on the existing thread about parser caching rather than opening a new one.

<details><summary>Checked and clear — 6 items, including both hypotheses from setup</summary>
...
</details>
```

Read it as: the first line is the verdict you care about, the count line tells you how much curation happened, and the _Checked and clear_ fold exists so the next reviewer does not pay to investigate the same six things again. Negative results are results.

**An inline comment:**

```markdown
🟠 **BK-003 · Suggestion:** Empty check at the top of `mergeRanges`.

**Impact:** `mergeRanges(nil)` panics; `syncAll` hits it on documents with no
linked ranges. [merge.go:88](https://github.com/Workiva/example/blob/8fc21ab/merge.go#L88)
```

Everything you need to triage it is above the fold: one severity icon, an explicit label telling you whether the reviewer wants the change, the claim in ordinary words, the impact, and a permalink. If there is a fold, its summary states the cost — _Suggested test — 80 lines, plus 6 imports_ — so you can decide whether to open it without opening it.

What you will not see: a `suggestion` block you can click to commit. Clicking one writes a co-authorship trailer for the reviewer into git history, and under Workiva policy a contributor is not an independent reviewer of that PR. The saving was one click; the cost is not reversible.

---

## Quality standards

Binary pass/fail. A pass that fails any of these did not meet the bar.

1. Every posted comment carries exactly one severity icon and the label that icon maps to — `Blocker`, `Suggestion`, `Nit`, or `Info`, per the ladder in the finding contract. No other label is legal.
2. Every file or line reference in the posted body is a permalink at the reviewed SHA.
3. No posted comment exceeds ~600 characters of surface text; longer detail is in a `<details>` fold.
4. No `suggestion` block is emitted, in any task.
5. Exactly one GitHub review is submitted per pass, or on a Task 3 withhold, exactly one issue comment and no review. Task 2 submits none.
6. The closing message prints found / shown / posted plus per-aspect cost.
7. No finding is posted as a new thread when an existing thread covers the same point.
8. Every hypothesis added at Gate 1 reaches one of exactly three terminal states, and any `not settled` is named at Gate 2.
9. `SKILL.md` is under 500 lines and `pnpm validate:skills` exits 0.

---

## Failure modes

| Failure                        | Symptom                                                                                        | Guard                                                                                                                                                                         |
| ------------------------------ | ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Posting everything found       | `posted / found` near 1.0                                                                      | Prune bar caps at 12 and cuts bottom-up; the ratio prints and warns above 0.5                                                                                                 |
| Sign-off by silence            | An unresolved hypothesis and an `APPROVE` in the same pass                                     | Terminal state required per hypothesis; the walk names any `not settled`                                                                                                      |
| Duplicate threads              | The same point made in two threads                                                             | Conversation read at setup; three dedup outcomes only, none of which is a new thread                                                                                          |
| Anchor failure                 | The whole review POST returns 422                                                              | Every inline path and line verified against the diff before posting — `gh pr diff`, or `get_diff` when `gh` is absent                                                         |
| Silent inline drop (MCP)       | Review body posts; `get_review_comments` shows 0 new threads, and the response reports success | Never single-call `create` with `event` and `comments` together; `create` → `add_comment_to_pending_review` × N → `submit_pending`, then verify before writing the count line |
| Withhold posted as a review    | A Task 3 withhold records a verdict Rosie reads as sign-off                                    | No MCP tool posts an issue comment; without `gh` the agent stops and hands the invoker the text rather than substituting a `COMMENT` review                                   |
| Reviewing a diff about to move | A deep pass on a conflicted PR, or an approval invalidated by the rebase that resolved it      | Merge state read at setup; a conflict leads the summary and the skill recommends deferring                                                                                    |
| Red check waved through        | A failing job called a flake from a log tail that only showed runner cleanup                   | `get_job_logs` at its default tail; the run names which red checks it actually opened                                                                                         |
| Stale repo knowledge           | Flagging Prettier in a repo that moved to Oxfmt                                                | Profiles tell you to cite the live file, not this profile; do not quote frozen commands                                                                                       |
| An aspect posts something      | A comment appears mid-pass                                                                     | Aspects have no posting step, stated in two places; a post from an aspect is a bug and is reported as one                                                                     |
| Silent aspect failure          | An announced aspect produces nothing                                                           | A selected aspect that did not complete is named in the output and the footer                                                                                                 |
| Reviewing your own reasoning   | Findings that track the intent rather than the diff                                            | Provenance check before any review work                                                                                                                                       |
| Manufactured round five        | New sub-blocking findings in untouched code                                                    | Ratchet on re-review; one line instead of a review when the delta touches nothing reviewed                                                                                    |

---

## Related skills

- [`tpm-dev-team`](../tpm-dev-team/SKILL.md) — generates and self-reviews **its own** work. This skill reviews **someone else's** PR, and by the provenance rule never from the session that wrote the code. If tpm-dev-team produced the PR, review it from a fresh session
- [`tpm-critique`](../tpm-critique/SKILL.md) — reviews **TPM artifacts** — status reports, plans, briefs — through expert personas. Use this skill for code pull requests and tpm-critique for everything else

---

## Changelog

| Version | Date       | Author                | Changes                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------- | ---------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.3.2   | 2026-10-22 | TPM Skills Repository | GitHub MCP tools are named for both hosts: Claude Code's mcp__github__ prefix and Cursor's unprefixed names on the GitHub server.                                                                                                                                                                                                                                                                          |
| 1.3.1   | 2026-10-22 | TPM Skills Repository | Adds a Write gate section that names what the skill writes and the approval it waits for first.                                                                                                                                                                                                                                                                                                            |
| 1.3.0   | 2026-10-18 | TPM Skills Repository | Setup reads the repo's root `REVIEW.md` at the reviewed SHA; repo profiles start from it, keep only this skill's own mechanics, and name the `REVIEW.md` sections to paste into `qa` and `security` briefs; the tpm-utility-apps profile now says generated files are gitignored and drops the stale five-section PR template; the generic profile reads a `REVIEW.md` first when a repo has one           |
| 1.2.1   | 2026-10-06 | TPM Skills Repository | Description rewritten in third person so it reads correctly where hosts list skills. Long reference files open with a contents list so a partial read still shows every section.                                                                                                                                                                                                                           |
| 1.2.0   | 2026-09-29 | TPM Skills Repository | Pre-flight (Task 2) loads less: the PR-reading commands moved to `references/pr_reading.md` and merge-state rules to `references/merge_state.md`, so posting format loads only in Tasks 1 and 3; the tpm-skills repo profile points at the canonical new-skill checklist; triggers made specific so a plain "review this PR" goes to the host's code-review command. No gate or rule changed.              |
| 1.1.0   | 2026-09-23 | TPM Skills Repository | Read merge state at setup; report it in every setup summary and lead with a conflict callout, name the API field behind each value, distinguish `dirty` from `blocked` from `draft` and say what an uncomputed `UNKNOWN` means, flag the bot-rebase approval trap, and map gh-less CI-log triage including where `run_id` comes from and how to attribute each error to its job from the overflowed result |
| 1.0.2   | 2026-09-23 | TPM Skills Repository | Document the gh-less posting path; call out that a single-call MCP review silently drops inline comments, and that Task 3 withhold has no MCP equivalent                                                                                                                                                                                                                                                   |
| 1.0.1   | 2026-09-22 | TPM Skills Repository | Thin repo profiles: cite live files; drop frozen CI/command snapshots                                                                                                                                                                                                                                                                                                                                      |
| 1.0.0   | 2026-09-11 | TPM Skills Repository | Initial version                                                                                                                                                                                                                                                                                                                                                                                            |
