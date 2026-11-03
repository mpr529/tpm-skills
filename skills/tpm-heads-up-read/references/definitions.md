# Definitions

Use these to explain Heads Up terms to the user. Contents: [Risk](#risk) · [Impact](#impact) · [Source](#source) · [Classification rules](#classification-rules) · [Severity](#severity) · [Likelihood](#likelihood)

## Risk

A **risk** might happen and would hurt an objective. If it is already happening it is a risk with Materialized checked, not a separate issue. Vague worries ("Resourcing") and tasks are not risks.

**Risk statement:** "Because of [cause], [event] may occur, which would [effect]." The "which would" clause decides the Impact.

## Impact

What is threatened; one per risk.

| Impact                             | Ask                                                                                                                                        |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| **Timeline & Delivery** (Timeline) | Will we miss a **committed date**? A milestone must be named. "Technically hard" alone is not a Timeline risk                              |
| **Customer Value** (Value)         | Will customers **not choose or not use** what we ship? Includes usability and adoption                                                     |
| **Cost & Liability** (Cost)        | Will it **cost the company** money, or create legal, contractual or reputational exposure, even if it ships on time and customers like it? |

## Source

What is causing it; one per risk.

- **Technical**: the tech is hard or unknown.
- **People & Capacity**: we do not have the people or skills.
- **Dependency**: we need someone else to deliver.
- **Security & Compliance**: a review or rule could block or change us.
- **Decisions & Alignment**: something is not decided or agreed.
- **Customer & Market**: customers or the market may not cooperate.

## Classification rules

- The effect determines the Impact.
- Scope cutting is a response, not an Impact.
- Timeline means a committed date.
- If it could go either way, pick what gives first if nobody acts.
- If we need _them_ to deliver it, it is Dependency, not People & Capacity.
- If "sales isn't ready" ends in "customers won't adopt" it is Value; if it ends in "we'll miss the ARR target" it is Cost.

## Severity

How bad if it happens, by Impact.

| Severity | Timeline & Delivery                                                    | Customer Value                                       | Cost & Liability                                                                |
| -------- | ---------------------------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------- |
| Minor    | Milestone slips under 2 weeks, absorbable                              | Small friction; workaround exists                    | Negligible cost or exposure                                                     |
| Moderate | Slips 2 to 6 weeks; no downstream commitment missed                    | A secondary capability is degraded or delayed        | Noticeable cost or effort; contained                                            |
| Major    | Slips over 6 weeks, or a downstream commitment is missed               | A core capability fails to deliver value or adoption | Material cost, contractual or reputational exposure                             |
| Critical | L1 milestone slips over 1 quarter, or an external commitment is missed | The L2's core value proposition fails                | Legal or compliance breach, major revenue loss, or exec-level reputational harm |

## Likelihood

Unlikely (under 20%) · Possible (20 to 50%) · Likely (50 to 80%) · Almost certain (over 80%).
