# Deck contract

The agent instructions are in [SKILL.md](../SKILL.md). This file is the slide and field contract. [`scripts/extract_jira.js`](../scripts/extract_jira.js) writes the data file in [live_data_format.md](live_data_format.md) from Jira, [`scripts/slides_requests.js`](../scripts/slides_requests.js) implements the slide rules from it as Google Slides requests, and `test/extract-jira.test.js` and `test/slides_requests.test.js` check them. Change the contract, the extractor, the builder, and the tests together.

## Hierarchy

| Term   | What it is                                                                                                                                   |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| L1     | A TPMO issue of type Initiative. Only keys the user names become L1 sections.                                                                |
| L2     | An Epic linked from that Initiative by the `Contents` link (default id `10071`), inward name "is made up of". The Epic is the `inwardIssue`. |
| L3     | A delivery epic under an L2. Name one in a status card only when the L2's status update names it. Never give an L3 its own slide.            |
| SHARED | An L2 whose outward `Contents` link ("partly makes up") points at an initiative other than the one being presented.                          |

Resolve the composition link with `jira_get_link_types` ([SKILL.md step 3](../SKILL.md#steps)). If the site uses a different name than `Contents`, use the returned type and say so.

## Fields

Resolve each field with `jira_get_fields` ([SKILL.md step 3](../SKILL.md#steps)) by the name in the Name column. Use the fallback id only when the name is missing or matches more than once, and say which fallback was used.

| Use                 | Name                                     | Fallback id                                  |
| ------------------- | ---------------------------------------- | -------------------------------------------- |
| Status narrative    | `Status Update`, else `Narrative Update` | `customfield_24320`                          |
| Health              | `Program Status`                         | `customfield_37121`                          |
| L2 engineering lead | `Engineering Manager`                    | `customfield_39720`                          |
| L2 product lead     | `Product Manager`                        | `customfield_39721`                          |
| EAP date            | `EAP Date`                               | `customfield_39724`                          |
| GA date             | `GA Date`                                | `customfield_39725`                          |
| Next milestone      | `Next Milestone`                         | none; omit the line when the field is absent |

Read these from description headings or `{panel:title=...}` panels. Titles match exactly, ignoring case. These are the go-forward template headings:

| Level | Headings read                                                                                                            |
| ----- | ------------------------------------------------------------------------------------------------------------------------ |
| L1    | `Vision`, `TPM Lead`                                                                                                     |
| L2    | `Scope`, `Elevated Risks & Issues`, `Blockers`, `Engineering Lead`, `Product Manager`, `UXD Lead`, `EAP Date`, `GA Date` |

An L1's owner comes from the assignee, else `TPM Lead`. An L2's engineering lead, product lead, EAP date, and GA date come from the Jira field named in the table above, with the description heading as the fallback when the field is empty. The UXD lead is description-only. A description `EAP Date` or `GA Date` counts only when its first line is a date (`2026-11-16`, `11/16/2026`, `Nov 15, 2026`, or `Nov 15`, which takes the year of the pull date) or a quarter (`2026-Q4` or `Q4 2026`), and is kept as written. A plain yes, no, or TBD, and a month and year with no day (`November 2026`), are not dates, so the date is left out.

Retired headings are not read as aliases. The extractor prints a warning naming each ticket that still uses one, with the heading to rename it to: `PMO Lead` (now `TPM Lead`), `UX Lead` (now `UXD Lead`), `Engineering Manager` (now `Engineering Lead`), and, on an L2, `EAP (yes/no)` or `EAP` (now `EAP Date`), `Beta` (now `Beta Date`), and `Launch` (now `Market Launch`). On an L1 it also names `Product Manager` (now `Product Lead`), `Demos` (now `Vision Demo`), `Product Brief` and `Prototypes` (move the links under `Additional Links`), and the `Launch` block (remove it). The extractor does not read those headings; the warning is so the ticket gets renamed. Put those warnings in the delivery note. A ticket that uses one has that section missing from the deck until its owner renames the heading.

Treat `N/A`, `None`, and a blank section as empty.

A Status Update date is the date in square brackets at the start of that field, such as `[10/29/2026]` or `[9/29/2026]`. Use that date on the status card. If the text has no bracketed date, omit the date. Do not use the issue's updated timestamp.

## Slide order

1. Cover.
2. Agenda. One row per named initiative (key, name, L2 count).
3. For each named initiative, in the user's order:
   - Section divider. Alternate blue `0074E8` and purple `8C4CBD`.
   - L1 overview.
   - One L2 slide per capability, in Jira link order.

There is no asks rollup slide.

An initiative with no L2s still gets a divider and an overview that says no capabilities are linked. It does not get invented L2 slides.

## Cover

Title the deck from the initiative names. Show the date the data was pulled, the L1 count, and the L2 count. Do not print a single health value for the deck.

## L1 overview

- Kicker: `L1 INITIATIVE · <KEY>`.
- Health pill: the stored words, such as `At Risk (Yellow)`. The color comes from the word in parentheses, else from a bare color word. Unset is a grey pill, "Health not set". `N/A` and `N/A (Gray)` are a grey pill, "Not started". Green, yellow, and red use `3DAA6B`, `FBAD17`, and `C0392B`; grey is `6E7781`, also used for any other value. The words are always on the pill.
- Owner: the assignee. If the assignee is empty, the description's TPM Lead.
- Vision card: the Vision section. If it is empty, say the ticket has no vision section.
- Table columns: Capability, Jira status, Health, Owner. One data row per L2. The table height is `(L2 count + 1) × rowH`, so the header row is included, and no row is shorter than its text plus Slides' fixed cell padding. The font steps down from 11 pt to 7 pt as L2s are added. When the L2 count is 0, do not add the table.

## L2 slide

Header: `L2 CAPABILITY · <L1 KEY> · <L2 KEY>`, the capability name, a health pill, and the assignee ("Unassigned" when empty). A SHARED capability adds `SHARED with <other parent keys>` to the kicker, and its row in the overview table ends in `· SHARED`.

Footer: engineering lead, product lead, UX lead when present, and the milestone dates that are actually set. Omit a date that is empty. Do not write "TBD" unless the ticket says TBD.

Four cards, two by two. The asks card is a blank line for the meeting. It is not a fifth slide.

| Card               | Fill it with                                                                                                                                                          |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Quick status       | Jira status, the latest Status Update, and the bracketed date when the text has one. Milestone dates that are set.                                                    |
| Risks and concerns | The Elevated Risks & Issues section. When it is empty: "None recorded in Jira." then `[Add anything the team wants leadership to hear]`.                              |
| Blockers           | The Blockers section. When it is empty: "None recorded." then `[Add a blocker here if one comes up]`.                                                                 |
| Asks of leadership | The placeholder only: `[Add a decision or support needed from leadership]`. Do not copy an ask out of the ticket. There is no Jira field for it, and no rollup slide. |

Keep the placeholder brackets. They are the fill-in lines for the meeting.

A passed milestone date goes in Quick status. It is not an ask.

## Layout

- Page: authored at 13.33 by 7.5 inches and scaled by 0.75 onto the 10 by 5.625 inch Slides page, so every point size on the page is 25% smaller than authored.
- Font: Roboto. In the delivery note, say Roboto stands in for Adelle Sans.
- Colors: background `FCF4E8`, paper `FFFFFF`, text `333333`, blue `0074E8`, rule `D9E1EC`.
- Chrome: a thin blue bar on content slides. The Workiva logo sits bottom right on every slide when `--assets` supplies `workiva-logo-steel.png` (light slides) and `workiva-logo-white.png` (section dividers) as public `https` URLs; Slides cannot take a local file. Without them, use the word "workiva" as the wordmark. Do not block delivery on logos.
- The health pill sits clear of the title. The footer sits clear of the logo or wordmark.
- Text that does not fit at 9 pt is cut at a whole word and ends in ` …`. The builder prints a warning naming the slide.

## Delivery note

Include:

- The Google Slides link.
- One line per slide. Say a slide was looked at only after its thumbnail was opened in this run; otherwise say it was not viewed.
- The font swap.
- That corner radii, tracking, and link colors differ slightly from the design (see [slides_flow.md](slides_flow.md#what-the-slides-version-cannot-match)).
- Any health that is unset or `N/A`.
- Each In Progress capability whose Status Update is more than 14 days old, each In Progress capability whose Status Update date could not be read, and each open capability with a passed EAP or GA date, from the builder's warnings.
- Any `retired heading` warning from the extractor, with the ticket key and the heading to rename it to.
- Any `no issue type` warning from the extractor: the L2 may be shared with another initiative that the deck does not show.
- Any SHARED capability and the other parent keys.
- The bracketed Status Update date that was quoted, or that the update had no date in the text.
- That empty cards are placeholders, not findings.
