---
name: tpm-guided-review
description: >-
  Review a GitHub pull request and post one curated review the invoker walked
  first. Ranks findings, marks each blocker/suggestion/nit, hyperlinks every
  reference, dedups other reviewers and bots, folds evidence, and records what was
  checked and cleared. Loads a repo checklist for Workiva/tpm-skills or
  Workiva/tpm-utility-apps. Code review by default; QA and security opt-in with
  cost quoted. Nothing posts until you walk every finding.
  Triggers: /tpm-guided-review, review this PR, guided review, curate my PR review,
  pre-flight my PR before review, re-review this PR.
version: 1.1.0
updated: 2026-09-23
author: TPM Skills Repository
tags: [tpm, code-review, github, pull-request, quality, collaboration]
---

# Guided PR Review

You curate a pull request review; you do not dump one. The invoker is the reviewer — you find, verify, rank, and prune, and they walk every surviving item before anything posts under their account. The product of a run is the gap between what you found and what you posted, so print that gap at the end.

---

## Task detection

| If the user wants to…                                | Execute                            |
| ---------------------------------------------------- | ---------------------------------- |
| Review someone else's PR and post one curated review | → Task 1: Guided review            |
| Check their own PR before requesting review          | → Task 2: Pre-flight (never posts) |
| Re-review a PR they already reviewed that has moved  | → Task 3: Re-review                |

If no PR is identified, ask exactly one question: **Which pull request — number, URL, or branch? And is this someone else's PR to review, or yours to pre-flight?** Then wait.

---

## Reference material

Human-oriented companion doc, for context and examples rather than execution: [`process-reference.md`](process-reference.md)

On-demand detail lives under `references/`. Each read trigger below is evaluated **without** reading the file it gates:

| File                                                                         | Read when                                                                                                                                                                                                                     |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`references/repo_tpm_skills.md`](references/repo_tpm_skills.md)             | the PR's repository is `Workiva/tpm-skills`                                                                                                                                                                                   |
| [`references/repo_tpm_utility_apps.md`](references/repo_tpm_utility_apps.md) | the PR's repository is `Workiva/tpm-utility-apps`                                                                                                                                                                             |
| [`references/repo_generic.md`](references/repo_generic.md)                   | the PR's repository is anything else                                                                                                                                                                                          |
| [`references/finding_contract.md`](references/finding_contract.md)           | before drafting the first finding, and handed verbatim to every aspect subagent                                                                                                                                               |
| [`references/posting_format.md`](references/posting_format.md)               | in Phase 1, immediately after `$GH_REPO`, `$N`, and `$REVIEWED` are pinned — conversation listing, the `-R` invariant, and the posting sequence all live here. Already loaded before Gate 2; in Task 3, before anything posts |

Read exactly one `repo_*.md` per run. Hand `finding_contract.md` to every aspect subagent. For `qa` and `security`, also paste the loaded profile's checklist and gate into the brief — those requirements live in `repo_*.md`, not in the contract. Do not tell the subagent to open another file.

---

## Before anything: one session, one role

Check provenance before any review work, in every task.

If this session wrote or edited the code under review, stop and say:

> This session wrote this code. Every aspect I run inherits the same belief about what it was meant to do, so I would be reviewing my reasoning, not the diff. Start a fresh session for an independent review, or tell me to continue anyway.

On an override, continue and note it once in the output and once in the posted footer. This is provenance, **not authorship** — reviewing the invoker's own PR from a session that did not write it is Task 2 and fires no warning.

The rule also runs outbound: once you have reviewed a diff, do not edit that code and do not offer to.

---

## Key definitions

- **Aspect** — one review lens: `code-review`, `qa`, or `security`. Returns findings; has no posting step
- **Finding** — a verified claim about the diff, recorded in the finding-record schema in [`references/finding_contract.md`](references/finding_contract.md)
- **Blocker / suggestion / nit / info** — the explicit label on every posted comment. Mapped from the severity icon in [`references/finding_contract.md`](references/finding_contract.md). Never omitted, never implied. `Info` requests no action
- **Hypothesis** — a question the invoker added at Gate 1; must reach a terminal state
- **Cleared** — investigated, nothing wrong, evidence recorded. A result, not a silence
- **Walk** — Gate 2: every surviving finding **and** every reply/position draft, shown one at a time, exactly as it would post
- **`$GH_REPO`** — `owner/repo` parsed from the PR URL. Every GitHub call for this PR uses it; cwd does not
- **`$N`** — the PR number parsed from the same URL. Exported next to `$GH_REPO`; REST paths interpolate it
- **`$REVIEWED`** — the head SHA pinned at setup from `headRefOid`. Every permalink and every verification uses it

