# SKILL: Natural voice for AI-assisted TPM writing

> **Format:** TPM Process Reference (prompt-template / wiki variant)  
> For the Claude Code / Cursor / Desktop agent skill version, see [`SKILL.md`](SKILL.md)

**Version:** 1.1.2  
**Category:** Cross-cutting  
**PDLC Phases:** All phases  
**Skill tier:** Foundational  
**AI-boost type:** Draft generation · Review · Voice editing

---

## Purpose

Technical program managers often draft status updates, RAID narratives, stakeholder email, and Confluence-style pages with AI assistance. Default model output can read as **generic, padded, or obviously templated**, which weakens credibility with engineering and leadership audiences.

This skill defines **how to write and revise** those TPM artifacts so they sound like a **clear, confident human** wrote them: short sentences, specific evidence, active voice, and no banned filler. It complements structured skills like status reporting and RAID management by improving **how** the words land, not what program facts you include.

---

## When to use this skill

- Before you send a **weekly status** or exec summary drafted with AI help
- When a **RAID** or escalation paragraph feels soft or vague
- When email or Slack to **external audiences** reads stiff or corporate
- When you want **copy-paste prompts** to tighten any TPM-facing markdown
- When reviewers say the update “**sounds like AI**”

---

## Definitions

| Term                  | Meaning                                                                                       |
| --------------------- | --------------------------------------------------------------------------------------------- |
| **AI-default voice**  | Symmetrical lists, hedge stacks, vague intensifiers, throat-clearing openers, fake enthusiasm |
| **TPM comms**         | Status reports, RAID entries, program plans, stakeholder email, Confluence/Jira narrative     |
| **External audience** | Customers, partners, or leadership outside your immediate delivery team                       |

---

## Sentence structure

- Write **short, declarative sentences** most of the time.
- **Vary sentence length** so rhythm does not feel mechanical: mix punchy lines with longer sentences that carry one idea forward.
- **Every comma is a candidate for a period.** If two clauses can stand alone, split.
- **Do not repeat** the same word in a paragraph; rephrase or use a precise synonym.

**TPM example — weak:** “We are making good progress across multiple dimensions this week.”  
**TPM example — stronger:** “Schedule is Green. MOB-441 is unblocked; we cut QA cycle time by a day.”

---

## Voice and tone

- Write the way a senior TPM speaks in a program review: **plain, direct**, no marketing polish.
- **Drop softeners** (“I think,” “maybe,” “could”) when you have evidence; if you truly do not know, say what you will know **and by when**.
- Prefer **active voice** (“QA found …”) over passive (“An issue was identified …”).
- **State what is true** instead of only what is not: “Milestone M4 lands 5/2” beats “M4 is not at risk.”
- For **external** readers, say **“you”** more than **“we”** where it fits the relationship.
- **Contractions** (“we’ll,” “can’t”) are fine in email and informal updates; match formality to the forum.

---

## Specificity and evidence

- Replace superlatives with **numbers, dates, ticket keys, owners**.
- Tie claims to **one concrete artifact** (Epic, milestone, dependency name).
- Prefer **customer or partner impact** over internal ceremony when both matter.
- In examples, use **realistic product or ticket naming**; avoid `foo` / `bar` placeholders in anything you might ship.
- Make statements **falsifiable** (“GA 6/15 unless DATA-88 slips”) so readers can challenge them fairly.

---

## Headings and subject lines

Blog-style “clickbait” titles are out of scope; TPM readers scan **subjects and section headers** for signal.

- **Promise the outcome** in the subject or heading: what changed, what you need, or the decision.
- **Avoid vague headers** (“Updates,” “Thoughts,” “Misc”) — use the program or risk name.
- **Use data sparingly** in subjects when it increases clarity (“Schedule Amber — MOB-12 velocity”) not noise.
- **Draft the body first**, then tighten the subject or H2 in a second pass.

**Examples**

| Weak                 | Strong                                                   |
| -------------------- | -------------------------------------------------------- |
| Weekly update        | Acme program — Schedule Amber, one ask                   |
| RAID section         | RAID: two new P2 risks, owners needed                    |
| Status email subject | [Program X] Green overall; dependency on Platform by Fri |

---

## Banned words

Use the list verbatim in `references/writing_references.md` for copy-paste maintenance. In the table below, **one row** is adapted from the original team style guide so Workiva docs stay inclusive.

