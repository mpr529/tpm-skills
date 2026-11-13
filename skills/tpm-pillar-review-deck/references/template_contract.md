# Template contract

The agent instructions are in [SKILL.md](../SKILL.md). This file lists what [`scripts/build_requests.js`](../scripts/build_requests.js) expects to find in the template. Change the template, this file, the script, and `test/build_requests.test.js` together.

**Template:** "Pillar Review Template (1.2.0)", Google Slides file id `1Z3m1_leBdJw4NPmSxaabJ5eFQyhdv2SDpTRqPulVNGo`. Skill 1.1.1 and earlier used `1W6Gjt9HpxmOq0QvKJh_6_HnwIWKCQ8g0Qn-J5-fTtXc` (no allocation column). Font: Inter throughout. Colors are theme colors, so a theme change recolors the whole deck.

## Slides, in order

`plan.json` `templatePages` repeats this list. The copied deck's `slides.objectId` must match it exactly before batch 1 is sent.

| #   | Page id  | Slide                                       | Ids the script writes                                  |
| --- | -------- | ------------------------------------------- | ------------------------------------------------------ |
| 1   | `s01_pg` | Title                                       | tokens only                                            |
| 2   | `s02_pg` | Agenda                                      | tokens only                                            |
| 3   | `s03_pg` | Milestones achieved since previous review   | `s03_tb`: 4 columns, header row plus 1 placeholder row |
| 4   | `s04_pg` | Action items from previous review           | `s04_tb`: 4 columns, header row plus 1 placeholder row |
| 5–7 | `kt1_pg` | Key topics 1–3 (`kt2_pg`, `kt3_pg`)         | tokens only, scoped to each page                       |
| 8   | `s10_pg` | Product review rollup                       | `s10_tb`: 5 columns, header row plus 1 placeholder row |
| 9   | `dm_pg`  | Demo candidates for All P&T Product Reveals | `dm_tb`: 5 columns, header row plus 1 placeholder row  |
| 10  | `s11_pg` | Actions & next steps from current review    | tokens only; `s11_tb` is left for the meeting          |
| 11  | `s12_pg` | Appendix divider                            | tokens only                                            |
| 12  | `s13_pg` | L1 prototype                                | duplicated once per L1 as `l1_NN_pg`, then deleted     |

## Appendix prototype (`s13_pg`)

Each copy gets ids `l1_NN_<suffix>`, where `NN` is the L1's 1-based position, for these suffixes: `eb` eyebrow, `ti` title, `ld` tagline, `ds` vision, `pp` leads, `al` allocation line, `ns` north star, `th` table header bar, `h1`, `h2`, and `h3` column headers, `bg` list background, `fc` L2 list (keys and names), `ac` allocation list, `sc` status list (health dot and status), `lg` legend, `src` source line, `ft` footer.

`fc`, `ac`, and `sc` are rewritten line by line so line N of each describes the same L2. The box holds 11 lines at 8 pt; each L2 name must stay on one line (≤ 32 characters after the key), or the allocation and status columns misalign. `al` reads `Allocation (30d)` plus `{{L1_ALLOC}}`. `h3` reads `Alloc`.

## Tokens

Deck-wide, replaced everywhere in one pass: `PILLAR_UPPER`, `PILLAR`, `REVIEW_DATE_LONG`, `REVIEW_DATE_SHORT`, `SESSION_DATE`, `PREV_REVIEW_DATE`, `JIRA_AS_OF`, `QUARTER`, `PM_LEAD`, `ENG_LEAD`, `UX_LEAD`, `TPM_LEAD`, `LEADERSHIP`, `KEY_TOPIC_LIST`, `APPENDIX_SLIDES`.

Per key topic page, always replaced with bracketed prompts for the TPM: `KT_TITLE`, `KT_HORIZON`, `KT_OWNER`, `KT_RELATED`, `KT_CONTEXT`, `KT_OPTIONS`, `KT_ASK`.

Per appendix page: `L1_KEY`, `L1_NAME`, `L1_TAGLINE`, `L1_VISION`, `L1_PM`, `L1_ENG`, `L1_UXD`, `L1_TPM`, `L1_NORTH_STAR`, `L1_ALLOC`. `L1_ALLOC` is always `—%`.

Each token is written `{{NAME}}` in the template. A replacement keeps the style of the text it replaces.

## Style map

| Use                                 | Style                                    |
| ----------------------------------- | ---------------------------------------- |
| TPMO key                            | `ACCENT1` bold                           |
| Gate GA                             | `ACCENT1` bold                           |
| Gate Customer Zero, C0, EAP, Beta   | `ACCENT4` bold                           |
| Any other gate                      | `LIGHT2` regular                         |
| Table body text                     | `DARK2`, 8 pt (8.5 pt on slides 8 and 9) |
| Data/feedback pending               | `ACCENT2` bold                           |
| Action status Done / In progress    | `ACCENT3` / `ACCENT1` bold               |
| Action status Blocked / Dropped     | `ACCENT5` / `ACCENT6` bold               |
| Health on track / at risk / delayed | `ACCENT1` / `ACCENT2` / `ACCENT5` dot    |
| Health not in delivery / done       | `ACCENT6` / `ACCENT3` dot                |

Every written run sets Inter and turns italics off, because the template's placeholder rows are italic.
