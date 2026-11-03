# Posting format

Read in Tasks 1 and 3 at the start of Phase 5, before Gate 2 opens — in Task 3's cheap-artifact path, before Gate 2 as well. Task 2 never reads this file. The walk shows every comment exactly as it will post, so the format has to be settled before the invoker sees the first item. `$GH_REPO`, `$N`, `$REVIEWED`, and the bind-to-PR invariant come from [`pr_reading.md`](pr_reading.md), read in Phase 1; every command below follows that invariant.

## Contents

- Posting without `gh`
- Body order
- Sign-off wording
- Identifiers
- The posting sequence
- One review per pass
- Thread actions
- The closing message
- Task 2 never reads this file

---

## Posting without `gh`

Without the `gh` CLI, every write below has a GitHub MCP equivalent except one. The table gives bare tool names: Claude Code prefixes them (`mcp__github__add_reply_to_pull_request_comment`), and Cursor lists them under the GitHub MCP server unprefixed. Use `owner`, `repo`, and `pullNumber` params instead of `-R "$GH_REPO"`:

| `gh` command                                            | GitHub MCP equivalent                                                                                                                                     |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `gh api repos/.../pulls/$N/reviews --input review.json` | see **posting sequence, MCP variant** below — this is **not** a single call                                                                               |
| `gh api repos/.../pulls/$N/comments/<id>/replies`       | `add_reply_to_pull_request_comment`                                                                                                                       |
| GraphQL `resolveReviewThread` mutation                  | `pull_request_review_write` method `resolve_thread` (still needs `owner`/`repo`/`pullNumber` params even though the mutation itself only uses `threadId`) |
| `gh api repos/.../issues/$N/comments` (POST)            | **none.** No MCP tool posts a plain issue comment — see **the withhold gap** below                                                                        |

**Posting sequence, MCP variant — read this before your first post.** A single `pull_request_review_write` call with `method: create`, an `event`, and a `comments` array **returns success and silently drops every inline comment**. Verified on a real PR: the review body landed, `get_review_comments` came back with `totalCount: 0`, and nothing in the response indicated a problem.

The flow that actually lands inline comments:

1. `pull_request_review_write` `method: create`, with `commitID`, **no `event`** — opens a pending review
2. `add_comment_to_pending_review` once per finding (`path`, `line`, `side: RIGHT`, `subjectType: LINE`, `body`)
3. `pull_request_review_write` `method: submit_pending`, with `event` and `body` — this is the only call that actually submits the review

Then confirm with `pull_request_read` method `get_review_comments` before trusting it — do not trust the success string alone. There is no MCP method to edit a submitted review body, so a wrong count line cannot be corrected in place; verify comment delivery before writing one that asserts it.

**The withhold gap.** `issue_write` creates and updates _issues_, not comments, and `issue_read` method `get_comments` only reads them. Nothing in the MCP surface posts a plain issue comment. That matters in exactly one place: the **Task 3 withhold**, which must be an issue comment and must not be a review.

Do not improvise around it. **Stop and ask the invoker to post it**, showing them the exact text:

> I can't post an issue comment without `gh` — there's no MCP tool for it. Here is the withhold comment to paste on the PR: `<text>`

Do not substitute a `COMMENT` review. Withhold exists so that no review verdict is recorded, and Rosie reads any review as a sign-off event.

---

## Body order

Exhaustive. Every line in the posted body maps to one of these, in this order:

| #   | Element                              | Notes                                                                                                                                    |
| --- | ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | One verdict line per aspect that ran | `**Code review:** 2 suggestions, 1 nit. No blockers.` Name any selected aspect that did not complete                                     |
| 2   | Count line                           | `3 findings posted inline. 34 candidates considered.`                                                                                    |
| 3   | Thread actions taken                 | One line per reply, position, or thread you closed. Omit the element entirely when there were none                                       |
| 4   | Non-inline findings fold             | Findings with no valid diff anchor, plus anything demoted by the anchor check                                                            |
| 5   | _Checked and clear_ fold             | Every cleared result, and every Gate 1 hypothesis with its terminal state                                                                |
| 6   | Outstanding / not-settled fold       | Anything `not settled`, with what would settle it. Omit when empty                                                                       |
| 7   | Footer                               | Provenance override if one happened, aspects that did not complete, and the generic-profile limitation when `repo_generic.md` was loaded |

