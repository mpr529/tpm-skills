# After writing a draft

Contents: [What Heads Up does](#what-heads-up-does) · [Check the result](#check-the-result) · [Fixing a draft](#fixing-a-draft) · [Withdrawing](#withdrawing)

## What Heads Up does

Heads Up reads the inbox whenever someone opens an initiative. A draft shows to **the person it is from and the owner of its ledger** (the capability's or initiative's Jira assignee), as a marked row in the ledger's risk table with **Accept** and **Reject**. Nobody else sees it. **Accept** saves the draft at once, with no form. The owner of a ledger with 3 or more drafts also gets **Bulk accept**, to tick drafts and accept them together. A draft not accepted or rejected in **14 days** expires.

**A draft with a problem is not shown to anyone.** Heads Up writes what is wrong into the row's `feedback` cell (column T) within about **5 minutes**. So after writing, always check.

## Check the result

1. Wait about 5 minutes (tell the user you will check, or offer to check when they ask), then read `Drafts!A:W` and find your rows by `draft_id`.
2. Read each row's `feedback`:
   - **`withdrawn` is `TRUE`:** withdrawn. It is not shown; report it as withdrawn.
   - **`resolved_on` blank, `proposed_at` more than 14 days ago:** expired. It is no longer shown; report it as expired and offer to redraft.
   - **Blank `feedback`, no `resolved_on`, not withdrawn, not expired:** it is pending and visible. Nothing to do.
   - **Has problems listed:** fix them in place (below), and check again in 5 minutes.
   - **`resolved_on` set and `result` set:** accepted. `result` is the Risk ID it became or changed. Link it.
   - **`resolved_on` set, no `result`:** rejected. `feedback` is the reviewer's reason (it may be blank). Report it; **do not redraft** unless the user asks.

## Fixing a draft

Only a **pending** row. Use `update_values` on that row's cells and change only the cells with problems. Find the row by `draft_id` in column A each time, because the row number changes if someone sorts the tab. Do not append a second row for the same thing: the broken one would stay hidden until it expires. Never rewrite a row that was accepted or rejected; draft a new one with a new `draft_id`.

If someone has a draft on screen while you change it, their Accept is refused and the page shows the new text. That is expected; do not change a draft that has been pending for a while unless the source gives you a reason.

Whether a fix needs a new yes from the user is set in the Write gate section of [SKILL.md](../SKILL.md#write-gate).

## Withdrawing

To take back a pending draft ("scrap that", or you wrote it by mistake), set its `withdrawn` cell (column S) to `TRUE` with `update_values`. It stops showing in Heads Up. Do not delete the row.
