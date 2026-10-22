# Reading the PR

Read in Phase 1 of every task, after `$GH_REPO`, `$N`, and `$REVIEWED` are pinned. The bind-to-PR invariant, the read commands without `gh`, reading a red check, and conversation listing all live here. Posting lives in [`posting_format.md`](posting_format.md), which Task 2 never reads.

## Contents

- Bind every GitHub call to the PR, not the working copy
- When `gh` is not installed
- Conversation listing (Phase 1)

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

Not every environment has the `gh` CLI or a `GH_TOKEN`/`GITHUB_TOKEN` for `curl`. Every **read** command in this file has a GitHub MCP equivalent (Claude Code: `mcp__github__<tool>`; Cursor: the same tool name on the GitHub MCP server) — use `owner`, `repo`, and `pullNumber` params instead of `-R "$GH_REPO"`. The write commands, including the one write that has no equivalent, are mapped in [`posting_format.md`](posting_format.md#posting-without-gh), which Tasks 1 and 3 read before Gate 2:

| `gh` command                                  | GitHub MCP equivalent                                                                                                                                                                                                           |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `gh pr view $N -R $GH_REPO --json headRefOid` | `pull_request_read` method `get`                                                                                                                                                                                                |
| `gh pr checks $N -R $GH_REPO`                 | `pull_request_read` method `get_check_runs`                                                                                                                                                                                     |
| `gh run view <run_id> --log-failed`           | `get_job_logs` with `run_id`, `failed_only: true`, `return_content: true` — expect it to overflow to a file; see **reading a red check** below                                                                                  |
| `gh api repos/.../issues/$N/comments` (GET)   | `pull_request_read` method `get_comments`                                                                                                                                                                                       |
| `gh api repos/.../pulls/$N/reviews`           | `pull_request_read` method `get_reviews`                                                                                                                                                                                        |
| GraphQL `reviewThreads` query                 | `pull_request_read` method `get_review_comments`                                                                                                                                                                                |
| `gh pr diff $N -R $GH_REPO --patch`           | `pull_request_read` method `get_diff` — the closest analogue, one unified patch. Fall back to `get_files` when `get_diff` exceeds the token limit, and to `get_file_contents` when an anchor line needs byte-level confirmation |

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
