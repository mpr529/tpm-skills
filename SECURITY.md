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

- Each package is an exact version in `DEPS` in the skill's `scripts/setup.py`, installed with `npm install --ignore-scripts --no-package-lock` into a work folder with its own private `package.json`. npm checks each package's integrity against the registry, and no install script runs. The user's npm config is never changed; `--npm-registry` picks the registry for one run.
- Version bumps arrive through Renovate (the `setup.py` regex manager, held for the same 7 days as every other package), which patch-bumps the skill. When reviewing one, check that only the `DEPS` pins and the skill version changed and that no `<script src>` pointing at a CDN was added.
