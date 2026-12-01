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

Skills do not vendor third-party bundles; `pnpm validate:skills` fails on a vendored bundle, a hardcoded Workiva, Jira, or Atlassian hostname, and a script that calls the network ([AGENTS.md — Skill hygiene](AGENTS.md#skill-hygiene)). `third_party_bundles_allowed` in [`scripts/validate_skills.config.json`](scripts/validate_skills.config.json) is empty.

A skill that needs an npm package at run time installs it at build instead. `tpm-highlights-video` installs GSAP and Source Sans 3 into its build folder with `scripts/setup.py`:

- Each package is an exact version in `DEPS` in the skill's `scripts/setup.py`, with the sha512 tarball integrity npm reports for that version in `INTEGRITY` beside it. `setup.py` writes both into a lockfile in a work folder with its own private `package.json` and runs `npm ci --ignore-scripts --prefer-offline`, so npm rejects a tarball whose hash differs from the pin (`EINTEGRITY`, setup exits 2) and no install script runs. The lockfile lists the pins only, so a pinned package must have no dependencies (both do not; the bump script refuses one that does). An existing work folder is reused only when npm's own record of what it installed (`node_modules/.package-lock.json`) shows the pinned integrity and the files the assembler copies exist; otherwise it is reinstalled. `setup.py` refuses to overwrite a `package.json` it did not write, and each npm run has a 5 minute timeout.
- What this does and does not cover: it catches a changed tarball for a pinned version (a compromised registry or mirror, a poisoned cache). It does not catch a bad pin chosen at bump time (the hash is read from the registry by `pnpm run bump:setup-deps-skills`, so review a pin change as you would a lockfile change), and it does not re-hash files already on disk: someone who can write to the kept build folder can change what a reused tree contains. The user's npm config is never changed; `--npm-registry` picks the registry for one run (for the pinned scope, `@fontsource`, as well, so a scoped registry in a user's `.npmrc` does not override it).
- Version bumps arrive through Renovate (the `setup.py` regex manager, held for the same 7 days as every other package), which rewrites the `DEPS` version; its post-upgrade task `pnpm run bump:setup-deps-skills` then refreshes `INTEGRITY` with `npm view <package>@<version> dist.integrity` (the Renovate runner needs `npm` and registry access) and patch-bumps the skill. When reviewing one, check that only the `DEPS` pins, their `INTEGRITY` hashes and the skill version changed and that no `<script src>` pointing at a CDN was added.
