# Authoring guide

How to write each judgment field in the authored file. The agent instructions are in [SKILL.md](../SKILL.md); the file shape is in [review_data_format.md](review_data_format.md). Every sentence must trace to a Jira field, a changelog entry, or a value in `extract.json` `signals`. If you cannot point to the source, leave it out.

## The meeting this deck serves

Initiative leads present to the pillar leads for about 30 minutes every two weeks. The deck covers, in order: a status everyone shares in under 60 seconds; what the leads will focus on in the next two weeks; deliverables and product decisions coming up; the leads' biggest concerns, the hard questions senior leaders might ask, and how pillar leads can help; and what pillar leads should know even if they take no action. Jira can answer the first three. Only the leads can answer the rest, so the deck pre-fills drafts and leaves their answers as placeholders.

## Names

Show every person as `First Last` on every slide and in every authored field (subtitle, bullets, themes, drafts, `next` rows). Never print a Jira handle such as `first.last` or a `[~first.last]` mention. The extractor already converts mentions in `initiative.leads`; if a handle still appears in any text you write, convert it.

## Roles

Put a colon between a role and the name, `Role: First Last`, in every authored field. The subtitle reads `TPM: Ashley Guttormson · Product: Pete Marzullo · Eng: Amit Sethi · UX: Michael Vessella`. The builder adds the colon in the People column (`PM: Name`).

## status_bullets

Three bullets in the order Slipped, Landing, Watch. `text` is one sentence, or a list of up to three short lines when there are several items; the slide shows each line on its own. Put one fact on each line. When the L1 status update names the reason for its health (for example CAPACITY) and the leads' plan for it, Slipped states the reason and the plan in the leads' words.

- **Slipped:** group `signals.moves` where `to` is later than `from` (for example "four GA dates moved from 12/31 to 1/31/27"). Name the capabilities. If nothing slipped, say so.
- **Landing:** what shipped or advanced: a Milestone Delivered row in a status update, a date pulled in, a blocker cleared.
- **Watch:** one thing the numbers say that the health rating does not, such as a measure against its target or a rollback.

## moves

One row per distinct change since `baseline_date`, up to three: date moves from `signals.moves` (merge capabilities with the same change into one row), a delivery named in a status update dated after the baseline (direction Milestone Delivered), and at most one Watch or Scope Changed row. `when` is month/day of the change. Do not leave `moves` empty while `signals.moves` lists changes; the builder refuses it.

## why (Critical and At Risk only)

Write one `why` per Critical or At Risk capability and none for the rest. `text` is one or two sentences, 45 words at most, using the status update, blockers and risks. Quote dates and names as Jira has them. Pick one to three tags:

