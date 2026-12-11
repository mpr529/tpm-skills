# tpm-jira-epic-description — process reference

> For the agent skill, see [SKILL.md](../SKILL.md).

This file links only to `SKILL.md`, the one hub that names every file under `references/`. Name a sibling reference in a code span, not a link.

**Version:** 1.0.2

---

## Purpose

Leadership and other teams reach epics by clicking through from initiative dashboards, review decks and the Gap Finder. An epic should say in plain language what it delivers and how anyone would know it is done. Many epics are created with a one-line description, or none, and then change shape over a quarter. This skill drafts that text from evidence (the epic's tickets, its L2's Scope, the docs already linked) and writes it only after the epic's owner approves.

The deliverable is a set of approved descriptions in Jira, each in one of two templates (`description_templates.md`), plus a short report of what was written and how to restore the old text.

## When to use this skill

- A new epic has a thin or missing description.
- A Jira hygiene check reports epics with no usable description.
- At quarter close, for epics that changed shape during the quarter.
- Before a review deck is built, so the Scope text the deck reads says the right thing.

Don't use it to park or reopen an epic, or to restructure a hierarchy (`tpm-program-plan`).

## Why each rule exists

- **Two templates.** Delivery epics end; bucket epics hold a stream of work. Forcing a Done-when onto a support bucket produces invented outcomes, and a bucket with no "what doesn't belong here" fills with feature work.
- **Evidence first.** Drafts that state outcomes no ticket supports get rejected by the team in review, or worse, get approved and mislead readers. Tracing each bullet to a ticket, the L2 Scope or a linked doc is what makes drafts survive owner review.
- **Stay inside the L2 Scope.** When an epic's work falls outside its L2, the fix is a re-link, not a wider description. Stretching the text hides the mismatch from the people who would fix it.
- **No dates, names or progress.** These go stale within weeks in a description, while Jira fields and status updates keep them current.
- **Short.** Dashboards and decks show the first lines of Scope. `tpm-sprint-review-slide` uses 1 to 2 sentences, at most 300 characters, of an L2's Vision or Scope.
- **Confidence ratings.** A Low rating tells the owner the draft is a question, not an answer, and keeps a grab-bag epic from getting a confident description it doesn't deserve.
- **Re-read, back up, carry links forward.** Owners edit descriptions while drafts are out for approval. The safe-write steps in `jira_write_discipline.md` keep the skill from overwriting their edits or dropping the links they rely on. The write replaces the whole field, so anything outside the template (macros, tables, images, mentions, other sections) is either kept or shown to the owner as removed; the script lists it so nothing goes silently.
- **Never an L2.** An L2 Capability's description follows the dashboard's L2 template, and the Initiative Dashboard and Jira Hygiene read its sections by heading. Replacing it with Scope / Done when would drop those sections and bring back "Missing" findings on the next scan, so L2s go to their owner. Initiatives (L1s) in TPMO follow the dashboard's templates too, so the script marks every TPMO issue, whatever its type.
- **A script for the mechanical rules.** `scripts/check_description.ts` checks the completeness rule, the limits, the wording rules, wiki markup and carried-forward links, so the hygiene flag and the pre-write check give the same answer every run. The values live in one place in the script, and the skill's tests fail if they stop matching `description_templates.md`. Judgment (evidence, L2 fit, confidence) stays with the agent and the owner.
- **Short deadlines for big batches.** A batch of drafts left open for weeks goes stale while teams keep changing Jira; a few days is enough for owners to answer.

The exact steps, approval and pass/fail rules are in [SKILL.md](../SKILL.md): see Instructions, Write gate and Quality rules. They are stated once, there.

## Common failure modes

| Failure | What happens | Prevention |
| --- | --- | --- |
| Invented outcomes | The description promises work no ticket covers | Evidence-first rule; Low rating and an owner question when the evidence is thin |
| Activity, not outcomes | "Work on X" bullets that nobody can check | Testable-outcome rule |
| Dropped links | Design docs and ADRs disappear from the epic | URLs are collected in step 4 and carried under References |
| Overwritten edit | An owner's change made during approval is lost | Re-read and compare the description itself right before each epic's write, one epic per call; back up to a file |
| Content outside the template lost | A panel, table, image or extra section disappears | The draft check lists it under "Will be removed"; the owner approves or it is kept verbatim |
| Markdown headings in an old description | `## Goal` renders as a numbered item and the draft keeps it | The wiki-markup rule fails a `##` or deeper line with no list item one level up, and a `#` line named like a template heading |
| An L2 or Initiative rewritten | Dashboard sections read by heading disappear | Stop on any TPMO issue, L2-template description, or issue that is not an epic |
| Wrong markup | Headings show as raw `h2.` or `##` text | Check the project's text format; restore the backup and redraft |
| Scope stretched past the L2 | The hierarchy mismatch is hidden | Note it for the owner as a re-link decision |
| Stale batch | Drafts approved weeks later no longer match Jira | Short deadline; re-read before writing |

## Related skills

- `tpm-program-plan`: maps workstreams onto L2 and L3 epics, whose descriptions this skill drafts
- `tpm-jira-merged-sweep`: closes out tickets stuck in Merged; it shares this skill's Jira write discipline and never edits a description
- `tpm-jira-park-epic`: parks or reopens an epic and adds or removes its Parked note; this skill leaves that note to it
- `tpm-jira-hierarchy-scan`: scans for hierarchy problems and points thin descriptions here

## Changelog

| Version | Date | Author | Changes |
| --- | --- | --- | --- |
| 1.0.2 | 2026-12-11 | TPM Skills Repository | Name a non-Error throw in the file-read error message instead of printing undefined; no other behavior change |
| 1.0.1 | 2026-12-11 | TPM Skills Repository | Hand hierarchy scans to tpm-jira-hierarchy-scan |
| 1.0.0 | 2026-12-10 | TPM Skills Repository | Initial release. |
