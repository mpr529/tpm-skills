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
- [ ] `python3 scripts/validate_skills.py --strict-duplicate-triggers --strict-warnings` passes (or `pnpm validate:skills`).
- [ ] If this adds a skill: `SKILL.md` and `process-reference.md` both exist (or `.no-process-reference` for CI-only), the README Skills table includes the literal path `skills/<name>/SKILL.md`, and related skills are linked both ways.
- [ ] If this is a user-visible change to an existing skill: version bumped in SKILL.md frontmatter, the `**Version:**` line in `process-reference.md`, and a changelog row.

## Testing

How was this verified (commands, screenshots, or N/A)?

## Impact on consumers

Call out any breaking changes. If a shipped skill changed, note that TPMs should reinstall with `--force` (see the README install commands).
