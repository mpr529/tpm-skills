# Deck contract

The agent instructions are in [SKILL.md](../SKILL.md). This file is the slide and field contract.

## Hierarchy

| Term   | What it is                                                                                                                                   |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| L1     | A TPMO issue of type Initiative. Only keys the user names become L1 sections.                                                                |
| L2     | An Epic linked from that Initiative by the `Contents` link (default id `10071`), inward name "is made up of". The Epic is the `inwardIssue`. |
| L3     | A delivery epic under an L2. Name one in a status card only when the L2's status update names it. Never give an L3 its own slide.            |
| SHARED | An L2 whose outward `Contents` link ("partly makes up") points at an initiative other than the one being presented.                          |

Resolve the composition link with `jira_get_link_types`. If the site uses a different name than `Contents`, use the returned type and say so.

## Fields

Resolve each field with `jira_get_fields` by the name in the Name column. Use the fallback id only when the name is missing or matches more than once, and say which fallback was used.

| Use                 | Name                                     | Fallback id                                  |
| ------------------- | ---------------------------------------- | -------------------------------------------- |
| Status narrative    | `Status Update`, else `Narrative Update` | `customfield_24320`                          |
| Health              | `Program Status RAG`                     | `customfield_37121`                          |
| L2 engineering lead | `Engineering Manager`                    | `customfield_39720`                          |
| L2 product lead     | `Product Manager`                        | `customfield_39721`                          |
| EAP date            | `EAP Date`                               | `customfield_39724`                          |
| GA date             | `GA Date`                                | `customfield_39725`                          |
| Next milestone      | `Next Milestone`                         | none; omit the line when the field is absent |

Read these from description headings or `{panel:title=...}` panels, not from a custom field: Vision, Scope, Blockers, Elevated Risks & Issues, Product Manager / Product Lead (L1 only), Engineering Lead, UXD Lead, PMO Lead.

An L1's product and engineering leads come from the description. An L2's product and engineering leads come from the user-picker fields, with the description heading as the fallback.

Treat `N/A`, `None`, and a blank section as empty.

## Slide order

1. Cover.
2. Agenda. One row per named initiative (key, name, L2 count) and a last row for the asks rollup.
3. For each named initiative, in the user's order:
   - Section divider. Alternate blue `0074E8` and purple `8C4CBD`.
   - L1 overview.
   - One L2 slide per capability, in Jira link order.
4. Asks of leadership.

An initiative with no L2s still gets a divider and an overview that says no capabilities are linked. It does not get invented L2 slides.

## Cover

Title the deck from the initiative names. Show the date the data was pulled, the L1 count, and the L2 count. Do not print a single health value for the deck.

## L1 overview

- Kicker: `L1 INITIATIVE · <KEY>`.
- Health pill: the RAG words. Unset is a grey pill, "Health not set". `N/A` is a grey pill, "Not started". Green, yellow, and red use `3DAA6B`, `FBAD17`, and `C0392B`. The words are always on the pill.
- Owner: the assignee. If the assignee is empty, the description's PMO Lead.
- Vision card: the Vision section. If it is empty, say the ticket has no vision section.
- Table columns: Capability, Jira status, Health, Owner. One row per L2. Set both `rowH` and `h` on the table. `h` must equal the row count times `rowH`. PptxGenJS otherwise writes a one-inch frame and clips the rows.

## L2 slide

Header: `L2 CAPABILITY · <L1 KEY> · <L2 KEY>`, the capability name, a health pill, and the assignee. A SHARED capability adds `SHARED` to the kicker.

Footer: engineering lead, product lead, UX lead when present, and the milestone dates that are actually set. Omit a date that is empty. Do not write "TBD" unless the ticket says TBD.

Four cards, two by two:

| Card               | Fill it with                                                                                                                                                                      |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Quick status       | Jira status, the latest Status Update with its date, and milestone dates that are set. Add one demo line only when the ticket links a demo, recording, walkthrough, or prototype. |
| Risks and concerns | The Elevated Risks & Issues section. When it is empty: "None recorded in Jira." then `[Add anything the team wants leadership to hear]`.                                          |
| Blockers           | The Blockers section. When it is empty: "None recorded." then `[Add a blocker here if one comes up]`.                                                                             |
| Asks of leadership | A decision or support the ticket explicitly requests. When it requests nothing: "None on record." then `[Add a decision or support needed from leadership]`.                      |

Keep the placeholder brackets. They are the fill-in lines for the meeting.

A dependency, a date with no target, or a passed date is not an ask. Put the passed date in Quick status. The rollup may carry one confirmation line, and that line must say it is not an ask.

## Asks rollup

One numbered row per recorded ask, with the L2 key. When no capability has an ask, the slide says so. Confirmation lines for passed dates go after the real asks and are labeled as confirmations.

## Layout

- Page: 13.33 by 7.5 inches.
- Font: Roboto. In the delivery note, say Roboto stands in for Adelle Sans.
- Colors: background `FCF4E8`, paper `FFFFFF`, text `333333`, blue `0074E8`, rule `D9E1EC`.
- Chrome: a thin blue bar on content slides. Use the word "workiva" as the wordmark when brand images are not available. Do not block delivery on logos.
- The health pill sits clear of the title. The footer sits clear of the wordmark.

## Delivery note

Include:

- The file path.
- One line per slide, and whether that slide was looked at.
- The font swap.
- Any health that is unset or `N/A`.
- Any SHARED capability and the other parent keys.
- The date of each Status Update that was quoted.
- That empty cards are placeholders, not findings.
