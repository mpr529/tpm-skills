# Homebrew: `tpm-skills`

The installable formula lives in [`tpm-skills.rb`](tpm-skills.rb). Copy it into your organization tap (for example `Workiva/homebrew-tap`) as `Formula/tpm-skills.rb`.

## First-time setup

1. Copy `tpm-skills.rb` into the tap repository.
2. Update the formula **`url`**, **`sha256`**, and **`version`** so they match the GitHub archive you want to ship.

Generate `sha256` for a commit or tag (after the commit exists on GitHub):

```bash
REF=2dfbf415d6fa437f540f15752903f73ede13c35b
curl -fsSL "https://github.com/Workiva/tpm-skills/archive/${REF}.tar.gz" | shasum -a 256
```

If `brew install` fails with a checksum error, the archive on GitHub does not match the committed `sha256` — re-run the command above and update the formula.

3. Verify locally:

```bash
brew install --build-from-source ./Formula/tpm-skills.rb
tpm-skills sync --claude --dry-run
```

## User-facing commands

```bash
brew install workiva/tap/tpm-skills && tpm-skills sync --claude
brew install workiva/tap/tpm-skills && tpm-skills sync --cursor
```
