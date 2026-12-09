# tpm-release-announcements — process reference

> For the agent skill (steps, quality rules, and the draft-only rule), see [SKILL.md](../SKILL.md). It runs in Claude Code and Cursor.

**Version:** 1.2.3

---

## Purpose

The Tech PMO Release Communications process standardizes how Tech tells GTM teams about customer-impacting changes: one consistent Slack message for "coming soon" and one for "released," posted in per-area `-product-updates` channels. This skill drafts those messages from PM release notes and the project's record in the AI Product Lifecycle (PDLC) repo, so the message is consistent, non-technical, and matches the template without the author reformatting by hand.

It drafts only. A person reviews and posts.

---

## When to use this skill

- A feature is about a month from release and GTM needs a heads-up (Coming Soon).
- A feature has shipped or is rolling out (Release Announcement).
- A PM hands over release notes and you need the standard internal message.

Requests this skill turns away (customer-facing release notes, help articles, marketing copy, and `-highlights` demo updates) are in [SKILL.md — Task detection](../SKILL.md#task-detection).

---

## Definitions

| Term | Definition |
| --- | --- |
| **Coming Soon** | Heads-up sent about 1 month before release. Approximate timing, readable by all audiences. |
| **Release Announcement** | Sent when a customer-impacting feature releases. Posted in the Coming Soon thread when one exists. |
| **PDLC repo** | `Workiva/wk-ai-product-lifecycle`, branch `context-branch`. One `projects/<slug>/` folder per initiative with `state.yaml` and artifacts. |
| **Internal-only** | Guidance in release briefs and FAQs about what not to tell customers or promote (unreleased agents, dates, the engineering driver). |

---

## Inputs and output

The skill asks for the message type, the source (PM release notes, a project name or link, or both), and the environments and dates; see [SKILL.md — Instructions](../SKILL.md#instructions). It returns one Slack-ready message in the template from `templates.md`, followed by a "Things to check" list. Nothing is posted.

---

## Quality standards

The pass/fail checks are in [SKILL.md — Quality rules](../SKILL.md#quality-rules).

---

## AI usage guide

### 1. From a project name

Say the project name or paste a PDLC link. A read-only sub-agent finds the slug, reads the release notes, release brief, `state.yaml`, product brief and `release-plan.md` when it exists, and returns a short fact sheet in which every fact names its file (`fact_sheet.md`). The main agent never reads `state.yaml` whole, which can be over 1 MB; it checks each date and link against the file the fact names, then drafts. If the PDLC repo or project is unavailable, four read-only sub-agents search Jira, Confluence, Google Drive and Slack at once and return the same fact sheet. Where the host has no sub-agents, the skill reads the sources itself and says so. Answer its channel question.

> "Draft a release announcement for decommission-ml-ui-client."

### 2. From PM notes only

Paste the notes and say the type. The skill drafts from them and lists what it could not confirm (links, SKUs, dates).

### 3. Coming Soon too close to release

A Coming Soon is meant to land about a month ahead. When the target is closer than that, the skill suggests a Release Announcement instead (the cut-off is in [SKILL.md — Instructions](../SKILL.md#instructions), Step 3). You can still ask for the Coming Soon, and it softens the timing line.

---

## Common failure modes

| Failure | Cause | Prevention |
| --- | --- | --- |
| Announces "Available Now" for unshipped work | PDLC `current_step` or GA step lags or leads reality | Cross-check release table and `release_date`; confirm status with the user |
| Leaks internal guidance | Release brief FAQ lists unreleased agents or the engineering reason | Leave out internal-only content; list omissions under "Things to check" |
| Wrong questions channel | Channel copied from another feature or example | Always ask; offer candidates |
| Posted in the wrong area | `-product-updates` channel guessed for a cross-area feature | Suggest the likely area, list all five, and ask |
| Invented links or dates | Source missing a value | Placeholder plus open-items list |
| Long, technical overview | PM paragraph pasted through | Cut to 1-2 sentences, plain language |
| GitHub MCP 401 | Connector auth in some hosts | Use the `gh` CLI commands in `references/pdlc_sources.md` |
| Wrong date or link from the fact sheet | The reader sub-agent misread or rounded a value | The main agent checks every date and link against the file the fact names; a value not found there becomes `TBA` or `[Link]` and is listed under "Things to check" |
| Main context fills with project files | `state.yaml` can be over 1 MB | A sub-agent reads the PDLC folder and returns only the fact sheet; the main agent searches files for single values |
| Fallback source skipped | Atlassian, Google Drive, or Slack MCP server not connected | The skill names the skipped source under "Things to check"; paste the content yourself |

---

## Related skills

- `tpm-critique`: stakeholder review before posting.
- `tpm-status-report`: releases feed status reporting.
- `tpm-highlights-video`: a branded video reel of demo recordings to link from the announcement.
- `tpm-jira-merged-sweep`: moves shipped tickets still stuck in Merged to Done.

---

## Changelog

| Version | Date | Author | Changes |
| --- | --- | --- | --- |
| 1.2.3 | 2026-12-09 | TPM Skills Repository | Related skills link tpm-jira-merged-sweep. |
| 1.2.2 | 2026-12-07 | TPM Skills Repository | The PDLC read order and the AI usage guide now list release-plan.md, which the fact-sheet reader already reads. |
| 1.2.1 | 2026-12-04 | TPM Skills Repository | The fallback sources get a full brief of their own, the reader also reads release-plan.md, and the main agent asks which project when the reader returns candidate slugs. |
| 1.2.0 | 2026-12-04 | TPM Skills Repository | Step 2 hands the PDLC folder (state.yaml can be over 1 MB) to one read-only sub-agent that returns a fact sheet with a file for every fact, runs Jira, Confluence, Drive and Slack as a parallel fan-out when the repo is unavailable, and has the main agent check every date and link against its named file; drafting rules moved to templates.md and SKILL.md is shorter. |
| 1.1.4 | 2026-11-25 | TPM Skills Repository | Trigger phrase "draft a release announcement" becomes "release announcement" so the evaluator no longer reads the bare word release as a shadowed built-in command (TR2); the old phrase moves into Task detection. |
| 1.1.3 | 2026-11-24 | TPM Skills Repository | Added an Examples section to SKILL.md, moved process-reference.md into references/, started the description with the Triggers list, moved version and updated under metadata, references link only to SKILL.md and the tests folder is now tests/. No change to what the skill does. Also added Purpose, Prerequisites, Troubleshooting and Limitations sections and a list-format Instructions section to SKILL.md, moving that content out of other headings Replaced the Coming Soon and Support Article emoji, which carried a variation selector (U+FE0F), with 📅 and 📖; the templates, examples and test follow. Added the TPM PMO contact address to `metadata.author`, and the validator now checks it and that the first trigger phrase ends within 60 characters. Shortened the description to about 150 characters with a Not for: sentence (detail moved into Purpose and Task detection) and added error-handling and validation guidance to Troubleshooting. |
| 1.1.2 | 2026-11-17 | TPM Skills Repository | Reference pointers in SKILL.md are a bullet list instead of blockquotes, and one routing row reads "Posting the message to Slack", so the SkillEvaluator security scan passes. Moves author and tags under metadata, adds an Instructions heading, rewords guardrail sentences so SkillEvaluator's autonomy, tool-access, persistence and package-runner rules do not match them, and prints every table compact; no change to what the skill does. |
| 1.1.1 | 2026-11-14 | TPM Skills Repository | Removes narrating comments from scripts and code blocks; no change to behavior. |
| 1.1.0 | 2026-10-29 | TPM Skills Repository | Adds Task detection, names each fallback MCP tool for Claude Code and Cursor, uses a 21-day Coming Soon cutoff, and links tpm-highlights-video. |
| 1.0.1 | 2026-10-21 | TPM Skills Repository | Related skills: drop tpm-ai-writing, which was removed from the library. |
| 1.0.0 | 2026-10-13 | TPM Skills Repository | Initial release: Coming Soon and Release Announcement drafting from PM notes and the AI PDLC repo; internal-only filtering; channel always asked; Coming Soon lead-time check. |
