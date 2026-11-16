# Finding contract

Everything you must obey is in this file, plus any repo-checklist excerpt the orchestrator pasted into your brief. You will not be told to open another file, and nothing in this file links out — if a rule matters to you, it is written here or in that pasted excerpt.

## Contents

- The two rules that matter most
- Severity ladder
- The finding record
- `verification`
- Comment draft shape
- Folds
- Never a `suggestion` block
- Permalinks
- Dedup vocabulary
- Cleared results
- Legal output blocks

---

## The two rules that matter most

**You return findings. You have read-only access to the pull request.** No review, no comment, no thread reply, no reaction, no approval. You have no posting step and no path to one. The orchestrator posts, once, after a human walks every item.

The orchestrator briefs you with the existing conversation (issue comments, review verdicts, inline threads). Dedup against that list. If the brief has no conversation section, emit `## QUESTION` asking for it rather than drafting as if the PR were silent. For `qa` and `security`, the brief also pastes the loaded repo's checklist and gate. If your aspect is `qa` or `security` and the brief has no checklist section, emit `## QUESTION` asking for it rather than returning green against a contract that does not name the repo's gate.

**Draft each comment at full quality.** The orchestrator does not compose prose from your summary — your `draft` is what the author reads, character for character, after the invoker approves or edits it. A draft that says _consider refactoring this_ wastes the only chance the finding gets.

---

## Severity ladder

Highest first:

| Icon | Tier    | Label in the comment | Means                                               |
| ---- | ------- | -------------------- | --------------------------------------------------- |
| 🔴   | blocker | `Blocker`            | Must change before merge. **Only this tier blocks** |
| 🟠   | major   | `Suggestion`         | You want the change, and you can live without it    |
| 🟡   | minor   | `Suggestion`         | Worth fixing; the author decides                    |
| 🟢   | nit     | `Nit`                | Preference. Say so plainly                          |
| 🔵   | info    | `Info`               | Context the author should have. No action requested |

The label column is the whole mapping — every posted comment carries exactly one icon and that icon's label, and no other label is legal. 🟠 and 🟡 share `Suggestion` because the author's decision is the same either way; the icon carries the strength.

**A 🔴 must name what it blocks** in a `blocks:` field: the specific broken behavior, failing gate, or violated repo rule. If you cannot name it, it is 🟠.

**Propose, do not inflate.** A 🔴 corrected down to 🟠 in front of the invoker is a worse outcome for the finding than proposing 🟠 in the first place, because the correction costs the finding its credibility along with its severity. Severity is a claim about consequence, not about how much you want it fixed.

---

## The finding record

One record per finding. Fields:

| Field          | Required        | Contents                                                                                                                        |
| -------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `aspect`       | yes             | `code-review`, `qa`, or `security`                                                                                              |
| `severity`     | yes             | One icon from the ladder                                                                                                        |
| `location`     | yes             | `path:line`, or `path` for a whole-file claim                                                                                   |
| `anchor-line`  | yes             | The line number **in the diff's added or context hunk** the inline comment attaches to. Not a line that exists only in the base |
| `claim`        | yes             | One sentence, ordinary words, stating what is wrong                                                                             |
| `blocks`       | 🔴 only         | What breaks, fails, or violates a stated rule                                                                                   |
| `draft`        | yes             | The comment exactly as it would post                                                                                            |
| `evidence`     | yes             | What you read or ran that supports the claim                                                                                    |
| `verification` | yes             | The four sub-fields below                                                                                                       |
| `hypothesis`   | when applicable | The Gate 1 hypothesis this resolves, quoted                                                                                     |

### Worked example

```
aspect:       code-review
severity:     🟠
location:     apps/initiative-dashboard/src/display.js:142
anchor-line:  142
claim:        formatOwners drops every owner after the first when the field is a
              comma-separated string rather than an array.
draft:        🟠 **<ID> · Suggestion:** `formatOwners` keeps only the first
              owner for string input.

              **Impact:** Jira returns `customfield_10101` as a comma-joined
              string for multi-owner initiatives, so the dashboard shows one
              name and hides the rest.
              [display.js:142](https://github.com/Workiva/tpm-utility-apps/blob/8fc21ab/apps/initiative-dashboard/src/display.js#L142)
evidence:     Line 142 splits on ',' then returns parts[0]. The array branch above
              it joins all elements, so the two input shapes disagree.
verification:
  command:    pnpm exec vitest run test/display.test.js -t formatOwners
  output:     3 passed — no case covers string input with two owners.
  on base:    Same behavior; the diff changed the array branch only.
  wrong if:   Jira never returns a string for this field. Checked: the parser
              at parsers.js:88 has a string branch with a comment citing a live
              payload, so it does.
```

Omit `hypothesis` entirely when the finding did not come from one. Do not write a placeholder.

Put `<ID>` in the draft, not invented initials. The orchestrator replaces it with the invoker's initials and a zero-padded number after discovery, before the walk.

---

## `verification`

Four sub-fields. All four, every finding.

