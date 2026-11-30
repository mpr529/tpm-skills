# tpm-pillar-review-expert — process reference

> For the agent skill, see [SKILL.md](SKILL.md).

**Version:** 1.0.0

---

## Purpose

Institutional memory for the biweekly P&T Pillar Reviews. It answers what was decided, what each pillar is working on, which actions and asks are open, and what is worth raising with senior leadership. It reads a bundled snapshot under `references/` and checks Google Drive for newer decks and Gemini notes on each question.

## When to use this skill

- Asking what happened or was decided in a pillar review.
- Prepping for an upcoming review or a leadership 1:1.
- Finding open actions, asks, or cross-pillar dependencies.
- Refreshing the snapshot after new reviews ("refresh the pillar review skill"), following [references/refresh.md](references/refresh.md).

## Knowledge base

The snapshot (as of 2026-11-23) lives in `references/`: [process.md](references/process.md), [people.md](references/people.md), [cross-pillar-themes.md](references/cross-pillar-themes.md), [manifest.md](references/manifest.md), [refresh.md](references/refresh.md), plus one file per pillar under `references/pillars/` and one per meeting under `references/meetings/`. It contains meeting-derived content, so keep the repo private.

## Quality standards

Pass/fail rules for a finished output are in [SKILL.md — Style](SKILL.md). State each rule once, there.

## Common failure modes

- Snapshot goes stale: answers miss reviews newer than the manifest date; the live Drive check and refresh offer exist to catch this.
- Gemini notes misattribute speakers from shared rooms; attributions from those rooms must be hedged.
- Deck recommendations get reported as decisions; only meeting-confirmed items count as decided.

## Related skills

- [tpm-pillar-review-deck](../tpm-pillar-review-deck/SKILL.md): builds the review deck this skill answers questions about.

## Changelog

| Version | Date       | Author                | Changes          |
| ------- | ---------- | --------------------- | ---------------- |
| 1.0.0   | 2026-11-30 | TPM Skills Repository | Initial release. |
