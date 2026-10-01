# Repo profile — `Workiva/tpm-utility-apps`

> Supporting reference for `tpm-dev-team`. Load only when `gh repo view --json nameWithOwner -q .nameWithOwner` returns `Workiva/tpm-utility-apps` (`SKILL.md` Step 3). Any other repo: do not load this file.

Google Apps Script utilities under `apps/`, shared logic under `packages/`. These lists add this repo's paths to the accessibility-auditor decision in `SKILL.md` **When to spawn the accessibility auditor** and to platform detection in `references/accessibility_auditor.md`.

## User-visible UI (spawn the accessibility auditor)

- basename `Stylesheet.html`, `JavaScript.html`, `Client.html`, or `Index.html`
- `apps/*/src/` modules that emit markup or styles (`cells.js`, `detail-html.js`, `timeline.js`, `html.js`, `display.js`, and equivalents)
- other `apps/**/*.html` that render the live app chrome (not generated docs)

All of these are **HTML (Apps Script)** for the auditor: skip Unify and audit WCAG 2.1 AA against the emitted HTML/ARIA.

## Not UI on their own (do not spawn)

- generated `Help.html` / `WhatsNew.html`
- `Version.gs`
- parsers
- changelogs, markdown docs, tests-only changes, and lockfiles

If any UI path above also changed, still spawn.
