# Security

## Reporting a vulnerability

Do not open a public GitHub issue for security-sensitive reports.

1. Use **Security → Report a vulnerability** on this repository to send a private report to the maintainers.
2. If private reporting is unavailable to you, contact the repository code owners, `@Workiva/pmo-tools` (see [`.github/CODEOWNERS`](.github/CODEOWNERS)), directly rather than posting details in an issue, pull request, or public channel.

## Secrets and configuration

- Never commit API keys, tokens, passwords, or private data files.
- Use [`.github/scripts/.env.example`](.github/scripts/.env.example) to document required variables when a script needs them; store real values in a secrets manager or local `.env` (gitignored).
- Skill references may document **auth contracts** (environment variable names and header shapes), but they must never embed credentials.

## Supply chain

Some skills ship committed third-party bundles under `skills/<name>/references/vendor/` so they work offline and without a CDN. Those bundles are never edited by hand:

- Each vendored bundle and the skills it ships into are registered in [`scripts/vendor-bundles.mjs`](scripts/vendor-bundles.mjs); each of those skills and has a generated `skills/<name>/vendor-manifest.json` that pins every vendored file by package version and sha256.
- `pnpm run check:vendor` rebuilds every bundle from the locked npm packages, verifies each file against its manifest pin, and fails if the rebuild leaves any diff. CI runs it on every pull request.
- Version bumps arrive through Renovate, which reruns the vendor script and commits the regenerated bundle, manifest, and `third_party_notices.md` together. When reviewing one, check that the manifest's package versions match the bump and that no `<script src>` pointing at a CDN was added.
