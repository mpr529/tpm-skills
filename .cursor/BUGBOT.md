# Bugbot rules — tpm-skills

The Workiva TPM skills library: one folder per skill under `skills/<name>/` (`SKILL.md`,
`process-reference.md`, optional `references/`, `scripts/`, and `test/`), repo tooling under
`scripts/` (validators, vendoring, packaging), and GitHub helpers under `.github/scripts/` (Python:
the Jira PR ticket job and the PR review digest). Authors are mostly Technical Program Managers.
Explain each finding in one or two plain sentences and suggest the fix.

The top priority is **sensitive data reaching a log**. GitHub Actions output, `::warning::` /
`::error::` annotations, and the step summary are visible to everyone with repo access, and skills
run in TPMs' own terminals, chats, and Slack channels.

These rules repeat what `skills/ci-review/SKILL.md` (the CI review skill) says. Keep the two in step;
`scripts/test_repo_scripts.py` checks the overlap.

## Blocking: sensitive data in logs

Logging sinks in this repo:

- Python (`.github/scripts/`, `scripts/`, `skills/*/scripts/`, `skills/*/references/*.py`): `print`
  (stdout or stderr), `logging`, `_die(...)` / `sys.exit(message)`, and raised exception messages.
- Node (`scripts/*.mjs`, `skills/*/scripts/*.js`, `skills/*/references/*.mjs`): `console.*`,
  `process.stdout` / `process.stderr`, and thrown error messages.
- Workflows: any `run:` output, `::warning::` / `::error::` / `::notice::` annotations, and
  `$GITHUB_STEP_SUMMARY`.
- Skill instructions: anything a `SKILL.md` or reference tells an agent to print, paste into chat,
  or post to Slack, Jira, Confluence, or a file the user shares.

If a changed line sends any of the following to one of those sinks, add a **blocking** Bug titled
"Sensitive data in logs" and suggest logging a status code, a count, an issue key, or a login
instead:

