# Posting format

Read in Phase 1 after `$GH_REPO`, `$N`, and `$REVIEWED` are pinned. Conversation listing, the bind-to-PR invariant, and the posting sequence all live here. The walk shows every comment exactly as it will post, so the format has to be settled before the invoker sees the first item.

---

## Bind every GitHub call to the PR, not the working copy

Phase 1 parsed `owner`, `repo`, and `n` from the PR URL and set:

```bash
export GH_REPO=<owner>/<repo>
export N=<n>
```

`$REVIEWED` is `.headRefOid` from `gh pr view "$N" -R "$GH_REPO" --json url,headRefOid,baseRefName,draft`. Never `git rev-parse HEAD`. Conversation-listing and posting REST paths interpolate `${GH_REPO}` and `${N}`; both must be exported. An unset `N` yields `issues//comments`.

Rules for the rest of the run:

- Every `gh pr` call takes `-R "$GH_REPO"` (or `--repo "$GH_REPO"`).
- Every REST path is `repos/<owner>/<repo>/…` with those values already substituted. **Never** `repos/{owner}/{repo}/` — `gh api` fills those braces from **cwd**, which is the wrong repository whenever the invoker is not sitting in that clone.
- GraphQL uses `-f owner=<owner> -f repo=<repo>` from the same pair.
- Re-read the head SHA with `gh pr view "$N" -R "$GH_REPO" --json headRefOid`.

---

## When `gh` is not installed

Not every environment has the `gh` CLI or a `GH_TOKEN`/`GITHUB_TOKEN` for `curl`. Every **read** command in this file has an `mcp__github__*` equivalent, and so does every write except one — use `owner`, `repo`, and `pullNumber` params instead of `-R "$GH_REPO"`:

| `gh` command                                            | `mcp__github__*` equivalent                                                                                                                                                                                                     |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `gh pr view $N -R $GH_REPO --json headRefOid`           | `pull_request_read` method `get`                                                                                                                                                                                                |
| `gh pr checks $N -R $GH_REPO`                           | `pull_request_read` method `get_check_runs`                                                                                                                                                                                     |
| `gh run view <run_id> --log-failed`                     | `get_job_logs` with `run_id`, `failed_only: true`, `return_content: true` — expect it to overflow to a file; see **reading a red check** below                                                                                  |
| `gh api repos/.../issues/$N/comments` (GET)             | `pull_request_read` method `get_comments`                                                                                                                                                                                       |
| `gh api repos/.../pulls/$N/reviews`                     | `pull_request_read` method `get_reviews`                                                                                                                                                                                        |
| GraphQL `reviewThreads` query                           | `pull_request_read` method `get_review_comments`                                                                                                                                                                                |
| `gh pr diff $N -R $GH_REPO --patch`                     | `pull_request_read` method `get_diff` — the closest analogue, one unified patch. Fall back to `get_files` when `get_diff` exceeds the token limit, and to `get_file_contents` when an anchor line needs byte-level confirmation |
| `gh api repos/.../pulls/$N/reviews --input review.json` | see **posting sequence, MCP variant** below — this is **not** a single call                                                                                                                                                     |
| `gh api repos/.../pulls/$N/comments/<id>/replies`       | `add_reply_to_pull_request_comment`                                                                                                                                                                                             |
| GraphQL `resolveReviewThread` mutation                  | `pull_request_review_write` method `resolve_thread` (still needs `owner`/`repo`/`pullNumber` params even though the mutation itself only uses `threadId`)                                                                       |
| `gh api repos/.../issues/$N/comments` (POST)            | **none.** No MCP tool posts a plain issue comment — see **the withhold gap** below                                                                                                                                              |

`get_files` returns every changed file's full patch in one payload, so it can blow the token limit even on a PR with a modest real diff. **`perPage` is not a reliable fix.** One generated bundle's patch can exceed the limit on its own, so any page containing that file overflows no matter how small the page is. Measured on a 28-file PR in `tpm-utility-apps`: 167k patch characters total, of which two committed `GeneratedLogic.gs` bundles were 142k, the larger one 77k by itself. `perPage: 10` still overflowed.

Two things follow:

- **For the Phase 1 file list, expect the overflow and parse the saved result.** `get_files` has no parameter that suppresses patches, and scope sanity only wants names, counts, and status. When the call overflows, the result is written to a file rather than lost, so parse the names out of that file and move on.
- **For anchor verification, request the files you are actually anchoring in.** `get_file_contents` per path is bounded and sufficient. You never anchor a comment inside a generated bundle anyway, because the target repo's rule is that generated output is not hand-edited, so its patch is not worth a single token.

```bash
python3 -c "
import json, sys
d = json.load(open(sys.argv[1]))
fs = d if isinstance(d, list) else d.get('files', d)
print(len(fs), 'files')
for f in fs: print(f\"{f['additions']:>4}+ {f['deletions']:>4}- {f['status']:<8} {f['filename']}\")
" <saved-result-path>
```

### Reading a red check

Phase 1 asks whether each red check is this change's fault, a flake, or pre-existing. Answering that means reading the log, and `get_check_runs` does not return one.

