# Reading project context from the AI PDLC repo

Repo: `Workiva/wk-ai-product-lifecycle`, branch `context-branch`, folder `projects/<slug>/`. Dashboard: https://pdlc.workiva.dev.

Use the `gh` CLI. The GitHub MCP may return 401 in some hosts.

```bash
# list projects
gh api "repos/Workiva/wk-ai-product-lifecycle/contents/projects?ref=context-branch" --jq '.[].name'

# project state (raw file: works over 1 MB and needs no base64 decoding)
gh api -H "Accept: application/vnd.github.raw" "repos/Workiva/wk-ai-product-lifecycle/contents/projects/<slug>/state.yaml?ref=context-branch"

# artifact list, then one artifact
gh api "repos/Workiva/wk-ai-product-lifecycle/contents/projects/<slug>/artifacts?ref=context-branch" --jq '.[].name'
gh api -H "Accept: application/vnd.github.raw" "repos/Workiva/wk-ai-product-lifecycle/contents/projects/<slug>/artifacts/release-brief.md?ref=context-branch"
```

## What to read, in order

| File                                                    | Use it for                                                                                                                            |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `artifacts/release-notes.md`                            | Customer-facing title and wording, how-to-find steps, release sequence table, where the note is filed                                 |
| `artifacts/release-brief.md`                            | Internal enablement: availability by SKU, dates, links (help article, demo, support), questions channel. Its FAQ may be internal-only |
| `state.yaml`                                            | `summary`, `status_summary`, `current_step`, per-step `release_date`, `references` (briefs, demos, docs), Jira keys                   |
| `artifacts/product-brief.md` / `product-brief-draft.md` | Customer-facing "what and why" when no release docs exist yet                                                                         |

## Pitfalls

- **Internal-only guidance.** Release briefs often say what NOT to tell customers (unreleased agents, dates, selling points, the engineering reason for a change). Leave it out of the announcement.
- **Status can lag.** `current_step` or the GA step may not reflect a ship that already happened. Cross-check the release sequence table, `release_date` fields, and `status_summary`.
- **Projects without the standard sequence.** Some projects roll out by environment (see `release-plan.md`) and skip EAP/Beta/GA. Use the environment dates for Availability.
- **Wording drift.** PM-supplied notes and the repo's final release note can differ. Prefer the more specific, later version and tell the user which you used.
- **Slug matching.** Match the user's name to a slug by listing `projects/`. If more than one is plausible, ask.
