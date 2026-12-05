# TPM Review — Reference Material

Companion to [`SKILL.md`](../SKILL.md) and `process-reference.md`.

This is the one reference file the main agent reads in full (Task 1 step 4, Task 2 step 3): the key definitions, the work folder, the reviewer brief, the Flags check, the progress and score lines, the rating scale, and the synthesis and action-list formats. Each persona's prompt is in its own file (`persona_engineering_manager.md`, `persona_product_manager.md`, `persona_ux_designer.md`, `persona_vp_sponsor.md`, `persona_technical_program_manager.md`), which only that persona's sub-agent reads, and the calibration blocks are in `artifact_calibrations.md`. Failure modes are in `process-reference.md#common-failure-modes`.

## Contents

- Key definitions
- Work folder
- Reviewer brief
- Flags check
- Progress and score lines
- Rating Scale
- Cross-Persona Synthesis Format
- Prioritized Action List Format

## Key definitions

- **Artifact**: any written TPM work product (status report, stakeholder update, PRD, exec brief, RAID summary, program plan).
- **Persona**: one of five expert reviewers (EM, PM, UX Designer, VP/Sponsor, Technical Program Manager), each with its own lens and tone; the **panel** is all five, reviewing independently and in parallel.
- **Flags**: the table that ends every review, one row per issue: theme, `material` or `minor`, and a phrase quoted from the artifact.
- **Synthesis**: the cross-persona table of themes built from the Flags; the **prioritized action list** ranks improvements by impact and urgency; each persona gives its own **overall rating** out of 100 with a letter grade.

---

## Work folder

Make one folder per review with `mktemp -d "${TMPDIR:-/tmp}/tpm-critique.XXXXXX"` and keep its absolute path (`<work>` below); shell variables do not carry over between tool calls, so write the path out in every command.

| Path | Holds |
| --- | --- |
| the user's file, or `<work>/artifact.md` | the artifact. When the user gave a path, use it as is. When the artifact was pasted, write it once, verbatim, to `<work>/artifact.md`; never retype it into a prompt |
| `<work>/reviews/<id>.md` | one review per persona, written by its sub-agent: `em`, `pm`, `ux`, `vp`, `tpm` |
| `<work>/themes.txt` | the theme grouping for the synthesis, written by the main agent |

| Persona | `<id>` | Prompt file | Subagent description |
| --- | --- | --- | --- |
| Engineering Manager | `em` | `persona_engineering_manager.md` | `"Engineering Manager review"` |
| Product Manager | `pm` | `persona_product_manager.md` | `"Product Manager review"` |
| UX Designer | `ux` | `persona_ux_designer.md` | `"UX Designer review"` |
| VP / Project Sponsor | `vp` | `persona_vp_sponsor.md` | `"VP / Project Sponsor review"` |
| Technical Program Manager | `tpm` | `persona_technical_program_manager.md` | `"Technical Program Manager review"` |

Make `<work>/reviews` before starting the sub-agents.

## Reviewer brief

Give each persona sub-agent this brief, with its row of the table above filled in. The brief names files; it never carries the artifact, the prompt or the calibration text.

> You are one reviewer on a panel for a TPM artifact. Read `<skill-dir>/references/<prompt file>` and follow the prompt in it as your instructions. Fill its placeholders yourself: `[ARTIFACT]` is the whole of `<artifact path>` (read the full file); `[ARTIFACT_TYPE_CALIBRATION]` is the fenced block under `### <confirmed type heading>` in `<skill-dir>/references/artifact_calibrations.md`; `[AUDIENCE]` is <audience or "not specified">; `[PURPOSE]` is <purpose or "not specified">; `[CONCERNS]` is <concerns or "none specified">. Read only those three files, and judge the artifact alone: do not open links or attachments it names. Write your review, in exactly the structure the prompt gives and ending with its Flags table, to `<work>/reviews/<id>.md`. Write that one file and nothing else. Answer with one line only: `<id>: <score>/100 — <letter grade>, <number of Flags rows> flags`.

**Inline fallback.** Where the host's sub-agents cannot read or write files (a sub-agent says so, or answers with its review instead of the line), read that persona's prompt file and the calibration block yourself, fill every placeholder with the full text, send the filled prompt, and write the returned review to `<work>/reviews/<id>.md` yourself. The sequential fallback works the same way, with you writing each pass to its review file.

## Flags check

Every persona prompt ends its review with a Flags table, one row per issue: `| Theme | Severity | Quote |`, severity `material` or `minor`, and a quote of 3 to 20 words copied exactly from the artifact. `scripts/check_flags.ts` reads the review files and the artifact and proves each review usable and each quote real (Quality rule 1):

```sh
node <skill-dir>/scripts/check_flags.ts --artifact <artifact path> <work>/reviews/*.md
```

It prints one line per review (`<id> ok: <Persona> <score>/100 — <grade>, <n> flags` or `<id> unusable: <what is missing>`), then one line per flag, numbered per review: `<id>-<n> <material|minor> | <theme> | "<quote>" | found` or `| NOT FOUND`. Quotes are compared ignoring case, runs of spaces, curly quotes, dashes and Markdown `*` and backticks. A `warning:` line marks a letter grade that does not match the rating scale. Exit codes: `0` every review usable and every quote found; `3` a review unusable, a quote not found or a grade mismatch; `2` bad input.

- **Unusable review:** send that persona's brief once more; then mark it not completed (Subagent dispatch rules 3 and 4).
- **Quote not found:** start one sub-agent with: "Open `<work>/reviews/<id>.md`. These Flags quotes are not in `<artifact path>`: <list>. Replace each with a phrase copied exactly from the artifact, or delete the row. Change nothing else. Answer with one line: `<id>: fixed <n>, deleted <n>`." Run the check again. A flag still not found stays out of the synthesis; name it in one line under the table.
- **Grade mismatch:** report the persona's score with the grade the scale gives, and say so in one line.