| Tag        | Use when Jira says                                                                      |
| ---------- | --------------------------------------------------------------------------------------- |
| CAPACITY   | Engineering availability, staffing, or competing work is the cause.                     |
| DATE SLIP  | The GA or EAP date moved (see the capability's `moves`) or a committed date has passed. |
| DEPENDENCY | The work waits on another epic, team or review.                                         |
| DECISION   | A product, scope or ownership decision is not made, or no owner is named.               |
| EXTERNAL   | A customer or partner action is the blocker.                                            |
| SCOPE      | Requirements are open or the target is unconfirmed.                                     |

## themes (1 to 5)

### Names before numbers

Readers recognize a name faster than a ticket number, and they still need the key to look it up in Jira. Never write a bare key in `evidence` or `question`. Write `{TPMO-123}` and the builder prints `Name (TPMO-123)` on the first mention in that text and `Name` after that. The builder also turns every key on a slide into a link to its issue, so the keys stay plain text and never become URLs. The same token works in `title`, `status_bullets`, `lead_drafts` and `why` text. `refs` is a list of keys, `["TPMO-1327", "TPMO-1328"]`; the slide shows each as `Name · 1327`, up to three lines. The name is `short_names[KEY]`, else the capability's Jira name when it is 46 characters or fewer. For a ticket that is not an L2, such as an L3, add its summary to `short_names`. A token with no name, or a bare key in theme `evidence` or `question`, fails validation. Keep each text under about 200 characters, since the names add length.

A theme is something the line items do not show on their own. Draw each from `signals` or the L1 description. Write `evidence` as what Jira shows, with counts from the data. When the L1 or a capability status update states a plan for the risk, put that plan in `mitigation`. Otherwise write `question`: one specific question with the person or group who would answer it. A theme may carry both. Raise a theme only when the evidence shows a problem, not when a count is merely high.

| Source                                         | Theme to consider                                                                                                                                                                                                                                                                                                                          |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `signals.role_load`, `signals.em_load`         | One engineering lead or UX person owns three or more open capabilities and at least one of them is At Risk or has a stale update. An engineering manager count alone is not a theme: every capability a team owns rolls up to its manager, so the count reflects the org chart, not load. Name the person, the count and the capabilities. |
| `signals.quarter_clusters`                     | Many capabilities with an EAP or GA in one quarter. State `capabilities` out of all capabilities and how many are `not_started`.                                                                                                                                                                                                           |
| `signals.green_with_written_risk`              | On Track capabilities whose Elevated Risks section holds a real risk.                                                                                                                                                                                                                                                                      |
| Parent and child capabilities                  | An At Risk capability that On Track capabilities depend on (from status updates or blockers).                                                                                                                                                                                                                                              |
| `signals.passed_dates`, `provisional_language` | Green capabilities whose EAP has passed, or whose dates are provisional while a customer or partner needs them.                                                                                                                                                                                                                            |
| `signals.stale_updates`                        | In-progress capabilities with no Status Update in 14 days.                                                                                                                                                                                                                                                                                 |
| L1 `risks`                                     | A recorded rising concern on the initiative itself. Say the L1 does not date it.                                                                                                                                                                                                                                                           |
| Status updates                                 | A measure against its target (for example a load time against a goal) rated On Track.                                                                                                                                                                                                                                                      |

## lead_drafts

Up to four lines of 70 characters or fewer for each of concerns, questions, help and fyi, taken from the same evidence. `help` lines name the person or group, the deliverable (a date, an owner, a decision), and by when; there is no separate decisions row. For an On Hold capability, draft "Should <name> be prioritized, and when?", not "name an owner". Do not draft an ask for a decision that the status update says is already being made another way (for example by user testing). Use counts and percentages from Jira where they exist. Collect them from `next` rows of type Decision, capabilities whose `why` has a DECISION tag, and status-update next steps that ask a named person or product to decide or confirm. They show on the slide as "Draft from Jira · confirm or delete". The leads' own answers stay as placeholders; never fill them.

## Drafted text is italic

The generator sets every drafted field in italics and says so in the footer, so write only what traces to Jira in those fields. Do not add your own emphasis or bracketed text; brackets are reserved for the leads' placeholders.

## status_notes

One sentence of at most 130 characters for every On Track capability that is not Done, drawn from its latest status update: what is landing, what is next. Keep the facts; no new claims. Add notes for other open rows when a status update exists.

## groups

Group the everything-else rows when the initiative mixes kinds of work, for example capabilities the initiative's own teams own and capabilities other pillars own that only contribute. Give each group a short label that says whose work it is, such as "Unify v2: FEF owns" or "TS migration: contributing, health owned by their pillars". Base groups on Jira facts: the project of the L2's delivery epics, a label, or the TPM and EM in `roles`. Capabilities left out of every group show under "Other". Leave `groups` out when the work is all one kind.

## One source per sentence

Each drafted sentence restates one Jira source: one status update, one description section, or one signal. Do not join facts from two issues into a new claim. For example, if the L1 says one product is the pilot and an L2 says its proof of concept runs on another product, do not write "the proof of concept runs on the pilot product". Quote or closely paraphrase each source on its own.

## next (up to 6 rows)

Rows for the next two weeks, from status updates ("Next steps", "Path to Green", named dates inside 14 days) and from carried rows. Types: Decision, Check-in, Customer (a customer call or customer-side result), Delivery. `when` is the date, "This week", "Early Nov", or "No date"; `who` is a person the update names, else the capability's engineering lead from `roles` when the row is about one capability, else "–". Name a vendor as "Vendor + First Last". Sort by date, undated last. For each prior row that is Not done, add it with `carried` set to its previous `carried` plus one.

## coming (up to three months)

One column per month from the generation date. List EAP, Beta, Customer Zero and GA dates from the capabilities in that month, plus dated milestones in status updates. Tag `RISK` when the capability is Critical or At Risk. Tag `DEMO` only when a status update names a demo, showcase or readout for that milestone; do not infer it from an EAP date. Group same-day GAs into one item with all keys in `key`.

## prior (only when a previous deck was found)

`prior.date` is the previous deck's date. `rows` has one entry per focus row from `prior_review.py`, with the same type and focus text (without the carried marker). Set the outcome from evidence after `prior.date`:

| Outcome   | Set it when                                                                                  |
| --------- | -------------------------------------------------------------------------------------------- |
| Done      | A status transition, milestone date, or a dated status update says the item happened.        |
| Partial   | The update shows progress short of the stated outcome.                                       |
| Not done  | The capability has no status update, date change or transition after `prior.date`.           |
| [Confirm] | Jira cannot show it: decisions, check-ins, customer calls, and rows that name no capability. |
| Dropped   | Never set it. Only the leads drop an item.                                                   |

`happened` starts with "Jira:" and cites the evidence (what changed, on which date), or says "No Jira evidence. Leads to confirm". Rows the extractor cannot match to a capability get `[Confirm]`.