`get_job_logs` applies only when `details_url` or `html_url` matches a GitHub Actions job: `.../actions/runs/<run_id>/job/<job_id>`. Parse **both** ids from that URL. The check-run entry's own `id` is the Checks API check run id. It is not the workflow job id, and the two are not always equal. Do not pass that `id` as `run_id` or as `job_id`.

Many checks in these target repos are not Actions jobs. Rosie (`merge-requirements`) points at `w-rmconsole.appspot.com`. Semgrep uses `/runs/<id>` without the Actions path. Some contexts have no workflow log at all. Do not call `get_job_logs` for those. Read `details_url`, the check `output`, or the status context, and say the workflow log was not available.

When the URL is an Actions job, `get_job_logs` takes `run_id` with `failed_only: true` for every failed job in the run, or the URL's `job_id` for one job. `run_id` is not a field on the `get_check_runs` entry. `tail_lines` defaults to 500; **do not lower it**. On Workiva's self-hosted runners the last ~60 lines are ARC job-completed hooks, credential teardown, and orphan-process cleanup, so a small tail returns housekeeping and no error. A short tail that shows nothing is not a green check — it is a tail that was too short.

The real failure is usually an `##[error]` line well above the cleanup block. When `failed_only` output is still all housekeeping, re-request that same URL `job_id` with a larger `tail_lines` before concluding anything.

**This call overflows the token limit too, and that is the normal case, not a failure.** A run-level `failed_only` read of two failed jobs measured 87k characters. Like `get_files`, the result is written to a file rather than lost. **Do not respond by lowering `tail_lines`** — that trades the overflow for a log that shows only cleanup, which is the failure mode the paragraph above warns about. Parse the saved file instead.

It parses easily, because the run-level read returns JSON rather than flat text, one entry per failed job:

```json
{ "run_id": 35919978009, "total_jobs": 23, "failed_jobs": 2,
  "logs": [ { "job_id": 107382223740, "job_name": "checks / dashboard", "logs_content": "…" } ] }
```

That `job_name` is what lets you attribute each `##[error]` to the check it belongs to. Attribute from it, never from timestamps — jobs overlap, and two red checks in one run routinely fail for two unrelated reasons:

```bash
python3 -c "
import json, sys
d = json.load(open(sys.argv[1]))
if not isinstance(d, dict) or 'logs' not in d:
    raise SystemExit('saved file is not a get_job_logs result — read the tool error before parsing')
for j in d['logs']:
    print('===', j['job_name'], j['job_id'])
    for line in j['logs_content'].split('\n'):
        if '##[error]' in line: print('   ', line.strip()[:200])
" <saved-result-path>
```

Infrastructure failures look like this and are not the author's fault:

```
Could not download the pnpm 12.3.4 binary: Could not reach https://registry.npmjs.org/... : fetch failed
##[error]Something went wrong, self-installer exits with code 1
```

A job that failed during setup never ran a test. Say which red checks you actually read, and do not generalize one confirmed flake to a second red check you did not open.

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

## Conversation listing (Phase 1)

Run all three. `gh pr view --comments` does not return inline review threads — do not use it for this. Paginate GraphQL while `pageInfo.hasNextPage` is true; pass `pageInfo.endCursor` as `$after` on the next page. Hand the combined list to every aspect brief.

**Without `gh`,** the three calls are `pull_request_read` methods `get_comments`, `get_reviews`, and `get_review_comments`. `get_review_comments` paginates the same way the GraphQL query does: pass `pageInfo.endCursor` back as `after` and loop while `pageInfo.hasNextPage` is true. A first page that looks complete is not evidence that it is.

```bash
gh api "repos/${GH_REPO}/issues/${N}/comments"
gh api "repos/${GH_REPO}/pulls/${N}/reviews"

gh api graphql -f query='
  query($owner:String!,$repo:String!,$n:Int!,$after:String){
    repository(owner:$owner,name:$repo){
      pullRequest(number:$n){
        reviewThreads(first:100, after:$after){
          pageInfo{ hasNextPage endCursor }
          nodes{ id isResolved comments(first:20){
            nodes{ databaseId author{login} path body }
          }}
        }}}}' -f owner=<owner> -f repo=<repo> -F n=<n>
```

Omit `-f after=` on the first page. Loop until `hasNextPage` is false.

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

**This section is `gh`-only.** Without `gh`, follow **posting sequence, MCP variant** under [When `gh` is not installed](#when-gh-is-not-installed) instead — there the review is three calls, not one, and building a single payload with `event` and `comments` together is the failure this skill exists to warn you about. Steps 2 and 4 below still apply in both paths: verify every anchor before you post, and confirm the PR did not move after.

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

Resolving a thread is a GraphQL mutation and it takes the **thread's** node ID, not a comment ID. Use the thread list from Phase 1; if you must refresh it, rerun the paginated query in Conversation listing. Then:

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

## Task 2 never reaches this section's posting commands

Pre-flight does not post. It has no payload, no `gh api` write, no verdict, and no thread actions.

Task 2 still runs the Phase 1 listing commands so the author can see what reviewers will walk into. It borrows the **comment shape** from this file — the icon, the label, the impact line, the permalinks, the folds — and prints to the terminal grouped by severity. Everything from the posting sequence onward does not apply to it. If a Task 2 run finds itself building a payload, that is a bug; stop and say so.

Task 3 **does** reach this file. Use the cheap-artifact table above when the delta is empty; otherwise the full review payload.
