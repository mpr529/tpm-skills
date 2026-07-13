# Security

## Reporting a vulnerability

Do not open a public GitHub issue for security-sensitive reports.

1. Contact your organization’s security team or PMO tooling owners through the channel defined in your internal runbook.
2. If this repository is under a GitHub organization, use **Security → Report a vulnerability** on the repository if enabled.

Replace this section with links to your org’s disclosure policy and SLAs when available.

## Secrets and configuration

- Never commit API keys, tokens, passwords, or private data files.
- Use `.env.example` to document required variables; store real values in a secrets manager or local `.env` (gitignored).
- The `_core` libraries document **auth contracts** (environment variable names, header shapes); they must not embed credentials.
