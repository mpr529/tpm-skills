# Heads Up data model (read side)

Contents: [Tabs](#tabs) · [People](#people) · [Skip these rows](#skip-these-rows) · [Narrowing](#narrowing) · [Stored values](#stored-values) · [Statuses](#statuses) · [Links](#links)

## Tabs

The spreadsheet has these tabs. Find columns by **header name** in row 1, never by position.

| Tab            | One row per                                                             | Use it for                                                                                                                                                                  |
| -------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Risks**      | risk                                                                    | everything about a risk                                                                                                                                                     |
| **Ledgers**    | ledger: one L1 (the initiative's own risks) and one per L2 (capability) | names, assignees, which L1 an L2 is under. Columns `ledger_key`, `ledger_type` (L1 or L2), `name`, `assignee_name`, `assignee_email`, `l1_key`, `link_state`, `jira_status` |
| **Jira cache** | TPMO initiative or capability, enrolled or not                          | "is it on Heads Up?", names, assignees. Columns `key`, `type` (Initiative or Capability), `name`, `status_category`, `assignee_name`, `l1_keys`                             |
| **Sync log**   | sync run, oldest first, one new row a night                             | when Heads Up last checked Jira (the newest `started`). Rarely needed                                                                                                       |

Ignore the Commitments and Commitment links tabs if they exist; they are a beta this skill does not cover.

**Reading tip:** read Ledgers first, then the whole Risks tab by sheet name (`Risks`), not a fixed range such as `A1:AH1000`: rows past the end of a fixed range and columns added later are dropped without any signal. Check the rows you received against the tab's row count from `get_spreadsheet`; for a big tab read in blocks of 1,000 rows until you reach it, and tell the user if you could not read it all. The Sheets MCP drops blank cells at the end of a row, so a row can be shorter than the header row.

## People

There is no People tab. Show an assignee by `assignee_name` from Ledgers. Anything in `owners` that is not an email is free text; show it as written.

<!-- shared-block:heads-up-names-from-email -->

Show a person known only by an email (in `owners` or `proposed_by`) as the part before the `@`, split on `.` or `_` only, each word capitalized, a hyphen kept inside a word, and trailing digits dropped: `jordan.avery@example.com` becomes "Jordan Avery", `kaylen.williams-henry@example.com` becomes "Kaylen Williams-Henry", and `jdoe2@example.com` becomes "Jdoe". Do it silently, never show the email, and do not look the name up in any other spreadsheet just to display it.

<!-- /shared-block:heads-up-names-from-email -->

A derived name is good enough. Checked against the 923 people in the headcount directory, this rule gives exactly the directory name for 92% and the same letters for 97%; the misses are nicknames (Mike for Michael), capitals (McNab), and names whose email drops the hyphen. It differs from the Heads Up app only for a hyphen inside a name, which the app shows as a space.

## Skip these rows

- Risks where `deleted_on` is not blank (soft-deleted; they appear in no count or list in the app).
- Risks whose `tracker_key` is not the `ledger_key` of a Ledgers row whose `link_state` is not `Archived`.
- Keys starting `DEMO-` (for example `DEMO-24` and its capabilities) are made-up initiatives used for demos and testing. Leave them out of company-wide answers and say so, unless the user asks about them.

## Narrowing

- An initiative, by default: the **L1 view**, the same as the app. The L1's own risks (`tracker_key` equals the L1 key) plus its **raised** L2 risks (see [computed_rules.md](computed_rules.md#raised-to-l1-on-an-initiative)). If the user asks for all the risks in an initiative or every capability, use every risk whose `l1_key` equals its key (for example `TPMO-9001`), and say so; that can be many times more than the app's L1 view shows.
- A capability, or the L1's own list: `tracker_key` equals the capability's key (for example `TPMO-9002`), or the L1 key for L1-level risks.
- A risk: `risk_id` equals `R-0042`.
- A name instead of a key ("Customer Trust & Assurance"): match it against Ledgers `name`.

## Stored values

Cells are plain text. Checkboxes are `TRUE` or blank. Dates are `2026-10-03`; `created_on`, `last_updated`, `closed_on` and `deleted_on` are UTC timestamps.

| Column                                | Values and notes                                                                                                                                                                                                                                                                           |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `impact`                              | stored `Timeline`, `Customer`, `Cost`. In **chat**, use [chat_display.md](chat_display.md) (⏱️ / 💚 / 💸 plus the full names). When explaining terms, use **Timeline & Delivery**, **Customer Value** (short: **Value**), **Cost & Liability** (short: **Cost**) without requiring emojis. |
| `source`                              | Technical · People & Capacity · Dependency · Security & Compliance · Decisions & Alignment · Customer & Market                                                                                                                                                                             |
| `severity`                            | Minor · Moderate · Major · Critical (blank = not set)                                                                                                                                                                                                                                      |
| `likelihood`                          | Unlikely · Possible · Likely · Almost certain (blank = not set)                                                                                                                                                                                                                            |
| `status`                              | Open · Responding · Monitoring · Closed                                                                                                                                                                                                                                                    |
| `close_reason`                        | Mitigated · Avoided · Expired · Resolved · Transferred or escalated · Impact accepted (re-baselined) · No longer relevant or duplicate (only when Closed)                                                                                                                                  |
| `materialized` · `raised_to_l1`       | `TRUE` or blank                                                                                                                                                                                                                                                                            |
| `owners`                              | comma-separated; emails or free text; blank = Unassigned                                                                                                                                                                                                                                   |
| `next_step_or_outcome`                | a **Next step** while open, the **Outcome** once Closed                                                                                                                                                                                                                                    |
| `links`                               | one `display text \| url` per line                                                                                                                                                                                                                                                         |
| `description`, `next_step_or_outcome` | plain text; a line starting `- ` is a bullet, `1. ` a numbered item, `**x**` is bold                                                                                                                                                                                                       |

## Statuses

| Status         | Meaning                                                |
| -------------- | ------------------------------------------------------ |
| **Open**       | Logged; no response under way yet                      |
| **Responding** | A response is actively under way                       |
| **Monitoring** | Response done or risk accepted; watching for a trigger |
| **Closed**     | Done. A close reason and an outcome are always set     |

Any status can move to any other. **Materialized** is a flag, not a status: the risk happened, so Likelihood is Almost certain. **Raise to L1** is a flag the L2 sets so the L1 sees the risk; it does not apply to L1-level risks. Closing a risk turns both flags off.

## Links

Build a link from `APP_URL` in [heads_up_config.md](heads_up_config.md):

- a risk: `APP_URL?risk=R-0042`
- a capability: `APP_URL?l2=TPMO-9002`
- an initiative: `APP_URL?l1=TPMO-9001`
