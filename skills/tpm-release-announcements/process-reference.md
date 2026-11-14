# tpm-release-announcements — process reference

> For the agent skill (steps, quality rules, and the draft-only rule), see [SKILL.md](SKILL.md). It runs in Claude Code and Cursor.

**Version:** 1.1.1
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

Requests this skill turns away (customer-facing release notes, help articles, marketing
copy, and `-highlights` demo updates) are in [SKILL.md — Task detection](SKILL.md#task-detection).

---

## Definitions

| Term                     | Definition                                                                                                                                |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| **Coming Soon**          | Heads-up sent about 1 month before release. Approximate timing, readable by all audiences.                                                |
| **Release Announcement** | Sent when a customer-impacting feature releases. Posted in the Coming Soon thread when one exists.                                        |
| **PDLC repo**            | `Workiva/wk-ai-product-lifecycle`, branch `context-branch`. One `projects/<slug>/` folder per initiative with `state.yaml` and artifacts. |
| **Internal-only**        | Guidance in release briefs and FAQs about what not to tell customers or promote (unreleased agents, dates, the engineering driver).       |

---

## Inputs and output

The skill asks for the message type, the source (PM release notes, a project name or link,
or both), and the environments and dates; see [SKILL.md — Step 1](SKILL.md#step-1-gather-inputs).
It returns one Slack-ready message in the template from
[`references/templates.md`](references/templates.md), followed by a "Things to check" list.
Nothing is posted.

---

## Quality standards

The pass/fail checks are in [SKILL.md — Quality rules](SKILL.md#quality-rules).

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

A Coming Soon is meant to land about a month ahead. When the target is closer than that,
the skill suggests a Release Announcement instead (the cut-off is in
[SKILL.md — Step 3](SKILL.md#step-3-decide-the-type)). You can still ask for the Coming
Soon, and it softens the timing line.

---

## Common failure modes

| Failure                                      | Cause                                                               | Prevention                                                                             |
| -------------------------------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Announces "Available Now" for unshipped work | PDLC `current_step` or GA step lags or leads reality                | Cross-check release table and `release_date`; confirm status with the user             |
| Leaks internal guidance                      | Release brief FAQ lists unreleased agents or the engineering reason | Leave out internal-only content; list omissions under "Things to check"                |
| Wrong questions channel                      | Channel copied from another feature or example                      | Always ask; offer candidates                                                           |
| Posted in the wrong area                     | `-product-updates` channel guessed for a cross-area feature         | Suggest the likely area, list all five, and ask                                        |
| Invented links or dates                      | Source missing a value                                              | Placeholder plus open-items list                                                       |
| Long, technical overview                     | PM paragraph pasted through                                         | Cut to 1-2 sentences, plain language                                                   |
| GitHub MCP 401                               | Connector auth in some hosts                                        | Use the `gh` CLI commands in `references/pdlc_sources.md`                              |
| Fallback source skipped                      | Atlassian, Google Drive, or Slack MCP server not connected          | The skill names the skipped source under "Things to check"; paste the content yourself |

---

## Related skills

- [`tpm-critique`](../tpm-critique/SKILL.md): stakeholder review before posting.
- [`tpm-status-report`](../tpm-status-report/SKILL.md): releases feed status reporting.
- [`tpm-highlights-video`](../tpm-highlights-video/SKILL.md): a branded video reel of demo recordings to link from the announcement.

---

## Changelog

| Version | Date       | Author                | Changes                                                                                                                                                                        |
| ------- | ---------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1.1.1   | 2026-11-14 | TPM Skills Repository | Removes narrating comments from scripts and code blocks; no change to behavior.                                                                                                |
| 1.1.0   | 2026-10-29 | TPM Skills Repository | Adds Task detection, names each fallback MCP tool for Claude Code and Cursor, uses a 21-day Coming Soon cutoff, and links tpm-highlights-video.                                |
| 1.0.1   | 2026-10-21 | TPM Skills Repository | Related skills: drop tpm-ai-writing, which was removed from the library.                                                                                                       |
| 1.0.0   | 2026-10-13 | TPM Skills Repository | Initial release: Coming Soon and Release Announcement drafting from PM notes and the AI PDLC repo; internal-only filtering; channel always asked; Coming Soon lead-time check. |
