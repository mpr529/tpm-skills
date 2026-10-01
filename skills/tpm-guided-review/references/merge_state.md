# Merge state

> Supporting reference for `tpm-guided-review`. Read in Phase 1, item 5, right after the merge-state call, in every task.

The call is `gh pr view "$N" -R "$GH_REPO" --json mergeable,mergeStateStatus,draft`, or `pull_request_read` method `get` without `gh`.

GitHub computes mergeability lazily: `UNKNOWN` on the first call means _not computed yet_, not _fine_. Re-read once. If the second read is still `UNKNOWN`, report merge state as uncomputed and say conflicts were not checked. Never let an absent conflict signal stand in for a clean one.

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