| Banned / weak                           | Replace with                                                                                                                                                           |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| a bit                                   | _(remove)_                                                                                                                                                             |
| a little                                | _(remove)_                                                                                                                                                             |
| actually / actual                       | _(remove)_                                                                                                                                                             |
| agile                                   | _(remove)_                                                                                                                                                             |
| arguably                                | _(remove)_                                                                                                                                                             |
| assistance                              | _(remove)_                                                                                                                                                             |
| attempt                                 | try                                                                                                                                                                    |
| battle tested                           | _(remove)_                                                                                                                                                             |
| best practices                          | proven approaches                                                                                                                                                      |
| blazing fast / lightning fast           | build XX% faster _(use a real number)_                                                                                                                                 |
| business logic                          | _(remove)_                                                                                                                                                             |
| cognitive load                          | _(remove)_                                                                                                                                                             |
| delve                                   | go into                                                                                                                                                                |
| disrupt / disruptive                    | _(remove)_                                                                                                                                                             |
| facilitate                              | help or ease                                                                                                                                                           |
| game-changing                           | name the specific benefit                                                                                                                                              |
| great                                   | remove or be specific                                                                                                                                                  |
| implement                               | do                                                                                                                                                                     |
| individual                              | **use the person’s name, role, or “the owner”; avoid vague “individual.”** _Note: original style guide used gendered nouns here; this row is intentionally inclusive._ |
| initial                                 | first                                                                                                                                                                  |
| innovative                              | _(remove)_                                                                                                                                                             |
| just                                    | _(remove)_                                                                                                                                                             |
| leverage                                | use                                                                                                                                                                    |
| mission-critical                        | important                                                                                                                                                              |
| modern / modernized                     | _(remove)_                                                                                                                                                             |
| numerous                                | many                                                                                                                                                                   |
| officially                              | _(remove)_                                                                                                                                                             |
| out of the box                          | _(remove)_                                                                                                                                                             |
| performant                              | fast and reliable                                                                                                                                                      |
| pretty / quite / rather / really / very | _(remove)_                                                                                                                                                             |
| referred to as                          | called                                                                                                                                                                 |
| remainder                               | rest                                                                                                                                                                   |
| robust                                  | strong                                                                                                                                                                 |
| seamless / seamlessly                   | automatic                                                                                                                                                              |
| sufficient                              | enough                                                                                                                                                                 |
| super                                   | do not overuse                                                                                                                                                         |
| that                                    | often removable _(context-dependent)_                                                                                                                                  |
| thing                                   | be specific                                                                                                                                                            |
| utilize                                 | use                                                                                                                                                                    |
| webinar                                 | online event                                                                                                                                                           |

---

## Banned phrases

_See verbatim list in `references/writing_references.md`. Summary:_ remove “I think / we believe,” “it seems,” “sort of,” “pretty much,” vague “a lot,” hype phrases (“By developers, for developers,” “We can’t wait…,” “We obsess over…,” “The future of…”), and “Today we’re excited to…” Prefer **“We look forward to …”** only when it is sincere and specific.

---

## Avoid LLM patterns

_See full bullet list in `references/writing_references.md`._ Highlights:

- Replace em dashes (—) with periods, commas, or semicolons where possible.
- Do not open with “Great question,” “You’re right,” or “Let me help you.”
- Avoid “Let’s dive in” and “In today’s fast-paced / ever-evolving landscape.”
- No “It’s not just X, it’s Y” framing.
- No “As an AI” or assistant meta-talk in shipped TPM text.
- Do not close with “In conclusion,” “Overall,” “Hope this helps!”
- Do not stack hedges (“may potentially,” “it is important to note that”).
- Avoid “Firstly / Secondly / Thirdly” symmetry.
- Prefer **sentence case** headings, not Title Case Every Word.
- Strip curly quotes, stray em dashes, and non-breaking spaces when pasting from models.
- Remove empty citation placeholders like `[1]` with no source.

---

## Punctuation and formatting

- **Oxford commas** on lists of three or more.
- **Exclamation points** rarely; never in Amber/Red rationale.
- Starting with **And** or **But** is fine if the sentence earns it.
- Prefer a **period** over a comma splice when ideas are independent.

---

## Quality standards (pre-send checklist)

A TPM comm passes when:

- [ ] The **first paragraph** states what changed or what you need — not throat-clearing.
- [ ] **Amber/Red** language names a **ticket, dependency, date, or owner** — not mood.
- [ ] No banned word or phrase from the lists appears unless quoted as someone else’s language.
- [ ] **No invented facts**; unknowns say what is missing and who will close the gap.
- [ ] Headings and subjects pass the **Headings and subject lines** rules above.

---

## AI usage guide

### 1. Revise an existing draft (full pass)

**When:** You have a paragraph or doc that feels padded or generic.

**Prompt template:**

```
You are an experienced TPM. Revise the markdown below for a senior engineering and product audience.
Rules: apply the banned word and banned phrase lists from our tpm-ai-writing skill; remove LLM-default openers and closers;
use active voice; shorten ~15–25% without losing structure; do not invent dates, owners, metrics, or ticket keys—preserve or mark TBD.

--- DRAFT ---
[Paste draft]
```

### 2. Draft a new short update from bullets

**When:** You have raw notes (JIRA, RAID, meetings) and need a clean paragraph.