**No free-floating prose.** Anything that does not map to an element above is cut, posted as a finding, or folded. There is no _general observations_ paragraph and no _overall this looks good_ opener — the verdict line already said that.

Target about **fourteen visible lines**, each fold counting as one.

---

## Sign-off wording

**The GitHub review verdict is the only sign-off mechanic in these repos.** Submit it under the invoker's own account.

| Verdict           | When                                                                          |
| ----------------- | ----------------------------------------------------------------------------- |
| `REQUEST_CHANGES` | At least one 🔴, and the invoker chose to block                               |
| `COMMENT`         | Findings worth posting, none blocking, or the invoker is not ready to approve |
| `APPROVE`         | No 🔴, and the invoker explicitly approved                                    |

Recommend and explain. Never select `APPROVE` on the invoker's behalf, and never submit a verdict the invoker did not name at Gate 2.

Neither target repo has a per-aspect approval marker — there is no separate QA or security plus-one convention in either one. Do not invent one. A marker no process recognizes reads as a sign-off to the author and is not.

QA and security conclusions are **verdict lines in the body**, explicitly advisory. Templates:

> **QA:** no blockers. The repo's documented CI command passes at `<sha>`. This repo has no separate QA sign-off — this is a statement, not a marker.

> **Security:** no blockers. Reviewed because question 3 fired (Jira text rendered into HTML). Advisory only; this repo has no separate security sign-off.

Repo merge requirements are **named, not granted**:

> Rosie requires all commits reviewed in this repo (`merge-requirements`), so any push after this approval leaves the new commits unreviewed and that check goes unmet again.

> This repo's Jira workflow expects a key in the title; it is missing.

---

## Identifiers

The **orchestrator** assigns identifiers after discovery, before Gate 2, using the invoker's initials plus a zero-padded number: `BK-001`, `BK-002`. Never `F1`, never `#3`. Aspects draft with the placeholder `<ID>` and must not invent initials.

Number in posting order, so the count line and the inline comments agree.

**During the walk and in the payload, cross-references are in-review identifiers**, not GitHub `discussion_r` URLs — those IDs do not exist until after the POST:

```markdown
Same root cause as BK-002.
```

After POST, a later re-review may link a posted thread. Do not invent a `discussion_r` URL at walk time. Backticking an identifier is fine **before** a URL exists; after a URL exists, the cross-reference is a markdown link, never backticks.

---

## The posting sequence