## Progress and score lines

Print one progress line per persona as each review completes:

```
✓ Engineering Manager review complete
✓ Product Manager review complete
✓ UX Designer review complete
✓ VP / Project Sponsor review complete
✓ Technical Program Manager review complete
```

If a review is still unusable after one retry, print this line in its place and continue with the rest:

```
✗ [Persona] review could not be completed after retry
```

After every subagent has returned or failed, print the score line from each completed review, and `not completed` for any persona that failed:

```
**Engineering Manager:** [score]/100 — [letter grade]
**Product Manager:** [score]/100 — [letter grade]
**UX Designer:** [score]/100 — [letter grade]
**VP / Project Sponsor:** [score]/100 — [letter grade]
**Technical Program Manager:** [score]/100 — [letter grade]
```

## Rating Scale

Score as a number out of 100. Assign the letter grade matching the range.

| Score | Letter | Description |
| --- | --- | --- |
| 95–100 | A | Publish-ready |
| 90–94 | A- | Strong with minor polish |
| 87–89 | B+ | Good — clear strengths, a few gaps to close |
| 83–86 | B | Solid foundation, specific areas need attention |
| 80–82 | B- | Good foundation, noticeable gaps to address |
| 77–79 | C+ | Has merit, but significant gaps remain |
| 73–76 | C | Core structure present, major revision needed |
| 70–72 | C- | Fundamental issues to resolve |
| 65–69 | D | Needs substantial rework |
| 60–64 | D- | Critical gaps throughout |
| 59 or below | F | Major rework needed — do not send |

---

## Cross-Persona Synthesis Format

After collecting the completed persona reviews (at least 2 of 5), generate this table from their Flags rows. Each row is a theme: one or more flags, from one or more reviews, about the same issue.

**Build it with the script.** Write `<work>/themes.txt`, one theme per line: the theme name, a colon, and the ids of the flags it groups (`Timeline credibility: em-1, pm-2, vp-1`). Put every found flag in exactly one theme and no flag that was not found. Then run the check with `--themes`:

```sh
node <skill-dir>/scripts/check_flags.ts --artifact <artifact path> --themes <work>/themes.txt <work>/reviews/*.md
```

It prints the table below, already in action-list order: each persona's cell is 🔴 when one of its flags in the theme is `material`, 🟡 when its flags there are all `minor`, ✅ when it has none there, and — when its review is missing or unusable; Priority follows the rules below; rows are ordered by priority, then by how many personas flagged them. It prints a `problem:` line and exits `3` for a flag left out, a flag in two themes, or an id that is not a found flag: fix `themes.txt` and run it again. It also exits `3` while a review is unusable, a quote is not found or a grade mismatches, even once the Flags check is done; with no `problem:` line, the table is final. Paste the table it prints; do not edit the cells.

```markdown
## Cross-Persona Synthesis

| Theme        | EM       | PM       | UX       | VP       | TPM      | Priority     |
| ------------ | -------- | -------- | -------- | -------- | -------- | ------------ |
| [theme name] | 🔴/🟡/✅ | 🔴/🟡/✅ | 🔴/🟡/✅ | 🔴/🟡/✅ | 🔴/🟡/✅ | High/Med/Low |
```

**Signal legend:**

- 🔴 Flagged as a material issue by this persona
- 🟡 Minor concern noted by this persona
- ✅ Not flagged by this persona
- — Persona did not complete; name the missing personas in one line under the table

**Priority derivation rules:**

- **High** — flagged 🔴 by 2 or more personas, OR flagged 🔴 by the VP/Sponsor alone
- **Med** — flagged 🔴 by exactly 1 persona (non-VP), OR flagged 🟡 by 2 or more personas
- **Low** — flagged 🟡 by exactly 1 persona only

Aim for 4–8 themes. Consolidate closely related items into one row rather than listing every sub-point separately.

---

## Prioritized Action List Format

After the synthesis table, output this section. Items are ordered strictly by priority (High first, then Med, then Low). Within the same priority tier, order by number of personas that flagged the issue (more personas = higher within tier).

Use **bold** for each persona name in the "Flagged by" line — no emoji dots, no HTML:

- **Engineering Manager**
- **Product Manager**
- **UX Designer**
- **VP / Project Sponsor**
- **Technical Program Manager**

Output is designed for terminal/chat readability. Use horizontal rules (`---`) between action items and plain bold text for persona names (no HTML color spans — they don't render in terminal chat). Follow this format exactly:

```markdown
## Prioritized Action List

**1. [Specific action]**
Why it matters: [the underlying gap this addresses]
Flagged by: **Engineering Manager**, **Product Manager**
Suggested rewrite: "[one specific plain-language sentence or phrase showing the fix — direct, no hedging, no AI voice]"

---

**2. [Specific action]**
Why it matters: [the underlying gap this addresses]
Flagged by: **UX Designer**
Suggested rewrite: "[one specific plain-language sentence or phrase showing the fix — direct, no hedging, no AI voice]"

---

**3. [Specific action]**
...
```

CRITICAL formatting rules:

- Each action item starts with a bold numbered action line
- Fields appear on consecutive lines directly below — no blank lines within an item
- A `---` horizontal rule separates every item from the next
- Do NOT put a `---` before the first item or after the last item
- Persona names are **bold** — no emoji dots, no HTML color spans
- Each action must be specific enough that the author knows exactly what to change without follow-up questions
- The suggested rewrite must be a usable edit — not a description of what to do, but the actual words or a concrete example of the fix
