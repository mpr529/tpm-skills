# Computed rules

Heads Up does not store these. Compute them exactly as written. Contents: [Dates](#dates) · [Priority](#priority) · [Open, stale, no next step](#open-stale-no-next-step) · [Flags and days](#flags-and-days) · [Raised to L1 on an initiative](#raised-to-l1-on-an-initiative) · [Order](#order)

## Dates

**Today** is the current date in the **America/Chicago** time zone. Convert a UTC timestamp (like `last_updated`) to its America/Chicago calendar date before counting days. "Days" are whole calendar days between two dates.

## Priority

Priority (High, Medium, Low, Unrated) comes from Severity and Likelihood. It is **Unrated** if either is blank.

| Severity \ Likelihood | Unlikely | Possible | Likely | Almost certain |
| --- | --- | --- | --- | --- |
| Critical | Medium | High | High | High |
| Major | Low | Medium | High | High |
| Moderate | Low | Low | Medium | Medium |
| Minor | Low | Low | Low | Low |

## Open, stale, no next step

- **Open**: `status` is not Closed.
- **Update due** (stale): the risk is not Closed, and the days from the date of `last_updated` to today are **more than** the threshold for its Priority: **High 7 · Medium 14 · Low 30 · Unrated 7**. Exactly the threshold is not due; one more day is. A risk whose `last_updated` is blank or not a date cannot be checked, so it is never update due; name it in the answer as having no readable last update.
- **No next step**: the risk is not Closed and `next_step_or_outcome` is blank.

"Open", "stale" and "no next step" counts never include Closed or deleted risks.

## Flags and days

- **Materialized for N days**: today minus `materialized_on` (the current stretch; blank when not materialized).
- **Raised to L1 for N days**: today minus `raised_on`.
- Total days raised or materialized add `raised_days_prior` or `materialized_days_prior`.

## Raised to L1 on an initiative

A risk counts as raised to L1 on an initiative when it is **open**, `raised_to_l1` is `TRUE`, its `tracker_key` is an L2 (not the initiative's own key), and its `l1_key` is the initiative.

The **L1 view** is the initiative's own risks (`tracker_key` equals the L1 key) plus its raised L2 risks.

## Order

How the app sorts, most urgent first: Materialized, then Raised to L1, then Priority (High, Medium, Low, Unrated), then `last_updated` oldest first. A risk with no readable `last_updated` sorts last among the risks it ties with.