**This section is `gh`-only.** Without `gh`, follow **posting sequence, MCP variant** under [Posting without `gh`](#posting-without-gh) instead — there the review is three calls, not one, and building a single payload with `event` and `comments` together is the failure this skill exists to warn you about. Steps 2 and 4 below still apply in both paths: verify every anchor before you post, and confirm the PR did not move after.

Build the whole review as one JSON payload, verify its anchors, then POST once.

**1. Write the payload.**

```json
{
  "commit_id": "<$REVIEWED>",
  "event": "COMMENT",
  "body": "<the body, in the order above>",
  "comments": [
    { "path": "apps/initiative-dashboard/src/display.js", "line": 142, "side": "RIGHT", "body": "🟠 **BK-004 · Suggestion:** ..." }
  ]
}
```

`event` is whichever verdict the invoker named at Gate 2 — `COMMENT`, `REQUEST_CHANGES`, or `APPROVE`. The value above is an example, not a default.

**2. Verify every anchor. This is a required step, not advice.**

```bash
gh pr diff <n> -R "$GH_REPO" --patch > /tmp/pr.patch          # anchor source of truth
```

Without `gh`, the anchor source of truth is `pull_request_read` method `get_diff`.

For each entry in `comments`, confirm its `path` appears in the patch and its `line` falls inside an added or context hunk for that path on the `RIGHT` side. An inline comment anchored outside the diff **fails the entire POST** with a 422 — one bad anchor loses the whole review, not one comment.

**When an anchor fails: demote, do not drop.** Move that finding into the non-inline findings fold in the body, with its permalink, and note the demotion at Gate 2 if the walk has not closed. Never discard a finding the invoker approved, and never abandon the review over one anchor.

**3. POST once.**

```bash
gh api "repos/${GH_REPO}/pulls/${N}/reviews" --input /tmp/review.json
```

**4. Confirm the PR did not move.** `gh pr view <n> -R "$GH_REPO" --json headRefOid`. If it no longer matches `$REVIEWED`, say so in the closing message — the review posted against the SHA that was walked, and the author has pushed since.

**Report outcomes, not checks.** The anchor verification and the did-not-move check are silent when they pass. When one fails, say what it caught and what you did.

---

## One review per pass

Exactly one GitHub review per pass. Never a second review to add a finding that arrived late, and never a bare issue comment carrying findings — an issue comment is not attached to the review and does not carry the verdict, so the author gets the criticism without the context.

A finding that arrives after the POST waits for the re-review pass and is subject to its ratchet.

### Task 3 cheap artifact

When the delta touches nothing you reviewed, Gate 2 still happens. Show the one line, then ask **refresh** or **withhold**:

| Invoker choice                 | What to POST                                                            | What not to POST |
| ------------------------------ | ----------------------------------------------------------------------- | ---------------- |
| **Refresh** the prior approval | One review: `event` is `APPROVE`, body is that line, `comments` is `[]` | No issue comment |
| **Withhold**                   | One issue comment with that line, no verdict                            | No review        |

Never both. An issue comment does not satisfy Rosie's all-commits-reviewed; that is why refresh is a review.

```bash
# withhold only
gh api "repos/${GH_REPO}/issues/${N}/comments" -f body='Re-reviewed <$REVIEWED>… delta is <rebase | changelog | format>; nothing I reviewed moved. No new findings. Approval not refreshed.'
```

**Withhold has no MCP path.** Refresh does — it is a review, so `pull_request_review_write` `method: create` with `event: APPROVE` and no comments covers it. Withhold is an issue comment, and no MCP tool posts one. Stop and hand the invoker the text to paste; see **the withhold gap** above. Do not downgrade it to a `COMMENT` review to get it posted.

---

## Thread actions

Reply and position drafts are walked at Gate 2 **exactly as they would post**. Publication confirmation is not a substitute. A reply the invoker did not keep is not posted.

| Action                              | How                                                                                                                                                                                                                          |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reply on an existing thread         | `gh api "repos/${GH_REPO}/pulls/${N}/comments/<comment_id>/replies" -f body='...'` (or `add_reply_to_pull_request_comment` without `gh`) — use this whenever you are adding evidence or a correction to a point already made |
| Position against an existing thread | Reply on **that** thread with your evidence. Do not open a parallel thread to disagree                                                                                                                                       |
| Close your own thread               | Resolve it when the author addressed it, and say so in the thread actions line. **There is no REST endpoint for this** — see the mutation below                                                                              |

Resolving a thread is a GraphQL mutation and it takes the **thread's** node ID, not a comment ID. Use the thread list from Phase 1; if you must refresh it, rerun the paginated query in [`pr_reading.md`](pr_reading.md#conversation-listing-phase-1). Then:

```bash
gh api graphql -f query='
  mutation($t:ID!){ resolveReviewThread(input:{threadId:$t}){ thread{ isResolved } } }' -F t=<thread_node_id>
```

Without `gh`, use `pull_request_review_write` method `resolve_thread` with the same thread node ID.

**Do not resolve other people's threads.** Resolving a thread asserts that the person who opened it is satisfied, and you do not know that. This includes bot threads — if a bot's point is now moot, reply saying why and leave it open.

Thread actions happen as part of the single posting pass, and each one is named in element 3 of the body.

---

## The closing message

Print to the terminal after the POST:

```
Found <n> · shown <n> · posted <n>.
Cost: code review ~<n>k, qa ~<n>k, orchestration ~<n>k. <n> min wall-clock.
```

Cost is **per aspect**, not just a total. A total says the pass was expensive; the breakdown says which aspect was, which is what the invoker needs to decide whether to select it next time. Include orchestration separately when subagents ran.

When `posted / found` exceeds 0.5, add exactly one line:

```
Curation may have stopped happening — more than half of what this pass found reached the author.
```

Then the PR URL and the review URL (or the issue-comment URL on a Task 3 withhold).

---

## Task 2 never reads this file

Pre-flight does not post. It has no payload, no `gh api` write, no verdict, and no thread actions, so it never loads this file.

Task 2 still runs the Phase 1 listing commands in [`pr_reading.md`](pr_reading.md) so the author can see what reviewers will walk into. It takes the **comment shape** — the icon, the label, the impact line, the permalinks, the folds — from [`finding_contract.md`](finding_contract.md) and prints to the terminal grouped by severity. If a Task 2 run finds itself building a payload, that is a bug; stop and say so.

Task 3 **does** read this file. Use the cheap-artifact table above when the delta is empty; otherwise the full review payload.
