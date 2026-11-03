# Moving a RAID log into Heads Up

Contents: [Before you start](#before-you-start) · [How RAID items map](#how-raid-items-map) · [The batches](#the-batches) · [What happens to the drafts](#what-happens-to-the-drafts) · [What to tell the user](#what-to-tell-the-user)

This skill only prepares and explains. Drafting is done by `tpm-heads-up-write`, which shows a plan table and waits for the user's explicit yes before it writes anything. Nothing reaches the ledger until a person accepts it in Heads Up.

## Before you start

1. **The ledger exists.** The target initiative is enrolled and each capability that will get risks has a ledger (paths B and C in [onboarding_paths.md](onboarding_paths.md)). If not, stop and give those steps first.
2. **The user can see the result.** Drafts show to the person they are drafted for and to the ledger's Jira assignee or its initiative's assignee. If the user is neither assignee, name who will see and accept them.
3. **The source is readable.** A Google Doc, a sheet, a pasted table or a file. If the agent cannot read it, ask the user to paste it.
4. **Check what is already there.** `tpm-heads-up-write` reads each ledger and matches risks that are already on it, so a repeat import does not duplicate them.

## How RAID items map

Heads Up has one kind of item: a risk. There is no Type field.

| In the RAID log           | In Heads Up                                                                                                             |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Risk                      | A risk. The description starts "Because of [cause], [event] may occur, which would [effect]."                           |
| Issue (already happening) | A risk with **Materialized** set. Propose it only when the source says it has happened                                  |
| Dependency                | A risk with Source **Dependency**                                                                                       |
| Decision needed           | A risk with Source **Decisions & Alignment**                                                                            |
| Assumption                | No home yet. Leave it out, or mention it as the cause in a related risk's description                                   |
| Closed or past items      | Leave them out unless the user wants the history; a closed risk needs a close reason and an outcome                     |
| Owner                     | The Owners field (a name or email). Names are matched against the company directory; unmatched names stay as plain text |
| Mitigation or action      | The Next step                                                                                                           |
| Priority or score         | Severity and Likelihood, only if the log gives them; otherwise leave them blank for the person to rate                  |

Each RAID item that is not already a risk statement needs one written from the source. Do not invent causes, dates or owners.

## The batches

- Work **one capability at a time**, starting with the open and highest-priority items. Accepting is one draft at a time, or several at once with Bulk accept, so a smaller first batch gets the user to a working ledger sooner.
- Items about the whole initiative go on the initiative's own ledger; items for a capability go on that capability's ledger. If the log does not say which, ask the user to assign a ledger to each group of items rather than guessing.
- Tell the user the count for each batch before handing it to `tpm-heads-up-write`. For more than 10 drafts, suggest splitting it.

## What happens to the drafts

- They appear in the ledger's risk table, marked as drafts, each with **Accept** and **Reject**. A tab with drafts shows a small count.
- **Accept** saves the draft at once, with no form. The risk is created or changed in the accepting person's name, with the same rules as one typed by hand. To adjust it, edit the risk afterwards.
- A ledger with 3 or more drafts also shows **Bulk accept** to the ledger's or initiative's assignee (nobody else, not even the drafter). They tick the drafts to accept, new risks and changes together, and accept them in one step; any that fail say why and stay as drafts. It is never required; Accept each draft instead if they prefer.
- A draft that is not accepted or rejected within **14 days** expires. A draft with a problem (for example a value the app does not recognise) is not shown to anyone until it is fixed; `tpm-heads-up-write` can check and fix these from about 5 minutes after writing.

## What to tell the user

In a few lines: how many items, how many batches and for which ledgers; what you are leaving out and why (assumptions, closed items); who will see and accept the drafts; and offer to check the first batch's feedback about 5 minutes after it is written. Link each ledger.
