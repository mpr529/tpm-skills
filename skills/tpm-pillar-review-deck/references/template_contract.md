# Template contract

The agent instructions are in [SKILL.md](../SKILL.md). This file lists what [`scripts/build_requests.js`](../scripts/build_requests.js) expects to find in the template. Change the template, this file, the script, and `test/build_requests.test.js` together.

**Template:** "Pillar Review Template (1.4.1)", Google Slides file id `1--eGHjAecC0rWWgycTAXSXBXQHG8C74fMQuIhAdYcwY`. On the title slide, `s01_dt` sits on the same row as `s01_eb` ("PILLAR REVIEW"), and `s01_ti` is tall enough for two lines of the 36pt title. Skill 1.4.0 and earlier used `1Z3m1_leBdJw4NPmSxaabJ5eFQyhdv2SDpTRqPulVNGo`. Skill 1.1.1 and earlier used `1W6Gjt9HpxmOq0QvKJh_6_HnwIWKCQ8g0Qn-J5-fTtXc` (no allocation column). Font: Inter throughout. Colors are theme colors, so a theme change recolors the whole deck.

## Slides, in order

`plan.json` `templatePages` repeats this list. The copied deck's `slides.objectId` must match it exactly before batch 1 is sent.

| #   | Page id  | Slide                                       | Ids the script writes                                                                                 |
| --- | -------- | ------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| 1   | `s01_pg` | Title                                       | tokens only                                                                                           |
| 2   | `s02_pg` | Agenda                                      | `s02_tb`: 4 columns, header plus 7 rows, rewritten                                                    |
| 3   | `s03_pg` | Milestones achieved since previous review   | `s03_tb`: 4 columns, header row plus 1 placeholder row; batch 1 inserts a use case column on the left |
| 4   | `s04_pg` | Action items from previous review           | `s04_tb`: 4 columns, header row plus 1 placeholder row                                                |
| 5–7 | `kt1_pg` | Key topics 1–3 (`kt2_pg`, `kt3_pg`)         | tokens only, scoped to each page                                                                      |
| 8   | `s10_pg` | Product review rollup                       | `s10_tb`: 5 columns, header row plus 1 placeholder row                                                |
| 9   | `dm_pg`  | Demo candidates for All P&T Product Reveals | `dm_tb`: 5 columns, header row plus 1 placeholder row                                                 |
| 10  | `s11_pg` | Actions & next steps from current review    | tokens only; `s11_tb` is left for the meeting                                                         |
| 11  | `s12_pg` | Appendix divider                            | tokens only                                                                                           |
| 12  | `s13_pg` | L1 prototype                                | duplicated once per L1 as `l1_NN_pg`, then deleted                                                    |

## Board roadmap check (`bd_pg`)

When `review.json` has `board`, batch 1 copies `s10_pg` before any row goes into `s10_tb`, with ids `bd_pg`, `bd_eb`, `bd_ti`, `bd_su`, `bd_tb`, `bd_nt`, and `bd_ft`, and moves `bd_pg` to slide 4 (index 3). Its title and subtitle are swapped, its note is deleted, `bd_tb`'s header row is rewritten with header columns 2 and 3 merged into one Current representation cell (the covered cell is emptied first, since a merge keeps every cell's text), and one row is added to the agenda table. Every later slide moves down one.

## Key efforts by solution (`sl_pg`)

When `review.json` has `solutions`, batch 1 makes a second copy of `s10_pg`, with ids `sl_pg`, `sl_eb`, `sl_ti`, `sl_su`, `sl_tb`, `sl_nt`, and `sl_ft`, and moves it right after the board slide (slide 5), or to slide 4 without one. Its title and subtitle are swapped, its note is deleted, and `sl_tb`'s header and column widths are rewritten. With both slides, they share one agenda row.

Both copies use one layout: Initiative/Use Case (L1), board item or Capability (L2), board says or status, Now (headed Status on the board slide), and the call (headed Action, with Next under it) or Next, at the same column widths, 1.6, 2.3, 1.1, 2.4, and 1.4 in. Key effort rows are ordered from most urgent down (delayed, at risk, on track, not started, shipped). Rows sit under the groups in `review.json` `groups`, in that order on both slides. A group's name prints on its first row only, and the `row groups` batch sets the border above each body row to 1.5 pt, or 4.5 pt where a new solution starts, in the template's border color.

## Shorter slide text

Batch 2 swaps these template strings, each on its own page, before the tokens. If the template's text changes, change `SHORT_TEXT`, `APPENDIX_NOTE`, `L1_EYEBROW_KEY`, `L1_EYEBROW`, and `KT_SWAPS` in the script to match, or the old text stays on the slide.

