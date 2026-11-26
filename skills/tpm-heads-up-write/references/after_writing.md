# After writing a draft

Contents: [What Heads Up does](#what-heads-up-does) · [If a write reports an error](#if-a-write-reports-an-error) · [Check the result](#check-the-result) · [Fixing a draft](#fixing-a-draft) · [Withdrawing](#withdrawing) · [The feedback column](#the-feedback-column)

## What Heads Up does

Heads Up reads the inbox whenever someone opens an initiative. A draft shows to **the person it is from and the owner of its ledger** (the capability's or initiative's Jira assignee), as a marked row in the ledger's risk table with **Accept** and **Reject**. Nobody else sees it. **Accept** saves the draft at once, with no form. The owner of a ledger with 3 or more drafts also gets **Bulk accept**, to tick drafts and accept them together. A draft not accepted or rejected in **14 days** expires.

Opening the ledger is what makes Heads Up read the inbox, so a draft without problems appears within a minute of the user opening the link.

**A draft with a problem is not shown to anyone.** When the ledger is opened, Heads Up writes what is wrong into the row's `feedback` cell (column T); it also checks every few minutes on its own. Check when the user asks or reports a missing draft.

## If a write reports an error

An error from `append_values` or `update_values` does not mean nothing was written. In one session the report was "append failed on protected columns", yet every draft appeared in Heads Up.

1. **Do not retry.** A retry would need fresh `draft_id` values (IDs are never reused), so a blind retry duplicates every row that did land.
2. **Read back.** Read `Drafts!A:W` and find each of your rows by `draft_id`.
3. **Report exactly which landed.** If all of them did, report the write as a success with a one-line note: "The sheet reported an error, but all N drafts were written." If some did not, name them and offer to write only those, with new `draft_id` values, after the user says yes.
4. **Check the payload.** If the error names protected cells, check that every row was 19 values and that nothing was sent to columns T to W or row 1 (see [draft_columns.md](draft_columns.md#headers)).

## Check the result

1. You cannot wait in the background, and a user who sees 14 of 15 drafts may not notice the missing one. So check once, quietly, on the user's next message in the conversation, and again whenever they ask or say a draft is missing: read `Drafts!A:W` and find your rows by `draft_id`. On the quiet check, say nothing unless a row has a problem in `feedback`.
2. Work out each row's state in this order, the same order Heads Up uses; the first that applies wins:
   - **`resolved_on` set and `result` set:** accepted. `result` is the Risk ID it became or changed. Link it.
   - **`resolved_on` set, no `result`:** rejected. `feedback` is the reviewer's reason (it may be blank). Report it; **do not redraft** unless the user asks.
   - **`withdrawn` is `TRUE`:** withdrawn. It is not shown; report it as withdrawn.
   - **`proposed_at` more than 14 days ago:** expired. It is no longer shown; report it as expired and offer to redraft.
   - **Otherwise pending.** Problems listed in `feedback`: fix them in place (below), then ask the user to reload the ledger; a fixed draft appears as soon as Heads Up reads it.
3. **A pending draft the user cannot see, with blank `feedback`.** This is rare once the ledger has been opened. Do not tell the user to wait for `feedback`. Check the row yourself: every value allowed and in its column (see [draft_columns.md](draft_columns.md)), a new risk's title, description, impact and source filled, `target` an enrolled, non-archived ledger or a live risk, and `draft_id` not repeated. Fix what you find as below. If nothing is wrong, check that the user opened the ledger the draft is on and is its drafter or the ledger's assignee, then ask them to reload.

## Fixing a draft

Only a **pending** row whose `proposed_by` is the user's email. The inbox is shared, and Heads Up cannot tell who changed a cell, so never fix or withdraw someone else's draft. Use `update_values` on that row's cells and change only the cells with problems. Find the row by `draft_id` in column A each time, because the row number changes if someone sorts the tab. Do not append a second row for the same thing: the broken one would stay hidden until it expires. Never rewrite a row that was accepted or rejected; draft a new one with a new `draft_id`.

If someone has a draft on screen while you change it, their Accept is refused and the page shows the new text. That is expected; do not change a draft that has been pending for a while unless the source gives you a reason.

Whether a fix needs a new yes from the user is set in the Write gate section of [SKILL.md](../SKILL.md#write-gate).

## Withdrawing

To take back one of the user's own pending drafts ("scrap that", or you wrote it by mistake), set its `withdrawn` cell (column S) to `TRUE` with `update_values`. It stops showing in Heads Up. Do not delete the row.

## The feedback column

Mention `feedback` only when a draft has a problem. If the user asks what it is, explain that it is an error inbox for formatting problems (a value the app does not recognise, a malformed link), filled in by Heads Up. It is not a review of how well a risk is written.
