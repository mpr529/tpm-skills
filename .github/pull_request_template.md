## Summary

What does this PR change and why?

## Type of change

- [ ] New skill under `skills/`
- [ ] Updated existing skill under `skills/`
- [ ] Documentation or repo hygiene only

## Checklist

- [ ] I did not commit secrets (see [SECURITY.md](../SECURITY.md)).
- [ ] `pnpm run format` and `pnpm run lint` pass from the repo root.
- [ ] `pnpm test` passes from the repo root.
- [ ] `pnpm validate:skills` passes.
- [ ] If this adds a skill: I followed every step in [CONTRIBUTING.md — Adding a skill](../CONTRIBUTING.md#adding-a-skill).
- [ ] [REVIEW.md](../REVIEW.md) is updated if this changes what a reviewer should check (a new skill, a CI gate or validator rule, or a convention).
- [ ] Bumped version + changelog row for every changed skill (CI enforces): SKILL.md `version` and `updated` (and their `metadata.version` and `metadata.updated` copies), the `**Version:**` line in `references/process-reference.md`, and a new top row in its changelog.

## Testing

How was this verified (commands, screenshots, or N/A)?

## Screenshots (optional)

Screenshots make review easier. Add example output or a rendered artifact a skill produces, and before/after screenshots for anything touching UI. Leave this section out if there is nothing visual. Use synthetic data only; no real customer data, secrets, or internal URLs.

## Impact on consumers

Call out any breaking changes. If a shipped skill changed, note whether TPMs should update through the Workiva AI Marketplace in Cursor.
