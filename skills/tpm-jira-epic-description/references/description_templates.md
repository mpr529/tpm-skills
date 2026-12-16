# tpm-jira-epic-description — description templates

> Loaded by [SKILL.md](../SKILL.md). The procedure and drafting rules are there; this file holds the templates, the completeness rule, the output format and worked examples.

## Templates

Write in Jira wiki markup: `h2.` headings and `*` bullets (`#` for a numbered list). A section runs from its `h2.` line to the next `h2.` or `h3.` line.

### Template A: delivery epic

Use it when the epic has an end state: a milestone, a feature, a migration, a set of spikes.

```
h2. Scope
<1 to 3 sentences: what this epic delivers and for whom. Name what is out of scope only when a sibling epic or the L2 boundary makes it easy to confuse.>
h2. Done when
* <testable outcome>
* <testable outcome>
h2. References
* <every link carried forward from the old description>
```

Leave out `h2. References` when the old description had no links.

### Template B: bucket epic

Use it for a standing container: support, tech debt, CVEs, releases, or a yearly holding area.

```
h2. Purpose
Hold <kind of work> for <team> <year, for a yearly bucket>.
h2. What belongs here
<What goes in. What does not, and where it goes instead, as KEY (Summary). For a yearly bucket: "Close this epic at the end of <year>.">
```

## Completeness rule

A description passes when either:

| Template | Required headings |
| --- | --- |
| A | `Scope` and `Done when` |
| B | `Purpose` and `What belongs here` |

and the whole description is at least 150 characters. A description that fails is reported as "no usable description".

## Limits

| Section | Limit |
| --- | --- |
| Scope | At most 400 characters |
| Done when | 2 to 5 bullets |

## Wording rules

Scope and Done when carry no dates and no progress words. `scripts/check_description.ts` checks both.

- **Dates:** ISO dates (`2027-03-01`), slash dates with a real month and day and either a year (`12/31/2027`) or a preceding by, on, before, until or due (`by 3/1`), a month with a day or year (`March 1`, `Mar 2027`), and quarters (`Q1 2027`, `2027Q1`).
- **Progress words:** `in progress`, `almost done`, `underway`, `on track`, `blocked`, `behind schedule`, `ahead of schedule`, `percent complete`, `% complete`, `so far`.

Progress words match as whole words, so "unblocked" and "session tracking" pass. A slash pair with no year and no by, on, before, until or due ("1/2 of the components", "24/7") is not a date.

Write descriptions in Jira wiki markup. A Markdown heading fails the check: a `#` line with a name the template uses (`# Scope`), or a `##` or deeper line with no list item one level up directly above it (`## Goal` on its own). Other `#` lines are numbered-list items in wiki markup (`##` nested under `#`), leading spaces and non-breaking spaces from the Jira editor are ignored, and `{code}` and `{noformat}` blocks are not checked. Done when counts top-level `*` and `#` items.

## Output format

One block per epic, shown for approval:

```
### KEY (Summary)
Owner: <assignee> · Parent: <L2 KEY (Summary), or none> · Template: A|B · Confidence: High|Medium|Low
Current description: <empty, or the first 200 characters>
Will be removed: <each item from the check's willBeRemoved list, or "nothing">

<draft in a code block, exactly as it will be written>

Notes for owner: <mismatches, misplaced children, questions, or "none">
```

## Worked examples

### Delivery epic

```
h2. Scope
Teams can run the component test suite against the new styling engine without importing the old one, so a migrated app tests the same code it ships.
h2. Done when
* Unit tests import components only from the design system package.
* Visual regression tests run against the new styling engine.
* A lint rule blocks new imports of the old styling engine in tests.
```

### Bucket epic

```
h2. Purpose
Hold support requests and small fixes for the Reporting team in 2027.
h2. What belongs here
Bugs and support questions raised by other teams that take under a week. Feature requests go to ABC-900 (Reporting Feature Intake) instead. Close this epic at the end of 2027.
```