| Page              | Template text                                          | Becomes                         |
| ----------------- | ------------------------------------------------------ | ------------------------------- |
| `s03_pg`          | Milestones Achieved since Previous Review              | Shipped Since Last Review       |
| `s04_pg`          | Action Items from Previous Review                      | Last Review's Actions           |
| `kt1_pg`–`kt3_pg` | `  Pillar key topic`, `Time Horizon: `, `Related L2: ` | removed, `When: `, `Supports: ` |
| `s10_pg`          | Product Review Rollup                                  | Product Reviews                 |
| `bd_pg`           | Product Review Rollup (the copy's title)               | Board Roadmap Check             |
| `sl_pg`           | Product Review Rollup (the copy's title)               | Key Efforts by Solution         |
| `dm_pg`           | Demo Candidates for All P&T Product Reveals            | Demo Candidates                 |
| `s11_pg`          | Actions & Next Steps from Current Review               | Today's Actions                 |
| each table slide  | The subtitle                                           | One short line                  |
| each `l1_NN_pg`   | `  \|  {{L1_KEY}}` in the eyebrow                      | removed                         |

The agenda table is rewritten from the slide list: number, short item name, time, and slide numbers.

## Gray notes and speaker notes

Batch 1 deletes the gray note under each table (`s03_nt`, `s04_nt`, `s10_nt`, `dm_nt`, `s11_nt`, and the copies' `bd_nt` and `sl_nt`) and each appendix source line (`l1_NN_src`), after the copies are made. What they said goes in each slide's speaker notes, with every Jira key behind the slide, under a first line that reads `Reference`. Speaker notes ids are picked by Slides, so a new deck gets its notes from an update with `--only notes` once it exists (`plan.json` `followUp`).

## Update mode

`--deck` reads a deck the skill built, not the template. It needs `s02_pg`, `s03_pg`, `s04_pg`, `s10_pg`, `dm_pg`, `s11_pg`, and `s12_pg`, and one `l1_NN_pg` per L1 in order, with the L1 key in its `l1_NN_eb` eyebrow or the L1 name as its `l1_NN_ti` title. `kt1_pg`–`kt3_pg`, `bd_pg`, and `sl_pg` may be missing, and slides the TPM added are left alone. It writes the tables by cell, reading each cell's column from its `location` (a merged cell hides the cells it covers), gives a 4-column `s03_tb` its use case column first, and merges an older board header; the `_ti` and `_su` shapes on the milestones, previous actions, product review, demo, actions, board, and key efforts slides, and deletes their `_nt` notes; `s12_su`; each `l1_NN_eb`, `l1_NN_fc`, and `l1_NN_sc` (and `l1_NN_ac` only when its line count no longer matches the L2 list), and deletes each `l1_NN_src`; each slide's speaker notes from the `Reference` line down; and on each key topic slide `kt<N>_ti`, the value after `When: ` in `kt<N>_su`, the owner and the value after `Supports: ` in `kt<N>_own`, and the prompts in the three cards. The ids and strings above are what it compares against, so a template change reaches update mode too.

## Appendix prototype (`s13_pg`)

Each copy gets ids `l1_NN_<suffix>`, where `NN` is the L1's 1-based position, for these suffixes: `eb` eyebrow, `ti` title, `ld` tagline, `ds` vision, `pp` leads, `al` allocation line, `ns` north star, `th` table header bar, `h1`, `h2`, and `h3` column headers, `bg` list background, `fc` L2 list (names), `ac` allocation list, `sc` status list (health dot and status), `lg` legend, `src` source line, `ft` footer.

`fc`, `ac`, and `sc` are rewritten line by line so line N of each describes the same L2. The box holds 11 lines at 8 pt; each L2 name must stay on one line (≤ 32 characters), or the allocation and status columns misalign. `al` reads `Allocation (30d)` plus `{{L1_ALLOC}}`. `h3` reads `Alloc`.

## Tokens

Deck-wide, replaced everywhere in one pass: `PILLAR_UPPER`, `PILLAR`, `REVIEW_DATE_LONG`, `REVIEW_DATE_SHORT`, `SESSION_DATE`, `PREV_REVIEW_DATE`, `JIRA_AS_OF`, `QUARTER`, `PM_LEAD`, `ENG_LEAD`, `UX_LEAD`, `TPM_LEAD`, `LEADERSHIP`, `KEY_TOPIC_LIST`, `APPENDIX_SLIDES`.

Per key topic page, replaced with the approved `key_topics[]` text, or with bracketed prompts for the TPM where a field or the whole topic is missing: `KT_TITLE`, `KT_HORIZON`, `KT_OWNER`, `KT_RELATED`, `KT_CONTEXT`, `KT_OPTIONS`, `KT_ASK`. `KT_CONTEXT`, `KT_OPTIONS`, and `KT_ASK` sit in the `kt<N>_c0`, `_c1`, and `_c2` cards (9 pt, about 2.8 × 3.2 in).

Per appendix page: `L1_KEY`, `L1_NAME`, `L1_TAGLINE`, `L1_VISION`, `L1_PM`, `L1_ENG`, `L1_UXD`, `L1_TPM`, `L1_NORTH_STAR`, `L1_ALLOC`. `L1_ALLOC` is always `—%`.

Each token is written `{{NAME}}` in the template. A replacement keeps the style of the text it replaces.

## Style map

| Use                                 | Style                                    |
| ----------------------------------- | ---------------------------------------- |
| Gate GA                             | `ACCENT1` bold                           |
| Gate Customer Zero, C0, EAP, Beta   | `ACCENT4` bold                           |
| Any other gate                      | `LIGHT2` regular                         |
| Table body text                     | `DARK2`, 8 pt (8.5 pt on slides 8 and 9) |
| Action status Done / In progress    | `ACCENT3` / `ACCENT1` bold               |
| Action status Blocked / Dropped     | `ACCENT5` / `ACCENT6` bold               |
| Health on track / at risk / delayed | `ACCENT1` / `ACCENT2` / `ACCENT5` dot    |
| Health not in delivery / done       | `ACCENT6` / `ACCENT3` dot                |

Every written run sets Inter and turns italics off, because the template's placeholder rows are italic.
