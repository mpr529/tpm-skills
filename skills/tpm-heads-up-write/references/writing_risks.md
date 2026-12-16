# Writing a risk well

Contents: [What a risk is](#what-a-risk-is) · [Impact](#impact) · [Source](#source) · [Classification rules](#classification-rules) · [Severity and likelihood](#severity-and-likelihood) · [Translating other scales](#translating-other-scales) · [Next step](#next-step) · [Owners: looking people up](#owners-looking-people-up)

## What a risk is

A **risk** might happen and would hurt an objective. Vague worries ("Resourcing") and tasks are not risks. If it is already happening, it is a risk with `materialized` `TRUE`, not a separate issue.

The **description** starts with the risk statement: **"Because of [cause], [event] may occur, which would [effect]."** Detail goes after it. The "which would" clause decides the Impact.

One risk per draft. Do not split one risk into several, and do not merge several into one.

## Impact

What is threatened; pick one.

- `Timeline`: will we miss a **committed date**? Name the milestone. "Technically hard" alone is not a Timeline risk.
- `Customer`: will customers **not choose or not use** what we ship? Includes usability and adoption.
- `Cost`: will it **cost the company** money, or create legal, contractual or reputational exposure, even if it ships on time and customers like it?

## Source

What is causing it; pick one.

- `Technical`: the tech is hard or unknown.
- `People & Capacity`: we do not have the people or skills.
- `Dependency`: we need someone else to deliver.
- `Security & Compliance`: a review or rule could block or change us.
- `Decisions & Alignment`: something is not decided or agreed.
- `Customer & Market`: customers or the market may not cooperate.

## Classification rules

- The effect determines the Impact.
- Scope cutting is a response, not an Impact.
- Timeline means a committed date.
- If it could go either way, pick what gives first if nobody acts.
- If we need _them_ to deliver, it is `Dependency`, not `People & Capacity`.
- "Sales isn't ready" ending in "customers won't adopt" is `Customer`; ending in "we'll miss the ARR target" it is `Cost`.

## Severity and likelihood

Both are optional. Set them from what the source gives, translated as in [Translating other scales](#translating-other-scales) and confirmed by the user; otherwise leave them blank for the person to rate.

<!-- shared-block:heads-up-severity-table -->

| Severity | Timeline & Delivery | Customer Value | Cost & Liability |
| --- | --- | --- | --- |
| Minor | Milestone slips under 2 weeks, absorbable | Small friction; workaround exists | Negligible cost or exposure |
| Moderate | Slips 2 to 6 weeks; no downstream commitment missed | A secondary capability is degraded or delayed | Noticeable cost or effort; contained |
| Major | Slips over 6 weeks, or a downstream commitment is missed | A core capability fails to deliver value or adoption | Material cost, contractual or reputational exposure |
| Critical | L1 milestone slips over 1 quarter, or an external commitment is missed | The L2's core value proposition fails | Legal or compliance breach, major revenue loss, or exec-level reputational harm |

<!-- /shared-block:heads-up-severity-table -->

**Likelihood:** Unlikely (under 20%) · Possible (20 to 50%) · Likely (50 to 80%) · Almost certain (over 80%).

## Translating other scales

Do not assume any structure for a source. It may use High/Medium/Low, P1 to P3, a numeric score, colors, free text, or nothing.

1. **Explain once** per conversation: priority is calculated from severity and likelihood and cannot be edited directly. Materialized locks likelihood at Almost certain. For example, Major × Possible gives Medium.
2. **Detect** what the source gives that is severity-like (how bad) and likelihood-like (how probable). A single "priority" or "score" column is usually severity-like; say so if you read it otherwise.
3. **Propose a mapping** onto the app's scales: severity with the table above (it depends on the risk's Impact), likelihood with the percentages above. For a plain three-level source, start from High → Major, Medium → Moderate, Low → Minor, and a top level such as "Critical" or "Highest" → Critical. That is a starting point only: check each item against the severity table row for its Impact, and where its description clearly fits another level (a "High" Timeline risk that slips a few days, with no downstream commitment, is Minor), propose that level and flag it in the mapping table. For a numeric score, split its range into the four levels and show the cut points. Always show the mapping for confirmation; never apply it silently.
4. **Show the mapping and the resulting priority** in the plan, before writing, as a small table:

| In the source | Severity | Likelihood | Priority |
| --- | --- | --- | --- |
| High | Major | Possible (user default) | 🟠 Medium |
| Low | Minor | Possible (user default) | 🟡 Low |

5. **Allow user defaults** ("treat everything as Possible"). Apply the default only to items the source does not rate. `reason` is not copied to the risk, so also end the description with one sentence saying so ("Likelihood set to Possible by default on import; not rated in the source."), which a person can delete once they rate it.
6. **If the source gives nothing,** say that unrated risks show an update flag after 7 days. Offer a provisional rating the user can adjust, or leaving them blank, and do what the user picks. A provisional rating gets the same closing sentence as a default.

Keep `reason` within its 300 characters: the source and who raised it first, shortened if needed (for example "Wed sync notes, platform lead"); the description carries the rest.

## Next step

While the risk is open, an action with an owner and a date if the source gives them ("Watch: …", "Accepted by … because …", "Escalated to …"). Once closed it is the **Outcome**.

## Owners: looking people up

Only when the source names an owner and you do not have their email, and **once per conversation**: the directory is the `P&T Headcount` tab of `PEOPLE_SPREADSHEET_ID` (about 900 people). Read it read-only, and only the two columns you need: find the email and name columns by header name in row 1 (`A1:Z1`), then read each as a whole column. Match the name. If there is exactly one match, write the email. If there is none or several, write the name as free text and say so in your reply. Do not read any other column, and do not show the matched emails in chat.