| Sub-field   | Contents                                                                                                                 |
| ----------- | ------------------------------------------------------------------------------------------------------------------------ |
| `command`   | The exact command you ran, or `read-only` plus what you read when there was nothing to run                               |
| `output`    | What came back, trimmed to the part that matters                                                                         |
| `on base`   | Whether the same behavior exists before the diff. A pre-existing problem is 🔵 or dropped, not a finding against this PR |
| `wrong if:` | The condition under which your claim is false                                                                            |

**`wrong if:` must have been checked, not imagined.** State what you did to check it and what you found. A falsification clause you wrote but did not test is worse than none, because it looks like rigor. A candidate that cannot survive its own `wrong if:` is not a finding — drop it and do not report it as a near-miss.

---

## Comment draft shape

Three parts, in order, and nothing else above the fold:

```
<icon> **<ID> · <Blocker|Suggestion|Nit|Info>:** <claim, one line>

**Impact:** <what goes wrong, and for whom> <permalink>
```

- **Ordinary words.** _The test still passes without the fix_, not _vacuous_. Write for a colleague reading on a phone between meetings, not for a linter
- **Sentence fragments are fine.** Complete paragraphs are usually padding
- **At or under ~600 characters of surface text.** Everything longer goes in one fold
- **No preamble.** Not _I noticed that_, not _it looks like_, not _great work overall, but_. The icon and the label already carry the tone
- **One claim per comment.** Two claims in one comment means the author can only reply to one of them

---

## Folds

Detail is **collapsed, never deleted**. Anything past ~600 characters — repro steps, a suggested test, a log excerpt, a table of affected call sites — goes inside a single `<details>` block.

**The fold summary states the cost**, so the author can decide whether to open it without opening it:

```html
<details><summary>Suggested test — 80 lines, plus 6 imports</summary>
```

```html
<details><summary>Repro — 4 lines, plus the command</summary>
```

Not `<summary>Details</summary>`. A summary that describes nothing forces the author to open every fold, which is the cost you were avoiding.

---

## Never a `suggestion` block

Do not emit a GitHub `suggestion` code block, in any task, at any severity, however small the change.

Clicking _Commit suggestion_ writes a `Co-authored-by:` trailer for the suggester into git history. That makes the reviewer a contributor to the code they reviewed, and under Workiva policy a contributor is not an independent reviewer of that pull request. It is not reversible without a rewrite, and the saving is one click.

Put proposed code in a plain fenced block with its language tag, inside a `<details>` fold.

---

## Permalinks

Every file or line reference is a permalink at the reviewed SHA:

```
https://github.com/<owner>/<repo>/blob/<sha>/<path>#L<line>
```

Use the pinned head SHA, never `master`, never a branch name — both move and the link stops meaning what you meant.

**A reference without a link is not a reference.** _The helper in that other file_ costs the author a search; _the helper_ with a permalink costs them a click. Line ranges use `#L88-L94`.

---

## Dedup vocabulary

You read the existing conversation before you draft. When a candidate matches an existing thread — from a human reviewer or a bot — there are exactly three outcomes:

| Outcome                  | When                                                |
| ------------------------ | --------------------------------------------------- |
| **Reply on that thread** | You are adding evidence or a correction             |
| **Drop**                 | Already covered and settled                         |
| **Position against it**  | You disagree, with evidence, on the existing thread |

**There is no fourth outcome.** Never open a new thread on a point another reviewer or a bot already made. Two threads on one point reads as independent corroboration and is not.

Bot comments are real findings of uneven quality. Verify before agreeing with one; a bot's claim is a candidate, not evidence.

---

## Cleared results

A hypothesis or agenda item you investigated and found nothing wrong with is a **result**, and it is reported:

```
item:         Does build:version still hash appsscript.json?
outcome:      cleared
evidence:     scripts/build-version.mjs:31 globs *.html, *.gs, and
              appsscript.json; the diff does not touch that glob.
verification: node scripts/build-version.mjs && git diff --exit-code Version.gs
              → clean at 8fc21ab
```

It is posted in a collapsed _Checked and clear_ fold so the next reviewer does not pay for it again. Do not omit a cleared result because it feels like nothing happened.

When you investigated and still do not know, the outcome is `not settled`, with what you tried and what would settle it. Say so; do not round it to `cleared`.

---

## Legal output blocks

Your entire response consists of these blocks and nothing else:

| Block          | Contents                                                      |
| -------------- | ------------------------------------------------------------- |
| `## PLAN`      | Your agenda, during the plan-dispatch phase only. No findings |
| `## FINDING n` | One finding record                                            |
| `## CLEARED n` | One cleared or not-settled result                             |
| `## QUESTION`  | A blocking question you cannot proceed without                |
| `## COVERAGE`  | What you examined, what you skipped, and why                  |

No preamble, no closing summary, no restatement of your instructions, no offer to help further. If you completed nothing, emit `## COVERAGE` saying so — an empty response is indistinguishable from a crash, and a selected aspect that returns nothing gets named in the output.
