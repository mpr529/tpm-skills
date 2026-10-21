# SKILL: Release Announcements and Coming Soon

> **Format:** TPM Process Reference (prompt-template / wiki variant)
> For the Claude Code / Cursor / Claude Desktop agent skill version, see [`SKILL.md`](SKILL.md)

**Version:** 1.0.1
**Category:** Communications
**PDLC Phases:** Release & Launch
**Skill tier:** Foundational
**AI-boost type:** Content generation · Tooling alignment

---

## Purpose

The Tech PMO Release Communications process standardizes how Tech tells GTM teams about
customer-impacting changes: one consistent Slack message for "coming soon" and one for
"released," posted in per-area `-product-updates` channels. This skill drafts those
messages from PM release notes and the project's record in the AI Product Lifecycle (PDLC)
repo, so the message is consistent, non-technical, and matches the template without the
author reformatting by hand.

It drafts only. A person reviews and posts.

---

## When to use this skill

- A feature is about a month from release and GTM needs a heads-up (Coming Soon).
- A feature has shipped or is rolling out (Release Announcement).
- A PM hands over release notes and you need the standard internal message.
- **Not** for customer-facing release notes, help articles, or marketing copy. Those
  belong to Content Design and PMM.
- **Not** for the `-highlights` style demo updates aimed at Tech teams.

---

## Definitions

| Term                     | Definition                                                                                                                                |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| **Coming Soon**          | Heads-up sent about 1 month before release. Approximate timing, readable by all audiences.                                                |
| **Release Announcement** | Sent when a customer-impacting feature releases. Posted in the Coming Soon thread when one exists.                                        |
| **PDLC repo**            | `Workiva/wk-ai-product-lifecycle`, branch `context-branch`. One `projects/<slug>/` folder per initiative with `state.yaml` and artifacts. |
| **Internal-only**        | Guidance in release briefs and FAQs about what not to tell customers or promote (unreleased agents, dates, the engineering driver).       |

---

## Schema

### Input

| Field  | Required | Notes                                                  |
| ------ | -------- | ------------------------------------------------------ |
| Type   | Yes      | Coming Soon or Release Announcement. Asked if unclear. |
| Source | Yes      | PM release notes, project name or link, or both.       |
| Timing | Yes      | Environments and dates. Never invented.                |

### Output

One Slack-ready message using the template in [`references/templates.md`](references/templates.md), followed by a "Things to check" list. Nothing is posted.

---

## Quality standards

Testable pass/fail:

1. The Overview is 1-2 sentences and contains no engineering terms.
2. Every date and link traces to a source, or is marked `[Link]` (links) or `TBA` (dates). No template line is dropped because its value is missing.
3. No internal-only guidance appears in the message.
4. The questions channel and the `-product-updates` channel were both asked about; the questions channel is a placeholder until answered.
5. Headers, field names, and icons match the template exactly.
6. A Coming Soon request with a target under about 3 weeks away or already past is flagged before drafting.
7. The skill is draft-only. It never posts to Slack; a person always does the posting.

---

## AI usage guide

### 1. From a project name

Say the project name or paste a PDLC link. The skill finds the slug, reads release notes,
release brief, and `state.yaml`, and drafts. Answer its channel question.

> "Draft a release announcement for decommission-ml-ui-client."

### 2. From PM notes only

Paste the notes and say the type. The skill drafts from them and lists what it could not
confirm (links, SKUs, dates).

### 3. Coming Soon too close to release

If the target is under about 3 weeks away, the skill suggests a Release Announcement
instead. You can still ask for the Coming Soon and it softens the timing line.

---

## Common failure modes

| Failure                                      | Cause                                                               | Prevention                                                                 |
| -------------------------------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Announces "Available Now" for unshipped work | PDLC `current_step` or GA step lags or leads reality                | Cross-check release table and `release_date`; confirm status with the user |
| Leaks internal guidance                      | Release brief FAQ lists unreleased agents or the engineering reason | Leave out internal-only content; list omissions under "Things to check"    |
| Wrong questions channel                      | Channel copied from another feature or example                      | Always ask; offer candidates                                               |
| Posted in the wrong area                     | `-product-updates` channel guessed for a cross-area feature         | Suggest the likely area, list all five, and ask                            |
| Invented links or dates                      | Source missing a value                                              | Placeholder plus open-items list                                           |
| Long, technical overview                     | PM paragraph pasted through                                         | Cut to 1-2 sentences, plain language                                       |
| GitHub MCP 401                               | Connector auth in some hosts                                        | Use the `gh` CLI commands in `references/pdlc_sources.md`                  |

---

## Related skills

- `SKILL: Critique` (`../tpm-critique/SKILL.md`): stakeholder review before posting.
- `SKILL: Status Reporting & Program Health` (`../tpm-status-report/SKILL.md`): releases feed status reporting.

---

## Changelog

| Version | Date       | Author                | Changes                                                                                                                                                                        |
| ------- | ---------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1.0.1   | 2026-10-21 | TPM Skills Repository | Related skills: drop tpm-ai-writing, which was removed from the library.                                                                                                       |
| 1.0.0   | 2026-10-13 | TPM Skills Repository | Initial release: Coming Soon and Release Announcement drafting from PM notes and the AI PDLC repo; internal-only filtering; channel always asked; Coming Soon lead-time check. |