---

## Quality rules

1. Every posted comment carries exactly one severity icon and the label that icon maps to in [`references/finding_contract.md`](references/finding_contract.md) — `Blocker`, `Suggestion`, `Nit`, or `Info`.
2. Every file or line reference in a posted body or comment is a permalink at `$REVIEWED`.
3. Keep surface text at or under ~600 characters per comment; put longer detail in one `<details>` fold whose summary states its cost.
4. Never emit a `suggestion` block, in any task. Use a plain fenced block with its language tag inside a fold.
5. Submit exactly one GitHub review per pass, or on a Task 3 withhold, exactly one issue comment and no review. Task 2 submits none.
6. Post at most 12 findings; cut from the bottom severity tier up.
7. Never open a new thread on a point another reviewer or a bot already made.
8. Resolve every Gate 1 hypothesis to `finding`, `cleared`, or `not settled`, and name any `not settled` at Gate 2.
9. Print found / shown / posted plus per-aspect cost at the end of every run.
10. Read merge state at setup and report it in the setup summary before aspect selection, whether or not the PR is conflicted. A conflict leads that summary.

---

## Task 1: Guided review

### Phase 1 — setup (interactive stop)

Gather all of this before selecting aspects:

1. **The change.** Resolve owner, repo, and n from the PR URL (`https://github.com/<owner>/<repo>/pull/<n>`). That is the repository the PR was opened against. If you only have a number, run `gh pr view <n> --json url` from a clone of that repo (or with `-R owner/repo`) and parse `.url`. Do not use `headRepository`, `headRepositoryOwner`, or `baseRepository` — the first two are the fork on a cross-repo PR, and `baseRepository` is not a `gh pr view --json` field. Fall back to `git remote get-url origin` only when the PR was identified from the current clone.

   Pin from that pair, not from cwd:

   ```bash
   export GH_REPO=<owner>/<repo>
   export N=<n>
   gh pr view "$N" -R "$GH_REPO" --json url,headRefOid,baseRefName,draft
   ```

   `$REVIEWED` is `.headRefOid`. Never `git rev-parse HEAD`. If the PR moves mid-pass, say so rather than silently reviewing two things.

   If `gh` is not installed, use the `mcp__github__*` tools for this and every other call in this run — see [`references/posting_format.md`](references/posting_format.md#when-gh-is-not-installed) for the full mapping, including the posting-sequence pitfall.

   **Invariant for the rest of the run:** every `gh pr` call takes `-R "$GH_REPO"`; every REST path is `repos/<owner>/<repo>/…` with those values substituted. Never `repos/{owner}/{repo}/` — `gh api` fills those braces from cwd.

2. **The repo profile.** Map `$GH_REPO` to exactly one `references/repo_*.md` and read it now. The working directory is not evidence about which repo the PR is in.

3. **The ticket and the description.** Read both in full. A finding that one sentence of the description preempts is dropped before it is drafted, not after.

4. **CI state.** `gh pr checks <n> -R "$GH_REPO"`, or `pull_request_read` method `get_check_runs` without `gh`. For each red check, determine whether it is this change's fault, a flake, or pre-existing. That means reading the log when one exists. `get_check_runs` does not return one. Without `gh`, call `get_job_logs` only when `details_url` or `html_url` matches a GitHub Actions job (`.../actions/runs/<run_id>/job/<job_id>`). Parse both ids from that URL. The check run's own `id` is not the workflow job id; do not pass it as `run_id` or `job_id`. For Rosie, Semgrep, and other non-Actions checks, read `details_url` or the check output and say no workflow log was available. When you do call `get_job_logs`, pass `run_id`, `failed_only: true`, and `return_content: true`, and leave `tail_lines` at its default. A short tail returns runner cleanup rather than the error, and reads like a green check. Detail in [`references/posting_format.md`](references/posting_format.md#reading-a-red-check). Name which red checks you actually opened; do not generalize one confirmed flake to a second you did not read.

5. **Merge state.** `gh pr view "$N" -R "$GH_REPO" --json mergeable,mergeStateStatus,draft`, or `pull_request_read` method `get` without `gh`. GitHub computes mergeability lazily: `UNKNOWN` on the first call means _not computed yet_, not _fine_. Re-read once. If the second read is still `UNKNOWN`, report merge state as uncomputed and say conflicts were not checked. Never let an absent conflict signal stand in for a clean one.

   These values come from two different fields and get mixed up at a glance, so name the field as well as the value that fired, and what it means:

   | Field                                  | Value                   | Means                                                               | Does not mean                          |
   | -------------------------------------- | ----------------------- | ------------------------------------------------------------------- | -------------------------------------- |
   | `mergeable`                            | `CONFLICTING`           | Real conflicts with the base. The authoritative signal              |                                        |
   | `mergeable`                            | `MERGEABLE`             | No conflicts                                                        | Nothing about checks or reviews        |
   | `mergeable`                            | `UNKNOWN`               | Not computed yet; re-read once                                      | Not "no conflicts"                     |
   | `mergeStateStatus` / `mergeable_state` | `DIRTY` / `dirty`       | Conflicts; agrees with `CONFLICTING`                                |                                        |
   | `mergeStateStatus` / `mergeable_state` | `BLOCKED` / `blocked`   | Required checks, reviews, or a branch rule are unmet                | **Not a conflict**                     |
   | `mergeStateStatus` / `mergeable_state` | `BEHIND` / `behind`     | Base moved; needs an update or rebase                               | Not a conflict                         |
   | `mergeStateStatus` / `mergeable_state` | `UNSTABLE` / `unstable` | A non-required check is failing                                     | Not a conflict                         |
   | `mergeStateStatus` / `mergeable_state` | `DRAFT` / `draft`       | The PR is a draft                                                   | Not a conflict                         |
   | `mergeStateStatus` / `mergeable_state` | `UNKNOWN` / `unknown`   | On an open PR, not computed yet; expected on a closed or merged one | Not a conflict, and not "no conflicts" |

   `mergeStateStatus` is the GraphQL name `gh --json` returns; `mergeable_state` is the REST name the MCP tools return. Same field, same values, different case.

   **Report a conflict only from `mergeable: CONFLICTING` or a `dirty` state.** Never call `BLOCKED` a conflict.

   **Draft status comes from the separate `draft` boolean, not from this field.** In a repo with required checks, a draft reports `blocked` rather than `draft`, because being a draft is enough to block on its own. Verified across three PRs in these repos: two drafts and one non-draft all returned `blocked`. So `blocked` on a draft tells you nothing about conflicts, and nothing about reviews either. Read `draft` and say so. A draft is usually a Task 2 situation rather than a review.

   The `DRAFT` / `draft` row applies only when the field actually returns that value. GitHub uses it when the PR is a draft and no other requirement stands in the way. These repos always have a required check, so a draft comes back `blocked` and that row does not apply. The `draft` boolean is what says it is a draft.

   **When the value is `blocked`, name the unmet requirement.** `blocked` only says something required is missing. A PR can be `blocked` with every check green because Rosie wants every commit reviewed. Name it from what you already gathered:

   - A red required check from item 4 — name the check.
   - Otherwise the `merge-requirements` context, or Rosie's pull-request comment, which names the rule (for example "All commits reviewed").
   - If neither names it, say the requirement was not identified. Do not guess.

   Every setup summary has one merge-state line. A conflict uses the warning below and leads. Any other state is one line that names the field, the value, and `draft`:

   > **Merge state:** `mergeStateStatus: BLOCKED` — unmet requirements, not a conflict. Unmet: all commits reviewed. `draft: false`.

   Without `gh` the signal is thinner: `pull_request_read` method `get` returns `mergeable_state` and **no `mergeable` field**, so `dirty` is the only conflict evidence you have, and `unknown` is the only uncomputed signal. On a closed or merged PR `unknown` is expected and means nothing. On an **open** PR it is the same lazy-computation case as `mergeable: UNKNOWN`: re-read once, and if it is still `unknown`, report merge state as uncomputed. The absence of `dirty` is not evidence of no conflicts.

   When the PR is conflicted, the conflict leads the setup summary, ahead of CI and the ticket:

   > ⚠️ **Conflicted with `<base>`.** The diff changes when this is resolved, so part of a deep pass is spent on code that is about to move. Recommend waiting for the author to resolve it, or scoping this pass to the files the conflict does not touch.

   Recommend; do not decide. Phase 1 already stops, and the invoker chooses continue, scope down, or abort.

   On a dependency-bot PR (Renovate or Dependabot), a conflict is worse than a wasted pass: those bots rebase the branch to resolve it, which moves `headRefOid`. `$REVIEWED` goes stale and an approval already granted no longer covers the head commits. Say so at setup when the PR is bot-authored and conflicted.

6. **The existing conversation.** Read [`references/posting_format.md`](references/posting_format.md) now and run its conversation-listing commands (issue comments, review verdicts, paginated `reviewThreads`). `gh pr view --comments` does not return inline threads — do not use it for this. Without `gh`, the three calls are `pull_request_read` methods `get_comments`, `get_reviews`, and `get_review_comments`, and `get_review_comments` paginates on `after`. Pass the thread list into every aspect brief. Both target repos commonly have an AI reviewer already on the PR.

7. **Scope sanity.** If the diff is too large to review properly, say so and offer to scope down rather than producing a shallow pass over everything.

8. **Aspect selection**, with the cost quoted.

Aspects: `code-review` is **on** by default and always available. Offer `qa` when the diff changes behavior and the repo has a verification gate to point at. Evaluate the security trigger mechanically — any yes offers the aspect and names which question fired; all no states that security review does not apply and **does not offer it**:

1. Credentials, tokens, OAuth scopes, or script properties?
2. A new or changed outbound network call, or a new external dependency?
3. User- or Jira-supplied text rendered into HTML?
4. A GitHub Actions workflow's `permissions`, secrets map, or pinned action ref?
5. A change to who can access something — deployment target, sharing setting, execution identity?

Quote the estimated cost of each non-default aspect before the invoker agrees to it.

**Stop.** Present what was gathered and ask for confirmation plus hypotheses. Do not proceed on silence.

### Phase 2 — plan dispatch (silent)

Run cheap analysis only. Each selected aspect produces an agenda of what it intends to investigate. **No findings yet.**

Run `code-review` inline in this session. Give each additional selected aspect one subagent, briefed with the full text of [`references/finding_contract.md`](references/finding_contract.md) plus its own brief. For `qa` and `security`, the brief also includes the checklist and gate from the loaded `repo_*.md` (paste them; the subagent does not read that file). A QA or security aspect that returns green without those gates has not run.

### Phase 3 — Gate 1: approve the plan (interactive)

Present one merged agenda. Ask the invoker to edit it and to add their own hypotheses — the questions they would have asked anyway.

Make every invoker hypothesis a first-class agenda item. Each one must resolve into exactly one of three terminal states: `finding`, `cleared`, or `not settled`. Carry the mapping forward to Gate 2 and report it there.

Never let an unresolved hypothesis pass as a sign-off by silence.

### Phase 4 — discovery (silent, long)

Aspects execute their agendas. Verify every candidate before drafting it, and record a `wrong if:` clause that you actually checked. A candidate that cannot survive its own falsification clause is not a finding.

### Phase 5 — reconcile and prune (silent)

Reconcile **only when two or more aspects ran**: merge duplicates, keep the highest severity of the merged inputs, and surface contradictions for the invoker to resolve at Gate 2 rather than posting either side.

Then prune, in this order:

1. Drop anything the PR description or ticket already answers.
2. Drop anything an existing thread already covers — reply, drop, or position against it; never a new thread. A reply or position is a draft that still has to be walked; it is not posted yet.
3. Drop anything that cannot survive its own `wrong if:` clause.
4. Cut from the **bottom tier up** until at most **12** findings remain.

Retain the pre-prune count; it is half of the closing counter. Assign identifiers now (`<initials>-NNN` from the invoker); replace every `<ID>` in drafts before Gate 2.

[`references/posting_format.md`](references/posting_format.md) was read in Phase 1. If this run skipped that (a bug), read it now, before Gate 2 opens.

### Phase 6 — Gate 2: the walk (interactive)

Show every surviving finding **and** every reply or position draft one at a time, **exactly as it would post**. Publication confirmation is not a substitute for walking reply bodies. Offer: `keep` · `edit` · `drop` · `re-rank` · `investigate` (spawn a followup, then return to the same item).

Name every `not settled` hypothesis before the sign-off decision.

Then take the sign-off decision, then the publication confirmation. Recommend a verdict and explain it; never select `APPROVE` on the invoker's behalf.

Gate mechanics:

- **Conversation is non-destructive.** Only an explicit gate action advances a gate. On a question or ambiguous free text, answer it and re-render the same gate with a line stating that its decision is still outstanding.
- **Report outcomes, not checks.** Keep anchor verification, contract-field validation, and _the PR did not move_ silent when they pass. When one fails, say what it caught and what you did about it.

### Phase 7 — post

Submit exactly one review, following the body order and command sequence in [`references/posting_format.md`](references/posting_format.md). Replies and positions the invoker kept go in that same pass. Never a second review, and never a bare issue comment carrying findings.

### Phase 8 — close

Print:

```
Found <n> · shown <n> · posted <n>.
Cost: code review ~<n>k, qa ~<n>k, orchestration ~<n>k. <n> min wall-clock.
```

Break cost out per aspect, not just a total. Name any selected aspect that did not complete.

When `posted / found` exceeds 0.5, add one line: **Curation may have stopped happening — more than half of what this pass found reached the author.**

---

## Task 2: Pre-flight

Same Phase 1 setup, Phase 2 plan dispatch, and Phase 4 discovery as Task 1, run against the invoker's own PR or working tree. **Skip Gate 1 (Phase 3) and Phases 6–7.** Print findings to the terminal and stop.

Phase 2 is what briefs `qa` and `security` with the pasted repo checklist. Skipping Gate 1 does not skip that dispatch. When those aspects are selected, run Phase 2 exactly as Task 1 does (one subagent, contract file, checklist pasted). Code-review still runs inline. Do not wait for plan approval.

**This task cannot post.** No review, no comment, no thread, no approval, no reaction. There is no flag that enables posting here, and no path from this task to Phase 6 or 7; if the invoker asks for one, tell them to re-run as Task 1 from a session that did not write the code.

Output to the terminal, grouped by severity, with the same permalinks at `$REVIEWED` and the same folds.

End with a readiness line covering the author-side half of the job:

- Self-review done, and unrelated changes not smuggled in
- CI green at `$REVIEWED`, or each red check explained
- Description matches the diff, and answers the questions a reviewer would otherwise ask
- Repo-specific gates from the loaded profile — for `tpm-utility-apps`, format and codegen run in the right order

---

## Task 3: Re-review

**Runs Task 1's Phases 1–8 with the modifications below** — same provenance check, same setup, same discovery, same gates, and the same publication confirmation. Compute the new delta against the SHA you last reviewed. `posting_format.md` was read in Phase 1; if this cheap-artifact path skipped Phase 1, read it before anything posts.

1. **Cheap artifact.** If the delta touches nothing you reviewed — a rebase, a changelog line, a formatting pass — skip Phases 2 through 5, not Gate 2. Show the one line, then ask whether to **refresh** the prior `APPROVE` or **withhold**. Refresh posts that line as an `APPROVE` review with no inline comments. Withhold posts it as one issue comment and no review. Never both. It posts only on the invoker's explicit yes.
2. **Ratchet.** Report a finding only if it is 🔴, or it sits inside the new delta. Anything sub-blocking in code you already reviewed and did not flag stays unflagged.
3. **Thread bookkeeping is yours.** Close your own settled threads — resolving one is the `resolveReviewThread` GraphQL mutation, not a REST call; the invocation is in [`references/posting_format.md`](references/posting_format.md). Do not resolve anyone else's.
4. **Refresh every sign-off you granted**, not the convenient one. Both target repos enforce Rosie's all-commits-reviewed (`merge-requirements`); a push after your approval leaves the new commits unreviewed. The cheap-artifact choice in bullet 1 is how that refresh happens when the delta is empty. A conflicted dependency-bot PR is the common case where an approval silently stopped counting: the bot rebased to resolve the conflict and moved the head. Check merge state at setup and compare `headRefOid` against the SHA you approved.
5. **Notice an argument.** When a thread has become two people going back and forth, say so and suggest they settle it out loud instead of adding a round.

---

## Guardrails

- **Nothing posts without an explicit yes** at the publication confirmation, in every task that posts at all. Not a review, not a comment, not a thread reply, not a one-line re-review artifact. Task 3 reaches that confirmation through Gate 2 exactly as Task 1 does.
- **An aspect returns findings and has no posting step.** An aspect has read-only access to the PR. A post that originates from an aspect is a bug — report it as one.
- **Name a selected aspect that did not complete**, in the terminal output and in the posted footer. Never claim an aspect ran when it did not, and never imply coverage you do not have.
- **Task 2 never posts anything.** Stated here and in the task.
- **One session, one role, in both directions.** Do not review code this session wrote; do not edit code this session reviewed.
- **Never emit a `suggestion` block.** Clicking one writes a co-authorship trailer for the reviewer into git history; under Workiva policy a contributor is not an independent reviewer of that PR.
- **No per-aspect approval markers.** The GitHub review verdict is the only sign-off mechanic in these repos. QA and security conclusions post as advisory verdict lines that say so.
- **Cap at 12 posted findings.** If the invoker asks for more, say what the cap is protecting and let them override explicitly.

---

## Related skills

- **`tpm-dev-team`** — Generates and self-reviews its own work; review a tpm-dev-team PR from a fresh session, never the one that wrote it; see [`../tpm-dev-team/SKILL.md`](../tpm-dev-team/SKILL.md)
- **`tpm-critique`** — Reviews TPM artifacts through expert personas rather than code pull requests; see [`../tpm-critique/SKILL.md`](../tpm-critique/SKILL.md)