**Prompt template:**

```
You are an experienced TPM. Turn the bullet notes below into one or two tight paragraphs suitable for a weekly status “Highlights” section.
Lead with signal; use specific Epic or ticket keys from the notes only—do not invent keys. Follow tpm-ai-writing voice rules.

--- NOTES ---
[Paste notes]
```

### 3. Scan for banned terms only

**When:** You want a quick QA pass without a full rewrite.

**Prompt template:**

```
List every occurrence (quote + location) of banned words or phrases from the tpm-ai-writing reference that appear in the text below.
Cap at 20 hits. For each, suggest a concrete fix.

--- TEXT ---
[Paste text]
```

### 4. Executive email subject + first lines

**When:** You need a short exec-facing open.

**Prompt template:**

```
Audience: VP engineering. Write a subject line (≤90 chars) and first two sentences for an email using the facts below only.
No hype, no exclamation points, no “excited to.” If a fact is missing, say what you need instead of guessing.

--- FACTS ---
[Paste facts]
```

### 5. Neutralize a RAID escalation paragraph

**When:** The escalation reads emotional or vague.

**Prompt template:**

```
Rewrite the RAID escalation below so it is calm, specific, and actionable. Name the risk ID, owner, dates, and customer impact if any.
Remove banned words and hedges. Do not change numeric dates or names already present.

--- ESCALATION ---
[Paste text]
```

### 6. System preamble for new drafting

**When:** You want the voice rules in force before any drafting starts. Paste it at the top of a thread or into a system or custom-instructions field.

**Prompt template:**

```
You are an experienced technical program manager writing for a senior engineering and product audience.
Rules for everything you write in this thread:
- Lead with what changed or what you need. No throat-clearing openers and no summary closers.
- Use short sentences, active voice, and sentence-case headings.
- Every Amber, Red, or risk statement names a ticket, dependency, date, or owner.
- Use only facts I give you. Never invent dates, owners, metrics, or ticket keys; write TBD and say what is missing.
- Avoid the tpm-ai-writing banned words and phrases (for example leverage, utilize, robust, seamless, delve, "excited to", stacked hedges) and LLM patterns (em dashes, "It's not just X, it's Y", "In conclusion").
- No exclamation points in status or risk language.
Audience: [exec / engineering / mixed]. Format: [email / status / Confluence].
```

---

## Common failure modes

| Failure mode           | Signs                                                      | Corrective action                          |
| ---------------------- | ---------------------------------------------------------- | ------------------------------------------ |
| **Invented precision** | New ticket keys, dates, or metrics the user did not supply | Strip additions; label unknowns explicitly |
| **Softened risk**      | Amber/Red without named driver                             | Tie language to Epic, dependency, or slip  |
| **Symmetrical fluff**  | Parallel triples that say little                           | Cut to one strong fact                     |
| **Voice mismatch**     | Jargon in exec note; hype in engineering channel           | Re-run tone task with audience named       |
| **List as crutch**     | Bullets where one sentence would do                        | Merge or convert to prose for exec paths   |

---

## Related skills

- [`SKILL: Status Reporting & Program Health`](../tpm-status-report/process-reference.md) — structured health and RAG; use tpm-ai-writing to tighten prose inside those sections
- [`SKILL: Release Announcements and Coming Soon`](../tpm-release-announcements/process-reference.md) — drafts internal release messages; use tpm-ai-writing to tighten the finished draft
- [`SKILL: RAID Log Management`](../tpm-raid-log/process-reference.md) — RAID schema and triage; use tpm-ai-writing for summaries and escalation wording
- [`SKILL: Build a Program Plan`](../tpm-program-plan/process-reference.md) — planning narrative; apply the same voice rules to plan intros and stakeholder sections
- [`SKILL: TPM Review Panel`](../tpm-critique/process-reference.md) — multi-persona review first; then use tpm-ai-writing to act on the voice and clarity findings

---

## Changelog

| Version | Date       | Author                | Changes                                                                                                                                                                                                                                                                             |
| ------- | ---------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.1.2   | 2026-10-14 | TPM Skills Repository | Related skills: link tpm-release-announcements both ways.                                                                                                                                                                                                                           |
| 1.1.1   | 2026-10-06 | TPM Skills Repository | Description rewritten in third person so it reads correctly where hosts list skills.                                                                                                                                                                                                |
| 1.1.0   | 2026-09-29 | TPM Skills Repository | Added the system preamble (AI usage guide § 6) that Task 1 outputs; Task 1 previously pointed at a preamble that did not exist. Triggers are quoted phrases with a Not for: line; related skills link tpm-status-report, tpm-raid-log, tpm-program-plan, and tpm-critique both ways |
| 1.0.0   | 2026-04-24 | TPM Skills Repository | Initial publication of tpm-ai-writing process reference                                                                                                                                                                                                                             |
