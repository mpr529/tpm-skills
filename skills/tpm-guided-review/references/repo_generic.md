# Repo profile — generic fallback

Loaded when the PR's repository (`$GH_REPO`) is neither `Workiva/tpm-skills` nor `Workiva/tpm-utility-apps`. The workflow, the gates, and the posting format are unchanged; only the repo-specific checklist is missing. Do not infer the repo from the origin remote of the working copy.

---

## State the limitation twice

**At setup**, as part of what was gathered:

> This repo has no profile in this skill — v1 carries checklists for `Workiva/tpm-skills` and `Workiva/tpm-utility-apps` only. I will review the code itself and read whatever conventions the repo documents, but treat repo-convention coverage as unchecked.

**In the posted review footer**, verbatim enough that the author is not misled:

> Repo conventions were not checked — this reviewer carries checklists for two repositories and this is not one of them.

Do not imply coverage you do not have. A review that silently skips the repo's own rules is worse than one that says it skipped them, because the author cannot tell which happened.

---

## Read what the repo documents

Before discovery, look for and read whatever exists:

`REVIEW.md` (a repo's own review guide; read it first when present) · `README.md` · `CONTRIBUTING.md` · `AGENTS.md` or `CLAUDE.md` · `.github/pull_request_template.md` · the `scripts` block in `package.json`, `Makefile`, `pyproject.toml`, or equivalent · `.github/workflows/` for what CI runs

Findings that cite a rule the repo states are worth posting. Findings that cite a convention you inferred from three files are not — that is how a reviewer flags Prettier in a repo that moved to Oxfmt.

---

## Generic checklist

### Correctness

- The change does what the PR description and ticket say it does, and nothing else
- Edge cases at the boundaries the diff introduces: empty, null, single element, maximum, concurrent
- Error paths return or raise something the caller can act on, rather than swallowing
- No behavior change that the description does not mention

### Tests

- Tests exist for the paths touched, and they fail without the change. A test that passes with the fix reverted is not a test
- Test names describe the behavior, not the function
- No new test asserts on incidental detail that will break on the next refactor

### Readability

- Names say what the thing is. A comment explaining a name is usually a naming finding
- Comments explain intent or constraint, not mechanics
- The diff is scoped to one change. Unrelated edits smuggled in are a 🟡 worth naming, because they cost every future reviewer of that file

### Risk

- Secrets, tokens, and credentials are not in the diff
- Untrusted input reaching a template, query, command line, or deserializer
- New dependencies: justified, and the lockfile change limited to what was added
- Migrations, deletions, and anything not reversible after deploy

### Repo mechanics

- CI green on the head SHA, or each red check explained as this change's fault, a flake, or pre-existing
- Whatever gate the repo documents was run, using the repo's own command

---

## Checklist and gate

Paste the generic checklist above into every `qa` and `security` brief. When the repo has a root `REVIEW.md` at `$REVIEWED`, paste its checklist and "do not flag" sections too, and use the gate it names; otherwise the gate is whatever the repo documents.

---

## Everything else is unchanged

Provenance check, both gates, the twelve-finding cap, the severity ladder, the dedup rules, permalinks at the reviewed SHA, one review per pass, and the closing counter all apply exactly as they do for a profiled repo. The GitHub review verdict is still the only sign-off mechanic; do not adopt a marker convention you saw in the repo's history unless the repo documents it.