1. A secret value, or a variable that holds one. Secret names are listed under
   [Secret inventory](#secret-inventory); `os.environ["SLACK_BOT_TOKEN"]` and `jira_token` count.
2. An `Authorization` header, a `Bearer ` / `Basic ` string, or a `headers` dict that carries one.
3. A whole HTTP request or response body (`response.text`, `response.json()`, a GraphQL `errors`
   payload that echoes the query variables).
4. A raw `requests` exception: `str(exc)` and f-string `{exc}` quote the request URL, which carries
   Jira user-search queries (usernames, work emails) and the Jira host. Use
   `describe_request_error(exc)` in `.github/scripts/create_jira_pr_ticket.py`, which keeps the
   status line and drops the URL.
5. An email address or other personal data, including commit author emails and Jira or Slack
   profile fields. Report a count ("2 commit emails") or the GitHub login instead.
6. A skill instruction that tells the agent to `echo` / print a token, include it in a shared
   command transcript, put it in a URL, or paste it into a message. Skills may name the env var and
   header shape (an auth **contract**, per `SECURITY.md`), never ask for the value to be shown.

Patterns already in the repo to point at:

- `.github/scripts/pr_review_digest.py` never prints the Slack bot token; HTTP failures report only
  the status code or Slack's `error` field.
- `describe_request_error` and `report_unresolved_assignee` in
  `.github/scripts/create_jira_pr_ticket.py`, which reports how many Jira user searches ran, not the
  emails it searched for.

`PR_DIGEST_DRY_RUN=1` printing the digest (logins and PR titles) is intended for local runs; do not
flag it.

## Blocking: secrets in the diff

If a changed file adds any of these, add a **blocking** Bug titled "Secret committed":

- Token-shaped strings: `ghp_`, `gho_`, `github_pat_`, `xox[abpr]-`, `xapp-`,
  `https://hooks.slack.com/services/`, `AKIA` followed by 16 uppercase characters, a JWT (three
  base64 parts starting `eyJ`), a PEM private key block, or a long random string assigned to a name
  containing `TOKEN`, `SECRET`, `PASSWORD`, `PAT`, or `WEBHOOK`.
- Private URLs that should not be public (internal hosts with credentials or signed query strings).
- A `.env` file (other than `.github/scripts/.env.example`), `.agents/` planning files, or
  `package-lock.json`.

`.github/scripts/.env.example`, env var **names**, and header shapes in skill references are fine.

## Blocking: workflow secret handling

For `.github/workflows/*.yml`, add a **blocking** Bug when a change:

- uses `secrets: inherit` (pass an explicit `secrets:` map);
- uses `toJSON(secrets)` or prints `${{ secrets.* }}` / a secret-bearing env var with `echo`,
  `printf`, `cat`, `env`, `printenv`, or `set -x`;
- passes a secret as a command-line argument instead of an `env:` value;
- interpolates `${{ secrets.* }}` or untrusted `${{ github.event.* }}` text (PR titles, bodies,
  branch names) directly into `run:`;
- widens the top-level `permissions:` beyond `contents: read`;
- adds an `actions/checkout` without `persist-credentials: false`, or pins an action to a commit
  SHA (this repo pins tags).

## Non-blocking

- New behavior in `scripts/`, `skills/*/scripts/`, or `.github/scripts/` with no test in the matching
  suite (`scripts/test_*.py`, `skills/*/test/`, `.github/scripts/test_*.py`).
- A vague `description` or `Triggers:` list that another skill could claim, even when the validator
  is green.
- A heavy table or schema in `SKILL.md` that belongs in `references/`, or runtime content outside the
  skill folder.
- A missing reciprocal related-skill link (human review rule).
- A `package.json` `version` bump in a feature PR (Rosie bumps it after merge).

## Do not flag

| Pattern                                                                      | Why                                             |
| ---------------------------------------------------------------------------- | ----------------------------------------------- |
| `gha-ai-code-review` pins **without** `v` vs other `gha-*` pins **with** `v` | Two different tag schemes                       |
| Format-only Oxfmt churn                                                      | CI format gate                                  |
| Validator pairing / README-row / changelog-table / marketplace listing       | `pnpm validate:skills`                          |
| `Triggers:` format (quoted phrases, period, no duplicates across skills)     | `pnpm validate:skills`                          |
| Missing version bump or `updated` date on a changed skill                    | `pnpm validate:skills`                          |
| Changelog header, row order, dates, or author values                         | `pnpm validate:skills`                          |
| Missing `process-reference.md` on `skills/ci-review`                         | `.no-process-reference`; CI-only                |
| `ci-review` omitted from `marketplace.yaml`                                  | Marketplace skips CI-only on purpose            |
| Missing `.github/workflows/skill-scan.yml`                                   | PTAI-688; CONTRIBUTING says do not add it yet   |
| Unsigned commits or Rosie “all commits reviewed”                             | Other bots own those                            |
| Knip “unused” husky/oxfmt/pptxgenjs without reading `knip.jsonc`             | Intentional ignores                             |
| Vendored Mermaid / `skills/**/references/vendor/**`                          | Required artifacts; oxlint already ignores them |
| Byte-identical `tpm_html_theme.css` copies when both stay in lockstep        | `test_skill_packages.py` owns drift             |
| Absence of `CLAUDE.md`                                                       | This repo’s only agent guide is `AGENTS.md`     |
| `.github/scripts/.env.example`                                               | Documentation of env var names, not a leak      |
| Executable code under `skills/tpm-highlights-video/references/`              | Known exception to the `scripts/` rule          |

## Secret inventory

GitHub secrets the workflows use (`scripts/test_repo_scripts.py` fails when a workflow adds one that
is not listed here):

- `AI_CODE_REVIEW_AWS_ACCESS_KEY`, `AI_CODE_REVIEW_AWS_SECRET_KEY`
- `AI_CODE_REVIEW_BEDROCK_MODEL_HAIKU`, `AI_CODE_REVIEW_BEDROCK_MODEL_KIMI`,
  `AI_CODE_REVIEW_BEDROCK_MODEL_OPUS`, `AI_CODE_REVIEW_BEDROCK_MODEL_SONNET`
- `ENG_OPS_JIRA_TOKEN`, `JIRA_API_TOKEN`, `JIRA_BASE_URL`
- `SLACK_PR_REVIEW_DIGEST_BOT_TOKEN`
- `GITHUB_TOKEN`

Other credentials scripts and skills read from the environment: `ARTIFACTORY_PRO_USER` /
`ARTIFACTORY_PRO_PASS` (passed to uv as `UV_INDEX_PYPI_PROD_USERNAME` / `UV_INDEX_PYPI_PROD_PASSWORD`),
`GH_TOKEN`, and the Atlassian, Monday, and Slack MCP credentials skills rely on.

## Using Bugbot here

- Re-run a review: comment `cursor review` or `bugbot run`. Add `verbose=true` to see the rules
  table and a request id.
- Teach it a rule from a PR comment: `@cursor remember <fact>`. If the fact is about this repo,
  also add it to this file and `skills/ci-review/SKILL.md` so it is reviewed like code.
- Review before you push: `/review-bugbot` or `/review` in Cursor 3.7+, Agents, and the CLI.
- `.cursor/rules/*.mdc` files do not apply to Bugbot; only `.cursor/BUGBOT.md` files do.
