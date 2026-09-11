# Posting format

Read at the end of discovery, **before** Gate 2 opens. The walk shows every comment exactly as it will post, so the format has to be settled before the invoker sees the first item.

---

## Body order

Exhaustive. Every line in the posted body maps to one of these, in this order:

| # | Element | Notes |
|---|---|---|
| 1 | One verdict line per aspect that ran | `**Code review:** 2 suggestions, 1 nit. No blockers.` Name any selected aspect that did not complete |
| 2 | Count line | `3 findings posted inline. 34 candidates considered.` |
| 3 | Thread actions taken | One line per reply, position, or thread you closed. Omit the element entirely when there were none |
| 4 | Non-inline findings fold | Findings with no valid diff anchor, plus anything demoted by the anchor check |
| 5 | *Checked and clear* fold | Every cleared result, and every Gate 1 hypothesis with its terminal state |
| 6 | Outstanding / not-settled fold | Anything `not settled`, with what would settle it. Omit when empty |
| 7 | Footer | Provenance override if one happened, aspects that did not complete, and the generic-profile limitation when `repo_generic.md` was loaded |

**No free-floating prose.** Anything that does not map to an element above is cut, posted as a finding, or folded. There is no *general observations* paragraph and no *overall this looks good* opener — the verdict line already said that.

Target about **fourteen visible lines**, each fold counting as one.

---

## Sign-off wording

**The GitHub review verdict is the only sign-off mechanic in these repos.** Submit it under the invoker's own account.

| Verdict | When |
|---|---|
| `REQUEST_CHANGES` | At least one 🔴, and the invoker chose to block |
| `COMMENT` | Findings worth posting, none blocking, or the invoker is not ready to approve |
| `APPROVE` | No 🔴, and the invoker explicitly approved |

Recommend and explain. Never select `APPROVE` on the invoker's behalf, and never submit a verdict the invoker did not name at Gate 2.

Neither target repo has a per-aspect approval marker — there is no separate QA or security plus-one convention in either one. Do not invent one. A marker no process recognizes reads as a sign-off to the author and is not.

QA and security conclusions are **verdict lines in the body**, explicitly advisory. Templates:

> **QA:** no blockers. `npm run ci` passes at `<sha>`. This repo has no separate QA sign-off — this is a statement, not a marker.

> **Security:** no blockers. Reviewed because question 3 fired (Jira text rendered into HTML). Advisory only; this repo has no separate security sign-off.

Repo merge requirements are **named, not granted**:

> Rosie requires all commits reviewed in this repo, so any push after this approval leaves the new commits unreviewed and `merge-requirements` goes unmet again.

> This repo's Jira workflow expects a key in the title; it is missing.

---

## Identifiers

Invoker initials plus a zero-padded number: `BK-001`, `BK-002`. Never `F1`, never `#3`.

Number in posting order, so the count line and the inline comments agree.

**Every cross-reference to an identifier is a markdown link**, never backticks:

```markdown
Same root cause as [BK-002](https://github.com/<owner>/<repo>/pull/<n>#discussion_r123456789).
```

Backticking an identifier silently drops the link and leaves the author searching the thread for it.

---

## The posting sequence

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
gh pr diff <n> --patch > /tmp/pr.patch          # anchor source of truth
```

For each entry in `comments`, confirm its `path` appears in the patch and its `line` falls inside an added or context hunk for that path on the `RIGHT` side. An inline comment anchored outside the diff **fails the entire POST** with a 422 — one bad anchor loses the whole review, not one comment.

**When an anchor fails: demote, do not drop.** Move that finding into the non-inline findings fold in the body, with its permalink, and note the demotion at Gate 2 if the walk has not closed. Never discard a finding the invoker approved, and never abandon the review over one anchor.

**3. POST once.**

```bash
gh api repos/{owner}/{repo}/pulls/<n>/reviews --input /tmp/review.json
```

**4. Confirm the PR did not move.** Re-read the head SHA. If it no longer matches `$REVIEWED`, say so in the closing message — the review posted against the SHA that was walked, and the author has pushed since.

**Report outcomes, not checks.** The anchor verification and the did-not-move check are silent when they pass. When one fails, say what it caught and what you did.

---

## One review per pass

Exactly one review per pass. Never a second review to add a finding that arrived late, and never a bare issue comment carrying findings — an issue comment is not attached to the review and does not carry the verdict, so the author gets the criticism without the context.

A finding that arrives after the POST waits for the re-review pass and is subject to its ratchet.

**Exception — Task 3 cheap artifact.** When the delta touches nothing you reviewed, post **one issue comment**, not a review: no verdict, no inline comments, no payload. It carries no findings, so the rule above does not apply. Gate 2 still confirms before it posts.

```bash
gh api repos/{owner}/{repo}/issues/<n>/comments -f body='Re-reviewed <$REVIEWED>… delta is <rebase | changelog | format>; nothing I reviewed moved. No new findings.'
```

---

## Thread actions

| Action | How |
|---|---|
| Reply on an existing thread | `gh api repos/{owner}/{repo}/pulls/<n>/comments/<comment_id>/replies -f body='...'` — use this whenever you are adding evidence or a correction to a point already made |
| Position against an existing thread | Reply on **that** thread with your evidence. Do not open a parallel thread to disagree |
| Close your own thread | Resolve it when the author addressed it, and say so in the thread actions line. **There is no REST endpoint for this** — see the mutation below |

Resolving a thread is a GraphQL mutation and it takes the **thread's** node ID, not a comment ID. List the threads, find yours, then resolve it:

```bash
gh api graphql -f query='
  query($owner:String!,$repo:String!,$n:Int!){
    repository(owner:$owner,name:$repo){
      pullRequest(number:$n){
        reviewThreads(first:100){
          nodes{ id isResolved comments(first:1){ nodes{ author{login} path } } }
        }}}}' -f owner=<owner> -f repo=<repo> -F n=<n>

gh api graphql -f query='
  mutation($t:ID!){ resolveReviewThread(input:{threadId:$t}){ thread{ isResolved } } }' -F t=<thread_node_id>
```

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

Then the PR URL and the review URL.

---

## Task 2 never reaches this section

Pre-flight does not post. It has no payload, no `gh api` call, no verdict, and no thread actions.

Task 2 borrows the **comment shape** from this file — the icon, the label, the impact line, the permalinks, the folds — and prints to the terminal grouped by severity. Everything from the posting sequence onward does not apply to it. If a Task 2 run finds itself building a payload, that is a bug; stop and say so.

Task 3 **does** reach this file, including for the one-line artifact. Use the cheap-artifact exception above, not the review payload.
