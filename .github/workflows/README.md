# Workflows

Branch protection on `master` requires only `Rosie` and `merge-requirements`. Rosie's `merge-requirements` waits on the PR's build, so any PR job below that goes red fails the PR and holds the merge. The PR page prefixes each check with its workflow name (`CI / checks / skills`). `scripts/docs-drift.test.ts` fails when a job in `ci.yml` or `jira.yml` has no row here.

| Workflow                    | Job id                     | Check name                                                                                                   | Effect                                          |
| --------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------- |
| `ci.yml`                    | `validate`                 | `checks / skills`                                                                                            | Fails the PR                                    |
| `ci.yml`                    | `checks`                   | `checks / format`, `checks / lint`, `checks / additional-checks (...)` and the other `Workiva/gha-ts` checks | Fails the PR                                    |
| `ci.yml`                    | `workflow-lint`            | `checks / workflow-lint`                                                                                     | Fails the PR                                    |
| `ci.yml`                    | `skill-evaluator`          | `checks / skill-evaluator`                                                                                   | Fails the PR                                    |
| `ci.yml`                    | `ci-extras`                | `checks / ci-extras`                                                                                         | Fails the PR                                    |
| `ci.yml`                    | `marketplace-sync-install` | `checks / marketplace-sync-install`                                                                          | Fails the PR; skipped on tags                   |
| `ci.yml`                    | `marketplace-sync`         | `checks / marketplace-sync`                                                                                  | Fails the PR; skipped on tags                   |
| `ci.yml`                    | `cloud-agent`              | `checks / cloud-agent`                                                                                       | Fails the PR                                    |
| `jira.yml`                  | `ticket`                   | `checks / ticket`                                                                                            | Fails the PR; skipped for bot authors and forks |
| `renovate.yaml`             | `run`                      | None                                                                                                         | Scheduled and manual runs only                  |
| `gha-security-scanner.yaml` | `semgrep`                  | None                                                                                                         | Scheduled and manual runs only                  |
