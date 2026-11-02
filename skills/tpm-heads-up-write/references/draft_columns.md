# Draft columns and values

Contents: [Headers](#headers) · [draft_id](#draft_id) · [The 19 columns](#the-19-columns) · [Allowed values](#allowed-values) · [Closing and flags](#closing-and-flags)

Every cell is **text**. Write blank cells as empty strings and keep all 19 values in order. The inbox's columns are formatted as plain text, which keeps dates (`2026-11-02`), `TRUE`/`FALSE`, numbers, and lines starting `- ` or `1. ` as text. One thing still gets through: a cell that **starts with `=` or `+`** is read as a formula (checked 2026-11-02), so never start a cell with either.

## Headers

`Drafts!A1:S1` must be exactly these, in this order:

`draft_id · target · title · description · impact · source · severity · likelihood · owners · next_step_or_outcome · status · close_reason · materialized · raised_to_l1 · links · proposed_by · proposed_at · reason · withdrawn`

Columns T to W (`feedback`, `resolved_on`, `resolved_by`, `result`) belong to Heads Up and are protected. Never write them.

## draft_id

Format **`D-YYYYMMDD-xxxx`**: the date, then 4 random lowercase letters or digits, for example `D-20261030-k7q2`. It must be unique on the list: check column A of the `Drafts!A:W` read you already did for pending drafts (do not read it again), and if your ID is already there, pick other 4 characters. Never reuse an ID, even from a draft that was rejected.

## The 19 columns

| Column                                                                                                                                | New risk                                                             | Change to an existing risk       |
| ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | -------------------------------- |
| `draft_id`                                                                                                                            | required                                                             | required                         |
| `target`                                                                                                                              | the **ledger key** (`TPMO-9002`)                                     | the **Risk ID** (`R-0042`)       |
| `title` · `description` · `impact` · `source`                                                                                         | **all four required**                                                | blank unless you are changing it |
| `severity` · `likelihood` · `owners` · `next_step_or_outcome` · `status` · `close_reason` · `materialized` · `raised_to_l1` · `links` | optional                                                             | fill only what you are changing  |
| `proposed_by`                                                                                                                         | required: the work email of the person you work for                  | required                         |
| `proposed_at`                                                                                                                         | required: **today** as `YYYY-MM-DD` in the America/Chicago time zone | same                             |
| `reason`                                                                                                                              | where this came from, at most 300 characters ("Wed sync notes")      | same                             |
| `withdrawn`                                                                                                                           | blank                                                                | blank                            |

**Blank means "no change".** A value you write **replaces the whole field**. To change `next_step_or_outcome`, `owners`, `links` or `description`, read the risk's current value first and write the full new value (for example the existing next step plus the new line, or the existing links plus the new one). A draft cannot clear a field; leave that for the person.

**Every change needs at least one field filled.** A change that changes nothing is a problem.

## Allowed values

Capitals and extra spaces do not matter for choice values (`major` is read as Major). Anything else that is not on the list is a problem.

| Column                                 | Write exactly                                                                                                                                                                                                                                                             |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `impact`                               | `Timeline`, `Customer` or `Cost` (the stored values, **not** "Timeline & Delivery")                                                                                                                                                                                       |
| `source`                               | `Technical` · `People & Capacity` · `Dependency` · `Security & Compliance` · `Decisions & Alignment` · `Customer & Market`                                                                                                                                                |
| `severity`                             | `Minor` · `Moderate` · `Major` · `Critical`                                                                                                                                                                                                                               |
| `likelihood`                           | `Unlikely` · `Possible` · `Likely` · `Almost certain`                                                                                                                                                                                                                     |
| `status`                               | `Open` · `Responding` · `Monitoring` · `Closed`                                                                                                                                                                                                                           |
| `close_reason`                         | `Mitigated` · `Avoided` · `Expired` · `Resolved` · `Transferred or escalated` · `Impact accepted (re-baselined)` · `No longer relevant or duplicate`                                                                                                                      |
| `materialized` · `raised_to_l1`        | `TRUE` or `FALSE`, never "yes", "x" or "1". Blank means no change                                                                                                                                                                                                         |
| `owners`                               | emails, or "First Last", separated by **commas**. Never "Last, First", because the comma splits it into two people. Free text is fine for people outside the company ("Vendor rep"). To look up emails, see [writing_risks.md](writing_risks.md#owners-looking-people-up) |
| `links`                                | one per line as `display text \| https://…` (for example `Roadmap \| https://docs.example.com/roadmap`). Display text at most 40 characters                                                                                                                               |
| `title`                                | at most 80 characters                                                                                                                                                                                                                                                     |
| `description` · `next_step_or_outcome` | plain text, at most 2,000 characters. A line starting `- ` is a bullet, `1. ` a numbered item, `**x**` is bold                                                                                                                                                            |

## Closing and flags

- **Closing:** `status` `Closed` needs a `close_reason` **and** an outcome in `next_step_or_outcome` (what happened or what was decided, with who and when). Closing turns off Materialized and Raise to L1.
- **Materialized** locks Likelihood at Almost certain, so do not propose a different Likelihood for a materialized risk.
- **Raise to L1** does not apply to risks on the L1's own key.
- A closed risk has to be reopened (`status` not Closed) before it is raised or materialized.
- **Flags need a person's call.** Propose `raised_to_l1` or `materialized` only when the source says so (someone says "raise this to the L1" or "this happened"), and say in `reason` who said it.
